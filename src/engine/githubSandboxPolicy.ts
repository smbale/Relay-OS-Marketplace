import {
  extractEmailDomain,
  isConsumerDomain,
  validateBusinessIdentity,
} from './authPolicy.ts';

export type WorkspaceAccessTier = 'production' | 'sandbox';
export type AuthProviderKind = 'google.com' | 'github.com';

export interface GitHubProfileInput {
  id: number;
  login: string;
  name?: string | null;
  type?: string | null;
  email?: string | null;
  verifiedEmails?: string[];
  avatarUrl?: string | null;
  organizations?: string[];
  allowedOrgs?: readonly string[];
  allowedDevelopers?: readonly string[];
}

export interface GitHubDeveloperValidationResult {
  allowed: boolean;
  code:
    | 'OK'
    | 'INVALID_ACCOUNT_TYPE'
    | 'MISSING_LOGIN'
    | 'ORG_NOT_ALLOWLISTED'
    | 'DEVELOPER_NOT_ALLOWLISTED';
  reason?: string;
  login: string | null;
  primaryEmail: string | null;
  accessTier: WorkspaceAccessTier;
}

export type UpgradeRequestStatus =
  | 'pending_email_verification'
  | 'business_email_verified'
  | 'approved';

export interface ProductionUpgradeRequestInput {
  businessEmail: string;
  companyName: string;
  roleTitle: string;
  useCase: string;
}

export interface ProductionUpgradeValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  normalized?: {
    businessEmail: string;
    domain: string;
    companyName: string;
    roleTitle: string;
    useCase: string;
  };
}

export interface ProductionUpgradeRecord {
  id: string;
  githubUid: string;
  githubLogin: string;
  businessEmail: string;
  domain: string;
  companyName: string;
  roleTitle: string;
  useCase: string;
  status: UpgradeRequestStatus;
  verificationCodeHint?: string;
  submittedAt: string;
  verifiedAt?: string;
}

const GITHUB_LOGIN_PATTERN = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;

export function parseCsvAllowlist(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Validates that a GitHub OAuth account is an eligible Developer account
 * permitted to enter the isolated Relay Developer Sandbox.
 */
export function validateGitHubDeveloperAccount(
  input: GitHubProfileInput,
): GitHubDeveloperValidationResult {
  const login = typeof input.login === 'string' ? input.login.trim() : '';
  if (!login || !GITHUB_LOGIN_PATTERN.test(login)) {
    return {
      allowed: false,
      code: 'MISSING_LOGIN',
      reason: 'GitHub developer handle could not be verified.',
      login: null,
      primaryEmail: null,
      accessTier: 'sandbox',
    };
  }

  // Restrict strictly to human GitHub User developer accounts (block Bot / Organization tokens)
  const accountType = (input.type ?? 'User').trim();
  if (accountType !== 'User') {
    return {
      allowed: false,
      code: 'INVALID_ACCOUNT_TYPE',
      reason: `GitHub account type "${accountType}" is not permitted. Only individual developer User accounts may access the sandbox.`,
      login,
      primaryEmail: null,
      accessTier: 'sandbox',
    };
  }

  const allowedDevelopers = (input.allowedDevelopers ?? [])
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  if (allowedDevelopers.length > 0 && !allowedDevelopers.includes(login.toLowerCase())) {
    return {
      allowed: false,
      code: 'DEVELOPER_NOT_ALLOWLISTED',
      reason: `GitHub developer @${login} is not on the authorized sandbox allowlist.`,
      login,
      primaryEmail: null,
      accessTier: 'sandbox',
    };
  }

  const allowedOrgs = (input.allowedOrgs ?? [])
    .map((o) => o.trim().toLowerCase())
    .filter(Boolean);
  if (allowedOrgs.length > 0) {
    const userOrgs = (input.organizations ?? []).map((o) => o.trim().toLowerCase());
    const hasMatch = userOrgs.some((org) => allowedOrgs.includes(org));
    if (!hasMatch) {
      return {
        allowed: false,
        code: 'ORG_NOT_ALLOWLISTED',
        reason: `GitHub account @${login} must belong to an authorized developer organization (${allowedOrgs.join(', ')}).`,
        login,
        primaryEmail: null,
        accessTier: 'sandbox',
      };
    }
  }

  const primaryEmail =
    (input.verifiedEmails ?? []).find((e) => typeof e === 'string' && e.includes('@')) ??
    (typeof input.email === 'string' && input.email.includes('@') ? input.email.trim() : null) ??
    `${login.toLowerCase()}@users.noreply.github.com`;

  return {
    allowed: true,
    code: 'OK',
    login,
    primaryEmail,
    accessTier: 'sandbox',
  };
}

/**
 * Validates a sandbox developer's request to upgrade to Production Access
 * using a verified corporate/business email (consumer email domains strictly blocked).
 */
export function validateProductionUpgradeRequest(
  input: ProductionUpgradeRequestInput,
  allowedBusinessDomains: readonly string[] = [],
): ProductionUpgradeValidationResult {
  const errors: Record<string, string> = {};
  const businessEmail = (input.businessEmail ?? '').trim().toLowerCase();
  const companyName = (input.companyName ?? '').trim();
  const roleTitle = (input.roleTitle ?? '').trim();
  const useCase = (input.useCase ?? '').trim();

  const domain = extractEmailDomain(businessEmail);
  if (!businessEmail) {
    errors.businessEmail = 'Business email address is required.';
  } else if (!domain) {
    errors.businessEmail = 'Enter a valid corporate email address (for example, dev@company.com).';
  } else if (isConsumerDomain(domain) || domain.endsWith('.github.com')) {
    errors.businessEmail = `Personal or non-corporate domain (@${domain}) is not eligible for production access. Use a verified business email.`;
  } else {
    const policy = validateBusinessIdentity({
      email: businessEmail,
      emailVerified: true,
      signInProvider: 'google.com',
      allowedDomains: allowedBusinessDomains,
    });
    if (!policy.allowed) {
      errors.businessEmail =
        policy.reason ?? 'Business email domain is not eligible for production access.';
    }
  }

  if (companyName.length < 2 || companyName.length > 100) {
    errors.companyName = 'Enter your company or organization name (2–100 characters).';
  }

  if (roleTitle.length < 2 || roleTitle.length > 80) {
    errors.roleTitle = 'Enter your engineering or operations role (2–80 characters).';
  }

  if (useCase.length < 12 || useCase.length > 600) {
    errors.useCase = 'Describe your intended production workload (12–600 characters).';
  }

  if (Object.keys(errors).length > 0 || !domain) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: {},
    normalized: {
      businessEmail,
      domain,
      companyName,
      roleTitle,
      useCase,
    },
  };
}
