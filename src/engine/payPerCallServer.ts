import crypto from 'node:crypto';
import type {
  MppPaymentRail,
  PayPerCallProtocol,
  X402Network,
} from '../types/marketplace.ts';
import {
  buildMppReceiptHeader,
  buildMppWwwAuthenticateHeader,
  buildX402PaymentRequiredHeader,
  buildX402PaymentResponseHeader,
  MAX_PAY_PER_CALL_USD,
  MIN_PAY_PER_CALL_USD,
  MPP_RAIL_METADATA,
  parseMppAuthorizationHeader,
  parseX402PaymentSignatureHeader,
  usdToAssetAtomicUnits,
  X402_NETWORK_METADATA,
  type MppChallenge,
  type MppReceiptPayload,
  type X402PaymentRequiredEnvelope,
  type X402PaymentResponseEnvelope,
} from './payPerCall.ts';

export interface IssuedChallengeRecord {
  challengeId: string;
  protocol: PayPerCallProtocol;
  orgId: string;
  uid: string;
  agentId: string;
  mcpServerSlug: string;
  toolName: string;
  amountUsd: number;
  atomicUnits: string;
  asset: 'USDC' | 'USD' | 'SAT';
  rail: string;
  network: string;
  recipient: string;
  digest: string;
  expiresAtMs: number;
  consumed: boolean;
}

export interface ChallengeIssuanceInput {
  protocol: PayPerCallProtocol;
  orgId: string;
  uid: string;
  agentId: string;
  mcpServerSlug: string;
  toolName: string;
  amountUsd: number;
  mppRail?: MppPaymentRail;
  x402Network?: X402Network;
  payToAddress?: string;
}

export interface ServerChallengeResponse {
  status: 402;
  challengeId: string;
  headerName: 'WWW-Authenticate' | 'PAYMENT-REQUIRED';
  headerValue: string;
  protocol: PayPerCallProtocol;
  amountUsd: number;
  atomicUnits: string;
  asset: 'USDC' | 'USD' | 'SAT';
  rail: string;
  network: string;
  recipient: string;
  expiresAt: string;
  digest: string;
}

export interface ServerSettlementResult {
  ok: true;
  status: 200;
  challengeId: string;
  protocol: PayPerCallProtocol;
  headerName: 'Payment-Receipt' | 'PAYMENT-RESPONSE';
  headerValue: string;
  transactionRef: string;
  amountUsd: number;
  atomicUnits: string;
  asset: 'USDC' | 'USD' | 'SAT';
  rail: string;
  network: string;
  settledAt: string;
  receiptPayload: MppReceiptPayload | X402PaymentResponseEnvelope;
}

export interface ServerSettlementError {
  ok: false;
  status: 400 | 402 | 403 | 409;
  code: string;
  error: string;
}

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_PAY_TO = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';

/**
 * Stateful in-memory HTTP 402 challenge issuer & single-use HMAC verifier for MPP and x402.
 * Uses process.env.PAYMENT_CHALLENGE_SECRET with a cryptographic randomBytes(32) fallback.
 */
export class PayPerCallChallengeStore {
  private readonly secret: Buffer;
  private readonly challenges = new Map<string, IssuedChallengeRecord>();
  private readonly usedNonces = new Set<string>();

  constructor(secretOverride?: string) {
    const raw = (secretOverride ?? process.env.PAYMENT_CHALLENGE_SECRET ?? '').trim();
    this.secret = raw.length >= 16 ? Buffer.from(raw, 'utf8') : crypto.randomBytes(32);
  }

  private signDigest(parts: string[]): string {
    return crypto
      .createHmac('sha256', this.secret)
      .update(parts.join('|'))
      .digest('hex')
      .slice(0, 32);
  }

  private pruneExpired(nowMs: number): void {
    for (const [id, rec] of this.challenges.entries()) {
      if (rec.expiresAtMs < nowMs - 60_000) {
        this.challenges.delete(id);
      }
    }
    if (this.usedNonces.size > 10_000) {
      this.usedNonces.clear();
    }
  }

