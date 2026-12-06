import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import {
  parseCsvAllowlist,
  validateGitHubDeveloperAccount,
  validateProductionUpgradeRequest,
  type ProductionUpgradeRecord,
} from '../src/engine/githubSandboxPolicy.ts';
import { parseAllowedDomainsEnv } from '../src/engine/authPolicy.ts';

export interface VerifiedSandboxDeveloper {
  uid: string;
  githubId: number;
  githubLogin: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  domain: string;
  orgId: string;
  accessTier: 'sandbox';
  authProvider: 'github.com';
}

interface SandboxTokenPayload {
  uid: string;
  githubId: number;
  githubLogin: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  iat: number;
  exp: number;
}

const SESSION_SIGNING_SECRET =
  (process.env.GITHUB_SESSION_SECRET ?? '').trim() || crypto.randomBytes(32).toString('hex');

const SANDBOX_TOKEN_TTL_SEC = 60 * 60 * 8; // 8 hours
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

const pendingOAuthStates = new Map<string, { createdAt: number; redirectUri: string }>();
const upgradeRequestsByUid = new Map<string, ProductionUpgradeRecord>();
const upgradeVerificationCodes = new Map<string, { codeHash: string; expiresAt: number }>();

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function signPayload(encodedPayload: string): string {
  return crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encodedPayload)
    .digest('base64url');
}

