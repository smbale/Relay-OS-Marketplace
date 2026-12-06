import type {
  AgentPayPerCallConfig,
  MicropaymentReceipt,
  MppPaymentRail,
  PayPerCallProtocol,
  X402Network,
} from '../types/marketplace.ts';

export const MIN_PAY_PER_CALL_USD = 0.001;
export const MAX_PAY_PER_CALL_USD = 25.0;

export const MPP_RAIL_METADATA: Record<
  MppPaymentRail,
  { label: string; method: string; asset: 'USDC' | 'USD' | 'SAT'; network: string }
> = {
  'stripe-tempo-usdc': {
    label: 'Tempo USDC (MPP)',
    method: 'tempo',
    asset: 'USDC',
    network: 'tempo:mainnet',
  },
  'stripe-spt-usd': {
    label: 'Stripe SPT (USD)',
    method: 'stripe',
    asset: 'USD',
    network: 'stripe:spt',
  },
  'lightning-btc': {
    label: 'Lightning (BOLT11)',
    method: 'lightning',
    asset: 'SAT',
    network: 'lightning:mainnet',
  },
};

export const X402_NETWORK_METADATA: Record<
  X402Network,
  { label: string; asset: 'USDC'; assetAddress: string; facilitator: string }
> = {
  'eip155:8453': {
    label: 'Base Mainnet (USDC)',
    asset: 'USDC',
    assetAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    facilitator: 'https://x402.org/facilitator',
  },
  'eip155:84532': {
    label: 'Base Sepolia (Testnet USDC)',
    asset: 'USDC',
    assetAddress: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
    facilitator: 'https://x402.org/facilitator',
  },
  'solana:mainnet': {
    label: 'Solana Mainnet (USDC)',
    asset: 'USDC',
    assetAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    facilitator: 'https://x402.org/facilitator',
  },
};

export interface MppChallengeRequestPayload {
  amount: string;
  currency: 'USDC' | 'USD' | 'SAT';
  recipient: string;
  resource: string;
  description: string;
  expiresAt: string;
  orgId: string;
}

export interface MppChallenge {
  id: string;
  realm: string;
  method: string;
  intent: 'charge';
  rail: MppPaymentRail;
  request: MppChallengeRequestPayload;
  digest: string;
}

export interface MppCredentialPayload {
  challengeId: string;
  method: string;
  rail: MppPaymentRail;
  payer: string;
  amount: string;
  currency: 'USDC' | 'USD' | 'SAT';
  recipient: string;
  nonce: string;
  digest: string;
  issuedAt: string;
  signature: string;
}

export interface MppReceiptPayload {
  status: 'success';
  challengeId: string;
  method: string;
  rail: MppPaymentRail;
  reference: string;
  amount: string;
  currency: 'USDC' | 'USD' | 'SAT';
  settledAt: string;
}

export interface X402AcceptOption {
  scheme: 'exact';
  network: X402Network;
  maxAmountRequired: string;
  asset: 'USDC';
  assetAddress: string;
  payTo: string;
  resource: string;
  description: string;
  maxTimeoutSeconds: number;
  extra: {
    name: string;
    version: string;
    challengeId: string;
    expiresAt: string;
    digest: string;
    facilitator: string;
  };
}

export interface X402PaymentRequiredEnvelope {
  x402Version: 2;
  error: string;
  accepts: X402AcceptOption[];
}

export interface X402PaymentSignatureEnvelope {
  x402Version: 2;
  scheme: 'exact';
  network: X402Network;
  challengeId: string;
  digest: string;
  payload: {
    authorization: {
      from: string;
      to: string;
      value: string;
      validAfter: number;
      validBefore: number;
      nonce: string;
    };
    signature: string;
  };
}

export interface X402PaymentResponseEnvelope {
  success: boolean;
  transaction: string;
  network: X402Network;
  payer: string;
  challengeId: string;
  settledAt: string;
}

/**
 * Converts a USD micropayment amount into exact 6-decimal USDC atomic units (1 USD = 1_000_000).
 */
export function usdToUsdcAtomicUnits(amountUsd: number): string {
  if (!Number.isFinite(amountUsd) || amountUsd < 0) return '0';
  return String(Math.round(amountUsd * 1_000_000));
}

/**
 * Converts a USD micropayment amount into integer atomic units for a given asset.
 * - USDC: 6 decimals (1 USD = 1,000,000)
 * - USD (Stripe SPT): 2 decimals (cents)
 * - SAT (Lightning): approximate satoshis at $100,000/BTC (1 USD = 1,000 sats)
 */
