import test from 'node:test';
import assert from 'node:assert/strict';
import {
  domainToOrgId,
  extractEmailDomain,
  isBusinessEmail,
  isConsumerDomain,
  parseAllowedDomainsEnv,
  sanitizeDomainHint,
  validateBusinessIdentity,
} from './authPolicy.ts';

test('rejects personal consumer domains strictly', () => {
  const blocked = [
    'alice@gmail.com',
    'ALICE@GMAIL.COM',
    'bob@googlemail.com',
    'ops@outlook.com',
    'admin@yahoo.com',
    'dev@proton.me',
    'user@icloud.com',
  ];
  for (const email of blocked) {
    assert.equal(isBusinessEmail(email), false, `Expected ${email} to be rejected`);
    const res = validateBusinessIdentity({
      email,
      emailVerified: true,
      signInProvider: 'google.com',
    });
    assert.equal(res.allowed, false);
    assert.equal(res.code, 'CONSUMER_DOMAIN_BLOCKED');
  }
});

test('accepts verified corporate Google Workspace accounts', () => {
  const res = validateBusinessIdentity({
    email: 'cfo@meridian-finops.io',
    emailVerified: true,
    signInProvider: 'google.com',
  });
  assert.equal(res.allowed, true);
  assert.equal(res.code, 'OK');
  assert.equal(res.domain, 'meridian-finops.io');
  assert.equal(res.orgId, 'meridian-finops-io');
});

test('rejects unverified corporate emails and non-Google providers', () => {
  const unverified = validateBusinessIdentity({
    email: 'ops@acme.com',
    emailVerified: false,
    signInProvider: 'google.com',
  });
  assert.equal(unverified.allowed, false);
  assert.equal(unverified.code, 'EMAIL_NOT_VERIFIED');

  const wrongProvider = validateBusinessIdentity({
    email: 'ops@acme.com',
    emailVerified: true,
    signInProvider: 'password',
  });
  assert.equal(wrongProvider.allowed, false);
  assert.equal(wrongProvider.code, 'INVALID_PROVIDER');
});

test('enforces optional organization domain allowlist', () => {
  const allowlist = parseAllowedDomainsEnv('acme.com, gmail.com, corp.example.co.uk');
  assert.deepEqual(allowlist, ['acme.com', 'corp.example.co.uk']);

  const ok = validateBusinessIdentity({
    email: 'lead@acme.com',
    emailVerified: true,
    signInProvider: 'google.com',
    allowedDomains: allowlist,
  });
  assert.equal(ok.allowed, true);

  const denied = validateBusinessIdentity({
    email: 'lead@othercorp.com',
    emailVerified: true,
    signInProvider: 'google.com',
    allowedDomains: allowlist,
  });
  assert.equal(denied.allowed, false);
  assert.equal(denied.code, 'DOMAIN_NOT_ALLOWLISTED');
});

test('sanitizes domain hints and derives deterministic org slugs', () => {
  assert.equal(sanitizeDomainHint(' @Acme.COM '), 'acme.com');
  assert.equal(sanitizeDomainHint('https://acme.io/workspace'), 'acme.io');
  assert.equal(sanitizeDomainHint('not a domain'), null);
  assert.equal(extractEmailDomain('ops@sub.enterprise.io'), 'sub.enterprise.io');
  assert.equal(isConsumerDomain('gmail.com'), true);
  assert.equal(domainToOrgId('sub.enterprise.io'), 'sub-enterprise-io');
});
