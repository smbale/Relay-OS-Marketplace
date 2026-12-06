import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateBusinessIdentity } from './src/engine/authPolicy.ts';
import { validateEscrowIntentPayload } from './src/engine/stripeEscrow.ts';

/**
 * Static + Policy verification suite for the Dirty Dozen security invariants.
 * Verifies both runtime policy logic and deployed firestore.rules structural guards.
 */

const rulesPath = fs.existsSync(path.resolve('firestore.rules'))
  ? path.resolve('firestore.rules')
  : path.resolve('DRAFT_firestore.rules');

const rulesSource = fs.readFileSync(rulesPath, 'utf8');

test('Dirty Dozen #1 & #2: Strict business email verification and consumer domain blocking', () => {
  assert.match(rulesSource, /rules_version\s*=\s*'2';/);
  assert.match(rulesSource, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.ok(rulesSource.includes('gmail\\\\.com'));
  assert.ok(rulesSource.includes('outlook\\\\.com'));

  const gmailAttempt = validateBusinessIdentity({
    email: 'alice@gmail.com',
    emailVerified: true,
    signInProvider: 'google.com',
  });
  assert.equal(gmailAttempt.allowed, false);
  assert.equal(gmailAttempt.code, 'CONSUMER_DOMAIN_BLOCKED');

  const unverifiedCorp = validateBusinessIdentity({
    email: 'cfo@acme.com',
    emailVerified: false,
    signInProvider: 'google.com',
  });
  assert.equal(unverifiedCorp.allowed, false);
  assert.equal(unverifiedCorp.code, 'EMAIL_NOT_VERIFIED');
});

test('Dirty Dozen #3, #4, #8: Default-deny safety net, Master Gate, PII isolation, and ID guard', () => {
  assert.match(rulesSource, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rulesSource, /function isValidId\(id\)/);
  assert.match(rulesSource, /match \/users\/\{userId\}\/private\/profile/);
  assert.match(rulesSource, /request\.auth\.uid == userId/);
  assert.match(rulesSource, /get\(\/databases\/\$\(database\)\/documents\/organizations\/\$\(orgId\)\)/);
});

test('Dirty Dozen #5, #6, #7, #9, #10, #11, #12: Validation blueprints, terminal lock, atomicity, and timestamps', () => {
  assert.match(rulesSource, /function isValidDispatchRecord\(data\)/);
  assert.match(rulesSource, /function isValidStripePaymentRecord\(data\)/);
  assert.match(rulesSource, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rulesSource, /existing\(\)\.state != 'completed' && existing\(\)\.state != 'canceled'/);
  assert.match(rulesSource, /existing\(\)\.status != 'succeeded' && existing\(\)\.status != 'canceled'/);
  assert.match(rulesSource, /existsAfter\(\/databases\/\$\(database\)\/documents\/organizations\/\$\(orgId\)\/dispatches\//);
  assert.match(rulesSource, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesSource, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rulesSource, /data\.role == 'member'/);

  // Also ensure server-side Stripe validation rejects malformed IDs and out-of-bounds amounts
  const badPayload = validateEscrowIntentPayload({
    taskId: '../../evil',
    agentId: 'agt-1',
    agentName: 'Agent',
    provider: 'Provider',
    vertical: 'FinOps',
    amountUsd: 100,
  });
  assert.equal(badPayload.valid, false);
});

test('MicropaymentReceipt (MPP & x402) rules enforce org isolation, amount bounds, and immutability', () => {
  assert.match(rulesSource, /function isValidMicropaymentReceipt\(data\)/);
  assert.match(rulesSource, /match \/micropayments\/\{receiptId\}/);
  assert.match(rulesSource, /data\.protocol in \['MPP', 'x402'\]/);
  assert.match(rulesSource, /data\.amountUsd >= 0\.001 && data\.amountUsd <= 25/);
  assert.match(rulesSource, /allow update: if false;/);
});