export function usdToAssetAtomicUnits(amountUsd: number, asset: 'USDC' | 'USD' | 'SAT'): string {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) return '0';
  if (asset === 'USDC') return usdToUsdcAtomicUnits(amountUsd);
  if (asset === 'USD') return String(Math.max(1, Math.round(amountUsd * 100)));
  return String(Math.max(1, Math.round(amountUsd * 1000)));
}

export function encodeBase64UrlJson(value: unknown): string {
  const json = JSON.stringify(value);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(json, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  }
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeBase64UrlJson<T>(encoded: string): T | null {
  try {
    const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padLength = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLength);
    let json: string;
    if (typeof Buffer !== 'undefined') {
      json = Buffer.from(padded, 'base64').toString('utf8');
    } else {
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      json = new TextDecoder().decode(bytes);
    }
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

/**
 * Formats an IETF HTTP Authentication MPP `WWW-Authenticate: Payment ...` challenge header.
 */
export function buildMppWwwAuthenticateHeader(challenge: MppChallenge): string {
  const encodedRequest = encodeBase64UrlJson(challenge.request);
  return [
    `Payment id="${challenge.id}"`,
    `realm="${challenge.realm}"`,
    `method="${challenge.method}"`,
    `intent="${challenge.intent}"`,
    `rail="${challenge.rail}"`,
    `digest="${challenge.digest}"`,
    `request="${encodedRequest}"`,
  ].join(', ');
}

export function parseMppWwwAuthenticateHeader(headerValue: string): MppChallenge | null {
  const trimmed = headerValue.trim();
  if (!/^Payment\s+/i.test(trimmed)) return null;
  const body = trimmed.replace(/^Payment\s+/i, '');
  const params: Record<string, string> = {};
  const regex = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(body)) !== null) {
    params[match[1]] = match[2];
  }
  if (!params.id || !params.realm || !params.method || !params.request || !params.digest) {
    return null;
  }
  const request = decodeBase64UrlJson<MppChallengeRequestPayload>(params.request);
  if (!request || typeof request.amount !== 'string' || typeof request.recipient !== 'string') {
    return null;
  }
  const rail = (params.rail as MppPaymentRail) || 'stripe-tempo-usdc';
  return {
    id: params.id,
    realm: params.realm,
    method: params.method,
    intent: 'charge',
    rail,
    request,
    digest: params.digest,
  };
}

/**
 * Formats an MPP `Authorization: Payment <base64url-json>` credential header.
 */
export function buildMppAuthorizationHeader(credential: MppCredentialPayload): string {
  return `Payment ${encodeBase64UrlJson(credential)}`;
}

export function parseMppAuthorizationHeader(headerValue: string): MppCredentialPayload | null {
  const trimmed = headerValue.trim();
  if (!/^Payment\s+/i.test(trimmed)) return null;
  const token = trimmed.replace(/^Payment\s+/i, '').trim();
  if (!token) return null;
  const parsed = decodeBase64UrlJson<MppCredentialPayload>(token);
  if (
    !parsed ||
    typeof parsed.challengeId !== 'string' ||
    typeof parsed.amount !== 'string' ||
    typeof parsed.nonce !== 'string' ||
    typeof parsed.digest !== 'string'
  ) {
    return null;
  }
  return parsed;
}

export function buildMppReceiptHeader(receipt: MppReceiptPayload): string {
  return encodeBase64UrlJson(receipt);
}

export function parseMppReceiptHeader(headerValue: string): MppReceiptPayload | null {
  return decodeBase64UrlJson<MppReceiptPayload>(headerValue.trim());
}

/**
 * Formats an x402 v2 `PAYMENT-REQUIRED` header (base64url JSON).
 */
export function buildX402PaymentRequiredHeader(envelope: X402PaymentRequiredEnvelope): string {
  return encodeBase64UrlJson(envelope);
}

export function parseX402PaymentRequiredHeader(
  headerValue: string,
): X402PaymentRequiredEnvelope | null {
  const parsed = decodeBase64UrlJson<X402PaymentRequiredEnvelope>(headerValue.trim());
  if (!parsed || parsed.x402Version !== 2 || !Array.isArray(parsed.accepts) || parsed.accepts.length === 0) {
    return null;
  }
  return parsed;
}