  issueChallenge(input: ChallengeIssuanceInput, nowMs = Date.now()): ServerChallengeResponse {
    this.pruneExpired(nowMs);
    const amountUsd = Math.min(
      MAX_PAY_PER_CALL_USD,
      Math.max(MIN_PAY_PER_CALL_USD, Number(input.amountUsd.toFixed(4))),
    );
    const challengeId = `${input.protocol.toLowerCase()}_ch_${crypto.randomBytes(8).toString('hex')}`;
    const expiresAtMs = nowMs + CHALLENGE_TTL_MS;
    const expiresAt = new Date(expiresAtMs).toISOString();
    const recipient = (input.payToAddress ?? DEFAULT_PAY_TO).trim() || DEFAULT_PAY_TO;
    const resource = `/mcp/${input.mcpServerSlug}/tools/${input.toolName}`;

    if (input.protocol === 'MPP') {
      const rail: MppPaymentRail =
        input.mppRail && input.mppRail in MPP_RAIL_METADATA
          ? input.mppRail
          : 'stripe-tempo-usdc';
      const meta = MPP_RAIL_METADATA[rail];
      const atomicUnits = usdToAssetAtomicUnits(amountUsd, meta.asset);
      const digest = this.signDigest([
        challengeId,
        'MPP',
        input.orgId,
        input.uid,
        input.agentId,
        resource,
        atomicUnits,
        meta.asset,
        recipient,
        expiresAt,
      ]);

      const challengeObj: MppChallenge = {
        id: challengeId,
        realm: 'relay.enterprise',
        method: meta.method,
        intent: 'charge',
        rail,
        request: {
          amount: atomicUnits,
          currency: meta.asset,
          recipient,
          resource,
          description: `Pay-per-call MCP invocation: ${input.mcpServerSlug}/${input.toolName}`,
          expiresAt,
          orgId: input.orgId,
        },
        digest,
      };

      this.challenges.set(challengeId, {
        challengeId,
        protocol: 'MPP',
        orgId: input.orgId,
        uid: input.uid,
        agentId: input.agentId,
        mcpServerSlug: input.mcpServerSlug,
        toolName: input.toolName,
        amountUsd,
        atomicUnits,
        asset: meta.asset,
        rail,
        network: meta.network,
        recipient,
        digest,
        expiresAtMs,
        consumed: false,
      });

      return {
        status: 402,
        challengeId,
        headerName: 'WWW-Authenticate',
        headerValue: buildMppWwwAuthenticateHeader(challengeObj),
        protocol: 'MPP',
        amountUsd,
        atomicUnits,
        asset: meta.asset,
        rail,
        network: meta.network,
        recipient,
        expiresAt,
        digest,
      };
    }

    // x402 Protocol v2
    const network: X402Network =
      input.x402Network && input.x402Network in X402_NETWORK_METADATA
        ? input.x402Network
        : 'eip155:8453';
    const meta = X402_NETWORK_METADATA[network];
    const atomicUnits = usdToAssetAtomicUnits(amountUsd, 'USDC');
    const digest = this.signDigest([
      challengeId,
      'x402',
      input.orgId,
      input.uid,
      input.agentId,
      resource,
      atomicUnits,
      'USDC',
      recipient,
      expiresAt,
    ]);

    const envelope: X402PaymentRequiredEnvelope = {
      x402Version: 2,
      error: 'Payment Required: attach PAYMENT-SIGNATURE header to settle tool call',
      accepts: [
        {
          scheme: 'exact',
          network,
          maxAmountRequired: atomicUnits,
          asset: 'USDC',
          assetAddress: meta.assetAddress,
          payTo: recipient,
          resource,
          description: `Pay-per-call MCP invocation: ${input.mcpServerSlug}/${input.toolName}`,
          maxTimeoutSeconds: Math.floor(CHALLENGE_TTL_MS / 1000),
          extra: {
            name: 'USD Coin',
            version: '2',
            challengeId,
            expiresAt,
            digest,
            facilitator: meta.facilitator,
          },
        },
      ],
    };

    this.challenges.set(challengeId, {
      challengeId,
      protocol: 'x402',
      orgId: input.orgId,
      uid: input.uid,
      agentId: input.agentId,
      mcpServerSlug: input.mcpServerSlug,
      toolName: input.toolName,
      amountUsd,
      atomicUnits,
      asset: 'USDC',
      rail: 'x402-exact-usdc',
      network,
      recipient,
      digest,
      expiresAtMs,
      consumed: false,
    });

    return {
      status: 402,
      challengeId,
      headerName: 'PAYMENT-REQUIRED',
      headerValue: buildX402PaymentRequiredHeader(envelope),
      protocol: 'x402',
      amountUsd,
      atomicUnits,
      asset: 'USDC',
      rail: 'x402-exact-usdc',
      network,
      recipient,
      expiresAt,
      digest,
    };
  }

