import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateEscrowCentsSplit,
  centsToUsd,
  isValidStripePaymentIntentId,
  mapStripeStatusToSettlementStatus,
  resolveSafeAppOrigin,
  usdToCents,
  validateEscrowIntentPayload,
} from './stripeEscrow.ts';

test('computes exact integer-cent 12% / 88% escrow split with zero rounding drift', () => {
  const split = calculateEscrowCentsSplit(usdToCents(143.75));
  assert.equal(split.amountCents, 14375);
  assert.equal(split.platformFeeCents, 1725);
  assert.equal(split.providerPayoutCents, 12650);
  assert.equal(split.platformFeeCents + split.providerPayoutCents, split.amountCents);
  assert.equal(centsToUsd(split.providerPayoutCents), 126.5);
});

test('rejects out-of-bounds and malformed escrow payloads', () => {
  const tooSmall = validateEscrowIntentPayload({
    taskId: 'dsp-9045',
    agentId: 'agt-veritas',
    agentName: 'Veritas Auditor',
    provider: 'Veritas AI',
    vertical: 'Compliance & Audit',
    amountUsd: 4.5,
  });
  assert.equal(tooSmall.valid, false);

  const badId = validateEscrowIntentPayload({
    taskId: '../bad/id',
    agentId: 'agt-veritas',
    agentName: 'Veritas Auditor',
    provider: 'Veritas AI',
    vertical: 'Compliance & Audit',
    amountUsd: 120,
  });
  assert.equal(badId.valid, false);

  const valid = validateEscrowIntentPayload({
    taskId: 'dsp-9050',
    agentId: 'agt-veritas',
    agentName: 'Veritas Auditor',
    provider: 'Veritas AI',
    vertical: 'Compliance & Audit',
    amountUsd: 185.5,
  });
  assert.equal(valid.valid, true);
  if (valid.valid) {
    assert.equal(valid.split.amountCents, 18550);
  }
});

test('maps Stripe PaymentIntent statuses to Relay settlement statuses', () => {
  assert.equal(mapStripeStatusToSettlementStatus('requires_capture'), 'locked');
  assert.equal(mapStripeStatusToSettlementStatus('requires_payment_method'), 'locked');
  assert.equal(mapStripeStatusToSettlementStatus('succeeded'), 'settled');
  assert.equal(mapStripeStatusToSettlementStatus('canceled'), 'refunded');
});

test('validates Stripe PaymentIntent IDs and safe redirect origins', () => {
  assert.equal(isValidStripePaymentIntentId('pi_3Qx9AbCdEfGh1234'), true);
  assert.equal(isValidStripePaymentIntentId('not_a_pi'), false);
  assert.equal(
    resolveSafeAppOrigin('https://relay.example.com/path?x=1', 'https://evil.example'),
    'https://relay.example.com',
  );
  assert.equal(resolveSafeAppOrigin('javascript:alert(1)', 'http://localhost:3000'), 'http://localhost:3000');
});