/**
 * Formats an x402 v2 `PAYMENT-SIGNATURE` header (base64url JSON).
 */
export function buildX402PaymentSignatureHeader(envelope: X402PaymentSignatureEnvelope): string {
  return encodeBase64UrlJson(envelope);
}

export function parseX402PaymentSignatureHeader(
  headerValue: string,
): X402PaymentSignatureEnvelope | null {
  const parsed = decodeBase64UrlJson<X402PaymentSignatureEnvelope>(headerValue.trim());
  if (
    !parsed ||
    parsed.x402Version !== 2 ||
    parsed.scheme !== 'exact' ||
    !parsed.payload?.authorization ||
    typeof parsed.payload.authorization.value !== 'string' ||
    typeof parsed.payload.authorization.nonce !== 'string'
  ) {
    return null;
  }
  return parsed;
}

export function buildX402PaymentResponseHeader(envelope: X402PaymentResponseEnvelope): string {
  return encodeBase64UrlJson(envelope);
}

export function parseX402PaymentResponseHeader(
  headerValue: string,
): X402PaymentResponseEnvelope | null {
  return decodeBase64UrlJson<X402PaymentResponseEnvelope>(headerValue.trim());
}

export interface SpendGuardrailResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Enforces an agent's autonomous pay-per-call policy before signing an HTTP 402 credential.
 */
export function checkAgentSpendGuardrail(
  config: AgentPayPerCallConfig,
  protocol: PayPerCallProtocol,
  callPriceUsd: number,
  spentTodayUsd: number,
): SpendGuardrailResult {
  if (!config.enabled) {
    return {
      allowed: false,
      reason: 'Pay-per-call autonomy is disabled for this agent.',
    };
  }
  if (!config.supportedProtocols.includes(protocol)) {
    return {
      allowed: false,
      reason: `Agent policy does not permit ${protocol} pay-per-call settlements.`,
    };
  }
  if (!Number.isFinite(callPriceUsd) || callPriceUsd < MIN_PAY_PER_CALL_USD || callPriceUsd > MAX_PAY_PER_CALL_USD) {
    return {
      allowed: false,
      reason: `Call price must be between $${MIN_PAY_PER_CALL_USD.toFixed(3)} and $${MAX_PAY_PER_CALL_USD.toFixed(2)}.`,
    };
  }
  if (callPriceUsd > config.maxAutonomousCallUsd) {
    return {
      allowed: false,
      reason: `Call cost ($${callPriceUsd.toFixed(3)}) exceeds agent autonomous limit ($${config.maxAutonomousCallUsd.toFixed(3)}).`,
    };
  }
  if (spentTodayUsd + callPriceUsd > config.dailySpendCapUsd) {
    return {
      allowed: false,
      reason: `Call would exceed agent daily cap ($${config.dailySpendCapUsd.toFixed(2)}).`,
    };
  }
  return { allowed: true };
}

export interface MicropaymentSummary {
  totalSpendUsd: number;
  settledCalls: number;
  mppSpendUsd: number;
  mppCalls: number;
  x402SpendUsd: number;
  x402Calls: number;
  avgCostPerCallUsd: number;
  avgLatencyMs: number;
}

export function summarizeMicropayments(receipts: MicropaymentReceipt[]): MicropaymentSummary {
  const settled = receipts.filter((r) => r.status === 'settled');
  let totalSpendUsd = 0;
  let mppSpendUsd = 0;
  let mppCalls = 0;
  let x402SpendUsd = 0;
  let x402Calls = 0;
  let totalLatency = 0;

  for (const r of settled) {
    totalSpendUsd += r.amountUsd;
    totalLatency += r.latencyMs;
    if (r.protocol === 'MPP') {
      mppSpendUsd += r.amountUsd;
      mppCalls += 1;
    } else {
      x402SpendUsd += r.amountUsd;
      x402Calls += 1;
    }
  }

  return {
    totalSpendUsd: Number(totalSpendUsd.toFixed(4)),
    settledCalls: settled.length,
    mppSpendUsd: Number(mppSpendUsd.toFixed(4)),
    mppCalls,
    x402SpendUsd: Number(x402SpendUsd.toFixed(4)),
    x402Calls,
    avgCostPerCallUsd: settled.length > 0 ? Number((totalSpendUsd / settled.length).toFixed(4)) : 0,
    avgLatencyMs: settled.length > 0 ? Math.round(totalLatency / settled.length) : 0,
  };
}