  verifyAndSettleMpp(
    headerValue: string,
    caller: { orgId: string; uid: string },
    nowMs = Date.now(),
  ): ServerSettlementResult | ServerSettlementError {
    const parsed = parseMppAuthorizationHeader(headerValue);
    if (!parsed) {
      return {
        ok: false,
        status: 400,
        code: 'MALFORMED_MPP_AUTHORIZATION',
        error: 'Invalid Authorization: Payment credential framing.',
      };
    }

    const record = this.challenges.get(parsed.challengeId);
    if (!record || record.protocol !== 'MPP') {
      return {
        ok: false,
        status: 402,
        code: 'UNKNOWN_CHALLENGE',
        error: 'MPP payment challenge is unknown or expired. Request a fresh HTTP 402 challenge.',
      };
    }

    if (record.orgId !== caller.orgId || record.uid !== caller.uid) {
      return {
        ok: false,
        status: 403,
        code: 'CHALLENGE_ORG_MISMATCH',
        error: 'MPP challenge belongs to a different verified business session.',
      };
    }

    if (record.consumed || this.usedNonces.has(parsed.nonce)) {
      return {
        ok: false,
        status: 409,
        code: 'REPLAY_DETECTED',
        error: 'MPP payment credential or nonce has already been settled.',
      };
    }

    if (nowMs > record.expiresAtMs) {
      return {
        ok: false,
        status: 402,
        code: 'CHALLENGE_EXPIRED',
        error: 'MPP payment challenge expired before settlement.',
      };
    }

    const digestMatches =
      parsed.digest.length === record.digest.length &&
      crypto.timingSafeEqual(Buffer.from(parsed.digest), Buffer.from(record.digest));
    if (!digestMatches) {
      return {
        ok: false,
        status: 403,
        code: 'INVALID_CHALLENGE_DIGEST',
        error: 'MPP challenge HMAC digest verification failed.',
      };
    }

    if (BigInt(parsed.amount) < BigInt(record.atomicUnits) || parsed.currency !== record.asset) {
      return {
        ok: false,
        status: 402,
        code: 'INSUFFICIENT_PAYMENT',
        error: 'Submitted MPP payment amount or currency does not satisfy the 402 challenge.',
      };
    }

    record.consumed = true;
    this.usedNonces.add(parsed.nonce);
    const settledAt = new Date(nowMs).toISOString();
    const transactionRef = `mpp_rcpt_${crypto.randomBytes(6).toString('hex')}`;
    const receiptPayload: MppReceiptPayload = {
      status: 'success',
      challengeId: record.challengeId,
      method: MPP_RAIL_METADATA[record.rail as MppPaymentRail]?.method ?? 'tempo',
      rail: record.rail as MppPaymentRail,
      reference: transactionRef,
      amount: record.atomicUnits,
      currency: record.asset,
      settledAt,
    };

    return {
      ok: true,
      status: 200,
      challengeId: record.challengeId,
      protocol: 'MPP',
      headerName: 'Payment-Receipt',
      headerValue: buildMppReceiptHeader(receiptPayload),
      transactionRef,
      amountUsd: record.amountUsd,
      atomicUnits: record.atomicUnits,
      asset: record.asset,
      rail: record.rail,
      network: record.network,
      settledAt,
      receiptPayload,
    };
  }

