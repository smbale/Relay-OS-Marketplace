/**
 * Pure strict Google Business Account enforcement policy.
 * Shared across client auth gate and server-side Firebase ID token verification.
 */

export const BLOCKED_CONSUMER_DOMAINS: readonly string[] = [
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'ymail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'zoho.com',
  'gmx.com',
  'mail.com',
  'fastmail.com',
  'hey.com',
  'tutanota.com',
  'tuta.io',
] as const;

const BLOCKED_DOMAIN_SET = new Set<string>(BLOCKED_CONSUMER_DOMAINS);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DOMAIN_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export interface BusinessIdentityInput {
  email?: string | null;
  emailVerified?: boolean;
  signInProvider?: string | null;
  hostedDomainClaim?: string | null;
  allowedDomains?: readonly string[];
}

export interface BusinessIdentityResult {
  allowed: boolean;
  domain: string | null;
  orgId: string | null;
  code:
    | 'OK'
    | 'MISSING_EMAIL'
    | 'INVALID_EMAIL_FORMAT'
    | 'EMAIL_NOT_VERIFIED'
    | 'INVALID_PROVIDER'
    | 'CONSUMER_DOMAIN_BLOCKED'
    | 'DOMAIN_NOT_ALLOWLISTED';
  reason?: string;
}

export function extractEmailDomain(email: string | null | undefined): string | null {
  if (!email || typeof email !== 'string') return null;
  const trimmed = email.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(trimmed)) return null;
  const parts = trimmed.split('@');
  if (parts.length !== 2) return null;
  const domain = parts[1];
  return DOMAIN_PATTERN.test(domain) ? domain : null;
}

export function sanitizeDomainHint(input: string): string | null {
  const cleaned = input.trim().toLowerCase().replace(/^@+/, '').replace(/^https?:\/\//, '').split('/')[0];
  if (!cleaned) return null;
  return DOMAIN_PATTERN.test(cleaned) ? cleaned : null;
}

export function isConsumerDomain(domain: string): boolean {
  return BLOCKED_DOMAIN_SET.has(domain.trim().toLowerCase());
}

export function isBusinessEmail(email: string | null | undefined): boolean {
  const domain = extractEmailDomain(email);
  if (!domain) return false;
  return !isConsumerDomain(domain);
}

export function domainToOrgId(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function parseAllowedDomainsEnv(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((d) => sanitizeDomainHint(d))
    .filter((d): d is string => d !== null && !isConsumerDomain(d));
}

export function validateBusinessIdentity(input: BusinessIdentityInput): BusinessIdentityResult {
  if (!input.email || typeof input.email !== 'string' || !input.email.trim()) {
    return {
      allowed: false,
      domain: null,
      orgId: null,
      code: 'MISSING_EMAIL',
      reason: 'A verified Google Workspace business email address is required.',
    };
  }

  const domain = extractEmailDomain(input.email);
  if (!domain) {
    return {
      allowed: false,
      domain: null,
      orgId: null,
      code: 'INVALID_EMAIL_FORMAT',
      reason: 'Email address format is invalid.',
    };
  }

  if (input.emailVerified !== true) {
    return {
      allowed: false,
      domain,
      orgId: null,
      code: 'EMAIL_NOT_VERIFIED',
      reason: 'Your corporate Google account email must be verified before accessing Relay.',
    };
  }

  if (input.signInProvider && input.signInProvider !== 'google.com') {
    return {
      allowed: false,
      domain,
      orgId: null,
      code: 'INVALID_PROVIDER',
      reason: 'Only Google Workspace authentication is permitted.',
    };
  }

  if (isConsumerDomain(domain)) {
    return {
      allowed: false,
      domain,
      orgId: null,
      code: 'CONSUMER_DOMAIN_BLOCKED',
      reason: `Personal account domain (@${domain}) is strictly blocked. Sign in with a Google Workspace corporate domain (e.g., name@company.com).`,
    };
  }

  const allowlist = (input.allowedDomains ?? [])
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);

  if (allowlist.length > 0 && !allowlist.includes(domain)) {
    return {
      allowed: false,
      domain,
      orgId: null,
      code: 'DOMAIN_NOT_ALLOWLISTED',
      reason: `Workspace domain "${domain}" is not authorized for this organization deployment.`,
    };
  }

  return {
    allowed: true,
    domain,
    orgId: domainToOrgId(domain),
    code: 'OK',
  };
}
