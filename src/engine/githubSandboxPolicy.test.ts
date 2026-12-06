import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateGitHubDeveloperAccount,
  validateProductionUpgradeRequest,
} from './githubSandboxPolicy';

test('validateGitHubDeveloperAccount allows individual GitHub User accounts in sandbox mode', () => {
  const res = validateGitHubDeveloperAccount({
    id: 1024,
    login: 'octocat-dev',
    type: 'User',
    email: 'octocat@gmail.com',
    verifiedEmails: ['octocat@gmail.com'],
  });
  assert.equal(res.allowed, true);
  assert.equal(res.accessTier, 'sandbox');
  assert.equal(res.login, 'octocat-dev');
});

test('validateGitHubDeveloperAccount rejects Bot accounts and non-allowlisted orgs', () => {
  const botRes = validateGitHubDeveloperAccount({
    id: 99,
    login: 'ci-bot',
    type: 'Bot',
  });
  assert.equal(botRes.allowed, false);
  assert.equal(botRes.code, 'INVALID_ACCOUNT_TYPE');

  const orgRes = validateGitHubDeveloperAccount({
    id: 100,
    login: 'external-dev',
    type: 'User',
    organizations: ['random-org'],
    allowedOrgs: ['relay-partners'],
  });
  assert.equal(orgRes.allowed, false);
  assert.equal(orgRes.code, 'ORG_NOT_ALLOWLISTED');
});

test('validateProductionUpgradeRequest blocks consumer domains and accepts verified corporate emails', () => {
  const rejected = validateProductionUpgradeRequest({
    businessEmail: 'builder@gmail.com',
    companyName: 'Acme Robotics',
    roleTitle: 'Staff Engineer',
    useCase: 'Deploy automated SOC2 compliance audit agents to production.',
  });
  assert.equal(rejected.valid, false);
  assert.ok(rejected.errors.businessEmail);

  const accepted = validateProductionUpgradeRequest({
    businessEmail: 'builder@acmerobotics.io',
    companyName: 'Acme Robotics',
    roleTitle: 'Staff Engineer',
    useCase: 'Deploy automated SOC2 compliance audit agents to production.',
  });
  assert.equal(accepted.valid, true);
  assert.equal(accepted.normalized?.domain, 'acmerobotics.io');
});