  verifyAndSettleX402(
    headerValue: string,
    caller: { orgId: string; uid: string },
    nowMs = Date.now(),
  ): ServerSettlementResult | ServerSettlementError {
    const parsed = parseX402PaymentSignatureHeader(headerValue);
    if (!parsed) {
      return {
        ok: false,
        status: 400,
        code: 'MALFORMED_X402_SIGNATURE',
        error: 'Invalid PAYMENT-SIGNATURE header envelope.',
      };
    }

    const record = this.challenges.get(parsed.challengeId);
    if (!record || record.protocol !== 'x402') {
      return {
        ok: false,
        status: 402,
        code: 'UNKNOWN_CHALLENGE',
        error: 'x402 payment challenge is unknown or expired. Request a fresh HTTP 402 challenge.',
      };
    }

    if (record.orgId !== caller.orgId || record.uid !== caller.uid) {
      return {
        ok: false,
        status: 403,
        code: 'CHALLENGE_ORG_MISMATCH',
        error: 'x402 challenge belongs to a different verified business session.',
      };
    }

    const auth = parsed.payload.authorization;
    if (record.consumed || this.usedNonces.has(auth.nonce)) {
      return {
        ok: false,
        status: 409,
        code: 'REPLAY_DETECTED',
        error: 'x402 EIP-3009 authorization nonce has already been settled.',
      };
    }

    if (nowMs > record.expiresAtMs || auth.validBefore * 1000 < nowMs) {
      return {
        ok: false,
        status: 402,
        code: 'AUTHORIZATION_EXPIRED',
        error: 'x402 payment authorization window expired.',
      };
    }

    const digestMatches =
      parsed.digest.length === record.digest.length &&
      crypto.timingSafeEqual(Buffer.from(parsed.digest), Buffer.from(record.digest));
    if (!digestMatches) {
      return {
        ok: false,
        status: 403,
        code: 'INVALID_CHALLENGE_DIGEST',
        error: 'x402 challenge HMAC digest verification failed.',
      };
    }

    if (
      auth.to.toLowerCase() !== record.recipient.toLowerCase() ||
      BigInt(auth.value) < BigInt(record.atomicUnits) ||
      parsed.network !== record.network
    ) {
      return {
        ok: false,
        status: 402,
        code: 'SETTLEMENT_MISMATCH',
        error: 'x402 recipient, network, or USDC value does not match the 402 requirement.',
      };
    }

    record.consumed = true;
    this.usedNonces.add(auth.nonce);
    const settledAt = new Date(nowMs).toISOString();
    const transactionRef = `0x${crypto.randomBytes(16).toString('hex')}`;
    const receiptPayload: X402PaymentResponseEnvelope = {
      success: true,
      transaction: transactionRef,
      network: record.network as X402Network,
      payer: auth.from,
      challengeId: record.challengeId,
      settledAt,
    };

    return {
      ok: true,
      status: 200,
      challengeId: record.challengeId,
      protocol: 'x402',
      headerName: 'PAYMENT-RESPONSE',
      headerValue: buildX402PaymentResponseHeader(receiptPayload),
      transactionRef,
      amountUsd: record.amountUsd,
      atomicUnits: record.atomicUnits,
      asset: 'USDC',
      rail: record.rail,
      network: record.network,
      settledAt,
      receiptPayload,
    };
  }
}