export function issueSandboxSessionToken(dev: {
  githubId: number;
  githubLogin: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
}): { token: string; user: VerifiedSandboxDeveloper } {
  const nowSec = Math.floor(Date.now() / 1000);
  const uid = `github-${dev.githubId}`;
  const payload: SandboxTokenPayload = {
    uid,
    githubId: dev.githubId,
    githubLogin: dev.githubLogin,
    email: dev.email,
    displayName: dev.displayName,
    avatarUrl: dev.avatarUrl,
    iat: nowSec,
    exp: nowSec + SANDBOX_TOKEN_TTL_SEC,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const signature = signPayload(encoded);
  const token = `ghsb.${encoded}.${signature}`;

  const user: VerifiedSandboxDeveloper = {
    uid,
    githubId: dev.githubId,
    githubLogin: dev.githubLogin,
    email: dev.email,
    displayName: dev.displayName,
    avatarUrl: dev.avatarUrl,
    domain: `sandbox.github/${dev.githubLogin.toLowerCase()}`,
    orgId: `sandbox-gh-${dev.githubLogin.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    accessTier: 'sandbox',
    authProvider: 'github.com',
  };

  return { token, user };
}

export function verifySandboxSessionToken(token: string): VerifiedSandboxDeveloper | null {
  if (!token || !token.startsWith('ghsb.') || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'ghsb') return null;
  const [, encoded, providedSig] = parts;
  const expectedSig = signPayload(encoded);

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as SandboxTokenPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < nowSec) {
      return null;
    }
    if (!parsed.uid || !parsed.githubLogin || !parsed.email) {
      return null;
    }

    return {
      uid: parsed.uid,
      githubId: parsed.githubId,
      githubLogin: parsed.githubLogin,
      email: parsed.email,
      displayName: parsed.displayName || parsed.githubLogin,
      avatarUrl: parsed.avatarUrl ?? null,
      domain: `sandbox.github/${parsed.githubLogin.toLowerCase()}`,
      orgId: `sandbox-gh-${parsed.githubLogin.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      accessTier: 'sandbox',
      authProvider: 'github.com',
    };
  } catch {
    return null;
  }
}

export function getGitHubOAuthConfig(port: number) {
  const clientId = (process.env.GITHUB_CLIENT_ID ?? '').trim();
  const clientSecret = (process.env.GITHUB_CLIENT_SECRET ?? '').trim();
  const rawAppUrl = (process.env.APP_URL ?? '').trim().replace(/\/+$/, '');
  const baseOrigin =
    rawAppUrl && /^https?:\/\//i.test(rawAppUrl) ? rawAppUrl : `http://localhost:${port}`;
  const callbackUrl = `${baseOrigin}/auth/github/callback`;
  const allowedOrgs = parseCsvAllowlist(process.env.ALLOWED_GITHUB_ORGS);
  const allowedDevelopers = parseCsvAllowlist(process.env.ALLOWED_GITHUB_DEVELOPERS);

  return {
    configured: Boolean(clientId && clientSecret),
    clientId,
    clientSecret,
    baseOrigin,
    callbackUrl,
    allowedOrgs,
    allowedDevelopers,
  };
}

function pruneExpiredStates() {
  const now = Date.now();
  for (const [state, meta] of pendingOAuthStates.entries()) {
    if (now - meta.createdAt > OAUTH_STATE_TTL_MS) {
      pendingOAuthStates.delete(state);
    }
  }
}

function safeJsonForInlineScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function sendPopupResultHtml(
  res: Response,
  payload: Record<string, unknown>,
  fallbackMessage: string,
) {
  const serialized = safeJsonForInlineScript(payload);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Relay GitHub Developer Sandbox Authentication</title>
  </head>
  <body style="font-family: system-ui, -apple-system, sans-serif; padding: 24px; color: #0f172a;">
    <p>${fallbackMessage}</p>
    <script>
      (function () {
        var payload = ${serialized};
        if (window.opener && typeof window.opener.postMessage === 'function') {
          window.opener.postMessage(payload, '*');
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
  </body>
</html>`);
}

export function handleGetGitHubConfig(port: number) {
  return (_req: Request, res: Response) => {
    const cfg = getGitHubOAuthConfig(port);
    res.json({
      configured: cfg.configured,
      callbackUrl: cfg.callbackUrl,
      accessTier: 'sandbox',
      restrictedToDeveloperAccounts: true,
      allowedOrgsCount: cfg.allowedOrgs.length,
    });
  };
}

export function handleGetGitHubAuthUrl(port: number) {
  return (_req: Request, res: Response) => {
    const cfg = getGitHubOAuthConfig(port);
    if (!cfg.configured) {
      res.status(503).json({
        configured: false,
        callbackUrl: cfg.callbackUrl,
        error:
          'GitHub OAuth is not configured yet. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings -> Secrets and register the callback URL in GitHub Developer Settings.',
        code: 'GITHUB_OAUTH_NOT_CONFIGURED',
      });
      return;
    }

    pruneExpiredStates();
    const state = crypto.randomBytes(24).toString('hex');
    pendingOAuthStates.set(state, {
      createdAt: Date.now(),
      redirectUri: cfg.callbackUrl,
    });

    const scope =
      cfg.allowedOrgs.length > 0 ? 'read:user user:email read:org' : 'read:user user:email';

    const params = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: cfg.callbackUrl,
      scope,
      state,
      allow_signup: 'false',
    });

    const url = `https://github.com/login/oauth/authorize?${params.toString()}`;
    res.json({ url, callbackUrl: cfg.callbackUrl });
  };
}

export function handleGitHubOAuthCallback(port: number) {
  return async (req: Request, res: Response) => {
    const cfg = getGitHubOAuthConfig(port);
    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
    const oauthError = typeof req.query.error === 'string' ? req.query.error.trim() : '';

    if (oauthError) {
      sendPopupResultHtml(
        res,
        {
          type: 'GITHUB_OAUTH_ERROR',
          error: `GitHub authorization declined (${oauthError}).`,
        },
        'GitHub sign-in was canceled. You can close this window.',
      );
      return;
    }

    if (!cfg.configured || !code || !state) {
      sendPopupResultHtml(
        res,
        {
          type: 'GITHUB_OAUTH_ERROR',
          error: 'Missing or invalid GitHub OAuth callback parameters.',
        },
        'GitHub sign-in failed. You can close this window.',
      );
      return;
    }

    pruneExpiredStates();
    const storedState = pendingOAuthStates.get(state);
    pendingOAuthStates.delete(state);
    if (!storedState) {
      sendPopupResultHtml(
        res,
        {
          type: 'GITHUB_OAUTH_ERROR',
          error: 'OAuth state verification failed or expired. Please try signing in again.',
        },
        'OAuth state verification failed. You can close this window.',
      );
      return;
    }

    try {
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          code,
          redirect_uri: storedState.redirectUri,
          state,
        }),
      });

      const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
        access_token?: string;
        error?: string;
        error_description?: string;
      };

      if (!tokenRes.ok || !tokenJson.access_token) {
        sendPopupResultHtml(
          res,
          {
            type: 'GITHUB_OAUTH_ERROR',
            error:
              tokenJson.error_description ||
              tokenJson.error ||
              'Failed to exchange GitHub authorization code.',
          },
          'GitHub token exchange failed. You can close this window.',
        );
        return;
      }

      const ghHeaders = {
        Authorization: `Bearer ${tokenJson.access_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'relay-enterprise-control-plane',
      };

      const [userRes, emailsRes, orgsRes] = await Promise.all([
        fetch('https://api.github.com/user', { headers: ghHeaders }),
        fetch('https://api.github.com/user/emails', { headers: ghHeaders }),
        cfg.allowedOrgs.length > 0
          ? fetch('https://api.github.com/user/orgs', { headers: ghHeaders })
          : Promise.resolve(null),
      ]);

      if (!userRes.ok) {
        sendPopupResultHtml(
          res,
          {
            type: 'GITHUB_OAUTH_ERROR',
            error: 'Could not retrieve GitHub developer profile.',
          },
          'GitHub profile lookup failed. You can close this window.',
        );
        return;
      }

      const ghUser = (await userRes.json()) as {
        id: number;
        login: string;
        name?: string | null;
        type?: string | null;
        email?: string | null;
        avatar_url?: string | null;
      };

      const verifiedEmails: string[] = [];
      if (emailsRes.ok) {
        const emailList = (await emailsRes.json().catch(() => [])) as Array<{
          email?: string;
          verified?: boolean;
          primary?: boolean;
        }>;
        const sorted = [...emailList].sort((a, b) => Number(Boolean(b.primary)) - Number(Boolean(a.primary)));
        for (const item of sorted) {
          if (item.verified && typeof item.email === 'string') {
            verifiedEmails.push(item.email);
          }
        }
      }

      const orgLogins: string[] = [];
      if (orgsRes && orgsRes.ok) {
        const orgList = (await orgsRes.json().catch(() => [])) as Array<{ login?: string }>;
        for (const org of orgList) {
          if (typeof org.login === 'string') orgLogins.push(org.login);
        }
      }

      const validation = validateGitHubDeveloperAccount({
        id: ghUser.id,
        login: ghUser.login,
        name: ghUser.name,
        type: ghUser.type,
        email: ghUser.email,
        verifiedEmails,
        avatarUrl: ghUser.avatar_url,
        organizations: orgLogins,
        allowedOrgs: cfg.allowedOrgs,
        allowedDevelopers: cfg.allowedDevelopers,
      });

      if (!validation.allowed || !validation.login || !validation.primaryEmail) {
        sendPopupResultHtml(
          res,
          {
            type: 'GITHUB_OAUTH_ERROR',
            error:
              validation.reason ??
              'This GitHub account is not eligible for Developer Sandbox access.',
          },
          'Access restricted. You can close this window.',
        );
        return;
      }

      const { token, user } = issueSandboxSessionToken({
        githubId: ghUser.id,
        githubLogin: validation.login,
        email: validation.primaryEmail,
        displayName: ghUser.name?.trim() || `@${validation.login}`,
        avatarUrl: ghUser.avatar_url ?? null,
      });

      sendPopupResultHtml(
        res,
        {
          type: 'GITHUB_OAUTH_SUCCESS',
          sandboxToken: token,
          user,
          upgradeRequest: upgradeRequestsByUid.get(user.uid) ?? null,
        },
        'GitHub Developer Sandbox authentication succeeded. Closing window...',
      );
    } catch {
      sendPopupResultHtml(
        res,
        {
          type: 'GITHUB_OAUTH_ERROR',
          error: 'Unexpected error completing GitHub OAuth sign-in.',
        },
        'Authentication failed. You can close this window.',
      );
    }
  };
}

export function getUpgradeRequestForUid(uid: string): ProductionUpgradeRecord | null {
  return upgradeRequestsByUid.get(uid) ?? null;
}

export function createSandboxUpgradeRequest(
  sandboxUser: VerifiedSandboxDeveloper,
  body: Record<string, unknown>,
):
  | { ok: true; record: ProductionUpgradeRecord; verificationCode: string }
  | { ok: false; status: number; error: string; fieldErrors?: Record<string, string> } {
  const allowedDomains = parseAllowedDomainsEnv(process.env.ALLOWED_BUSINESS_DOMAINS);
  const validation = validateProductionUpgradeRequest(
    {
      businessEmail: typeof body.businessEmail === 'string' ? body.businessEmail : '',
      companyName: typeof body.companyName === 'string' ? body.companyName : '',
      roleTitle: typeof body.roleTitle === 'string' ? body.roleTitle : '',
      useCase: typeof body.useCase === 'string' ? body.useCase : '',
    },
    allowedDomains,
  );

  if (!validation.valid || !validation.normalized) {
    const firstErr =
      Object.values(validation.errors)[0] ?? 'Invalid production upgrade request details.';
    return {
      ok: false,
      status: 400,
      error: firstErr,
      fieldErrors: validation.errors,
    };
  }

  const verificationCode = String(crypto.randomInt(100000, 999999));
  const codeHash = crypto.createHash('sha256').update(verificationCode).digest('hex');

  const record: ProductionUpgradeRecord = {
    id: `upg-${crypto.randomBytes(4).toString('hex')}`,
    githubUid: sandboxUser.uid,
    githubLogin: sandboxUser.githubLogin,
    businessEmail: validation.normalized.businessEmail,
    domain: validation.normalized.domain,
    companyName: validation.normalized.companyName,
    roleTitle: validation.normalized.roleTitle,
    useCase: validation.normalized.useCase,
    status: 'pending_email_verification',
    verificationCodeHint: `6-digit domain verification challenge issued for ${validation.normalized.businessEmail}`,
    submittedAt: new Date().toISOString(),
  };

  upgradeRequestsByUid.set(sandboxUser.uid, record);
  upgradeVerificationCodes.set(sandboxUser.uid, {
    codeHash,
    expiresAt: Date.now() + 15 * 60 * 1000,
  });

  return { ok: true, record, verificationCode };
}

export function verifySandboxUpgradeEmailCode(
  sandboxUser: VerifiedSandboxDeveloper,
  submittedCode: string,
):
  | { ok: true; record: ProductionUpgradeRecord }
  | { ok: false; status: number; error: string } {
  const record = upgradeRequestsByUid.get(sandboxUser.uid);
  const stored = upgradeVerificationCodes.get(sandboxUser.uid);

  if (!record || !stored) {
    return {
      ok: false,
      status: 404,
      error: 'No pending production upgrade request found for this sandbox account.',
    };
  }

  if (Date.now() > stored.expiresAt) {
    upgradeVerificationCodes.delete(sandboxUser.uid);
    return {
      ok: false,
      status: 410,
      error: 'Verification challenge expired. Submit a fresh production upgrade request.',
    };
  }

  const cleaned = submittedCode.trim();
  const submittedHash = crypto.createHash('sha256').update(cleaned).digest('hex');
  const a = Buffer.from(submittedHash);
  const b = Buffer.from(stored.codeHash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return {
      ok: false,
      status: 400,
      error: 'Verification code does not match. Check the 6-digit code and try again.',
    };
  }

  const verifiedRecord: ProductionUpgradeRecord = {
    ...record,
    status: 'business_email_verified',
    verifiedAt: new Date().toISOString(),
  };
  upgradeRequestsByUid.set(sandboxUser.uid, verifiedRecord);
  upgradeVerificationCodes.delete(sandboxUser.uid);

  return { ok: true, record: verifiedRecord };
}
