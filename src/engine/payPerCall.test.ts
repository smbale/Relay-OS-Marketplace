import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMppAuthorizationHeader,
  buildX402PaymentSignatureHeader,
  checkAgentSpendGuardrail,
  parseMppReceiptHeader,
  parseMppWwwAuthenticateHeader,
  parseX402PaymentRequiredHeader,
  parseX402PaymentResponseHeader,
  summarizeMicropayments,
  usdToAssetAtomicUnits,
  usdToUsdcAtomicUnits,
} from './payPerCall';
import { PayPerCallChallengeStore } from './payPerCallServer';
import type { AgentPayPerCallConfig, MicropaymentReceipt } from '../types/marketplace';

test('converts USD micropayment amounts to exact atomic units', () => {
  assert.equal(usdToUsdcAtomicUnits(0.025), '25000');
  assert.equal(usdToUsdcAtomicUnits(1.5), '1500000');
  assert.equal(usdToAssetAtomicUnits(0.05, 'USD'), '5');
  assert.equal(usdToAssetAtomicUnits(0.02, 'SAT'), '20');
});

test('MPP HTTP 402 challenge, signed retry, receipt, and replay protection', () => {
  const store = new PayPerCallChallengeStore('test-mpp-secret-key-2026');
  const caller = { orgId: 'acme-corp', uid: 'user-123' };

  const challenge = store.issueChallenge({
    protocol: 'MPP',
    orgId: caller.orgId,
    uid: caller.uid,
    agentId: 'agt-veritas-soc2',
    mcpServerSlug: 'mcp-sec-edgar',
    toolName: 'fetch_10k_risk_factors',
    amountUsd: 0.025,
    mppRail: 'stripe-tempo-usdc',
  });

  assert.equal(challenge.status, 402);
  assert.equal(challenge.headerName, 'WWW-Authenticate');
  assert.match(challenge.headerValue, /^Payment id="mpp_ch_/);

  const parsedChallenge = parseMppWwwAuthenticateHeader(challenge.headerValue);
  assert.ok(parsedChallenge);
  assert.equal(parsedChallenge.request.amount, '25000');
  assert.equal(parsedChallenge.request.currency, 'USDC');

  const authHeader = buildMppAuthorizationHeader({
    challengeId: parsedChallenge.id,
    method: parsedChallenge.method,
    rail: parsedChallenge.rail,
    payer: '0xAgentWallet1234',
    amount: parsedChallenge.request.amount,
    currency: parsedChallenge.request.currency,
    recipient: parsedChallenge.request.recipient,
    nonce: 'nonce-mpp-001',
    digest: parsedChallenge.digest,
    issuedAt: new Date().toISOString(),
    signature: 'sig_mpp_verified',
  });

  const settled = store.verifyAndSettleMpp(authHeader, caller);
  assert.equal(settled.ok, true);
  if (settled.ok) {
    assert.equal(settled.headerName, 'Payment-Receipt');
    const receipt = parseMppReceiptHeader(settled.headerValue);
    assert.ok(receipt);
    assert.equal(receipt.status, 'success');
    assert.equal(receipt.amount, '25000');
  }

  // Replaying the exact same credential must be rejected with 409 REPLAY_DETECTED
  const replay = store.verifyAndSettleMpp(authHeader, caller);
  assert.equal(replay.ok, false);
  if (!replay.ok) {
    assert.equal(replay.status, 409);
    assert.equal(replay.code, 'REPLAY_DETECTED');
  }
});

test('x402 v2 HTTP 402 challenge, EIP-3009 signature settlement, and cross-org rejection', () => {
  const store = new PayPerCallChallengeStore('test-x402-secret-key-2026');
  const caller = { orgId: 'acme-corp', uid: 'user-123' };

  const challenge = store.issueChallenge({
    protocol: 'x402',
    orgId: caller.orgId,
    uid: caller.uid,
    agentId: 'agt-ledgerhawk-finops',
    mcpServerSlug: 'mcp-aws-cost-explorer',
    toolName: 'get_anomaly_breakdown',
    amountUsd: 0.04,
    x402Network: 'eip155:8453',
  });

  assert.equal(challenge.status, 402);
  assert.equal(challenge.headerName, 'PAYMENT-REQUIRED');

  const parsed = parseX402PaymentRequiredHeader(challenge.headerValue);
  assert.ok(parsed);
  assert.equal(parsed.x402Version, 2);
  const accept = parsed.accepts[0];
  assert.equal(accept.maxAmountRequired, '40000');
  assert.equal(accept.network, 'eip155:8453');

  const sigHeader = buildX402PaymentSignatureHeader({
    x402Version: 2,
    scheme: 'exact',
    network: accept.network,
    challengeId: accept.extra.challengeId,
    digest: accept.extra.digest,
    payload: {
      authorization: {
        from: '0xAgentPayer000000000000000000000000000001',
        to: accept.payTo,
        value: accept.maxAmountRequired,
        validAfter: Math.floor(Date.now() / 1000) - 5,
        validBefore: Math.floor(Date.now() / 1000) + 300,
        nonce: '0xnonce-x402-001',
      },
      signature: '0xeip3009sig',
    },
  });

  // Another organization cannot redeem this challenge
  const crossOrg = store.verifyAndSettleX402(sigHeader, { orgId: 'evil-corp', uid: 'user-999' });
  assert.equal(crossOrg.ok, false);
  if (!crossOrg.ok) {
    assert.equal(crossOrg.status, 403);
  }

  // Original caller settles cleanly
  const settled = store.verifyAndSettleX402(sigHeader, caller);
  assert.equal(settled.ok, true);
  if (settled.ok) {
    assert.equal(settled.headerName, 'PAYMENT-RESPONSE');
    const resp = parseX402PaymentResponseHeader(settled.headerValue);
    assert.ok(resp);
    assert.equal(resp.success, true);
    assert.equal(resp.network, 'eip155:8453');
  }
});

test('enforces autonomous per-call and daily spend guardrails and summarizes receipts', () => {
  const config: AgentPayPerCallConfig = {
    enabled: true,
    preferredProtocol: 'MPP',
    supportedProtocols: ['MPP', 'x402'],
    perCallRateUsd: 0.02,
    mppRail: 'stripe-tempo-usdc',
    x402Network: 'eip155:8453',
    payToAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    maxAutonomousCallUsd: 0.1,
    dailySpendCapUsd: 2.0,
  };

  assert.equal(checkAgentSpendGuardrail(config, 'MPP', 0.05, 0.5).allowed, true);
  assert.equal(checkAgentSpendGuardrail(config, 'MPP', 0.25, 0.5).allowed, false);
  assert.equal(checkAgentSpendGuardrail(config, 'x402', 0.05, 1.98).allowed, false);
  assert.equal(
    checkAgentSpendGuardrail({ ...config, supportedProtocols: ['MPP'] }, 'x402', 0.02, 0).allowed,
    false,
  );

  const receipts: MicropaymentReceipt[] = [
    {
      id: 'rcpt-1',
      protocol: 'MPP',
      rail: 'stripe-tempo-usdc',
      network: 'tempo:mainnet',
      agentId: 'agt-1',
      agentName: 'Veritas',
      provider: 'Kestrel',
      vertical: 'Compliance & Audit',
      mcpServerId: 'mcp-sec-edgar',
      mcpServerSlug: 'mcp-sec-edgar',
      toolName: 'fetch_10k_risk_factors',
      amountUsd: 0.025,
      atomicUnits: '25000',
      asset: 'USDC',
      status: 'settled',
      challengeId: 'mpp_ch_1',
      transactionRef: 'mpp_rcpt_1',
      latencyMs: 140,
      timestamp: '2026-11-22T10:00:00Z',
      headers: {
        challengeStatus: 402,
        challengeHeaderName: 'WWW-Authenticate',
        challengeHeaderValue: 'Payment ...',
        credentialHeaderName: 'Authorization',
        credentialHeaderValue: 'Payment ...',
        receiptStatus: 200,
        receiptHeaderName: 'Payment-Receipt',
        receiptHeaderValue: 'eyJzdGF0dXMiOiJzdWNjZXNzIn0',
      },
    },
    {
      id: 'rcpt-2',
      protocol: 'x402',
      rail: 'x402-exact-usdc',
      network: 'eip155:8453',
      agentId: 'agt-2',
      agentName: 'LedgerHawk',
      provider: 'Axiom',
      vertical: 'FinOps & Treasury',
      mcpServerId: 'mcp-aws-cost',
      mcpServerSlug: 'mcp-aws-cost-explorer',
      toolName: 'get_anomaly_breakdown',
      amountUsd: 0.045,
      atomicUnits: '45000',
      asset: 'USDC',
      status: 'settled',
      challengeId: 'x402_ch_2',
      transactionRef: '0xabc',
      latencyMs: 220,
      timestamp: '2026-11-22T10:05:00Z',
      headers: {
        challengeStatus: 402,
        challengeHeaderName: 'PAYMENT-REQUIRED',
        challengeHeaderValue: 'eyJ4NDAyVmVyc2lvbiI6Mn0',
        credentialHeaderName: 'PAYMENT-SIGNATURE',
        credentialHeaderValue: 'eyJ4NDAyVmVyc2lvbiI6Mn0',
        receiptStatus: 200,
        receiptHeaderName: 'PAYMENT-RESPONSE',
        receiptHeaderValue: 'eyJzdWNjZXNzIjp0cnVlfQ',
      },
    },
  ];

  const summary = summarizeMicropayments(receipts);
  assert.equal(summary.settledCalls, 2);
  assert.equal(summary.totalSpendUsd, 0.07);
  assert.equal(summary.mppCalls, 1);
  assert.equal(summary.x402Calls, 1);
  assert.equal(summary.avgLatencyMs, 180);
});
