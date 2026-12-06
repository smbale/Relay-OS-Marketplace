import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import Stripe from 'stripe';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  parseAllowedDomainsEnv,
  validateBusinessIdentity,
} from './src/engine/authPolicy.ts';
import {
  MAX_ESCROW_CENTS,
  MIN_ESCROW_CENTS,
  SAFE_ID_REGEX,
  isValidStripePaymentIntentId,
  resolveSafeAppOrigin,
  usdToCents,
  validateEscrowIntentPayload,
} from './src/engine/stripeEscrow.ts';
import {
  MAX_PAY_PER_CALL_USD,
  MIN_PAY_PER_CALL_USD,
  MPP_RAIL_METADATA,
  X402_NETWORK_METADATA,
} from './src/engine/payPerCall.ts';
import { PayPerCallChallengeStore } from './src/engine/payPerCallServer.ts';
import { buildStandardA2AAgentCard } from './src/engine/a2aServer.ts';
import {
  createSandboxUpgradeRequest,
  getUpgradeRequestForUid,
  handleGetGitHubAuthUrl,
  handleGetGitHubConfig,
  handleGitHubOAuthCallback,
  verifySandboxSessionToken,
  verifySandboxUpgradeEmailCode,
  type VerifiedSandboxDeveloper,
} from './server/githubSandboxAuth.ts';
import {
  deleteA2ADeployment,
  deployGoogleAiStudioA2AServer,
  executeA2AJsonRpc,
  getA2ADeploymentBySlug,
  listA2ADeployments,
} from './server/a2aGateway.ts';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

const ROOT_DIR = import.meta.dirname ?? process.cwd();

function loadFirebaseConfig(): FirebaseAppletConfig {
  const candidates = [
    path.resolve(ROOT_DIR, 'firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];
  for (const configPath of candidates) {
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, 'utf8');
      return JSON.parse(raw) as FirebaseAppletConfig;
    }
  }
  const fallbackProjectId =
    process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || '';
  return { projectId: fallbackProjectId };
}

const firebaseConfig = loadFirebaseConfig();
const adminApp =
  getApps().length > 0
    ? getApps()[0]
    : initializeApp(firebaseConfig.projectId ? { projectId: firebaseConfig.projectId } : undefined);
const adminAuth = getAuth(adminApp);

const allowedBusinessDomains = parseAllowedDomainsEnv(process.env.ALLOWED_BUSINESS_DOMAINS);

function getStripeClient(): { client: Stripe | null; mode: 'live' | 'test' | 'unconfigured' } {
  const secretKey = (process.env.STRIPE_SECRET_KEY ?? '').trim();
  if (!secretKey || !secretKey.startsWith('sk_')) {
    return { client: null, mode: 'unconfigured' };
  }
  const mode = secretKey.startsWith('sk_live_') ? 'live' : 'test';
  return {
    client: new Stripe(secretKey),
    mode,
  };
}

interface VerifiedBusinessUser {
  uid: string;
  email: string;
  domain: string;
  orgId: string;
  name: string;
}

interface VerifiedWorkspaceUser {
  uid: string;
  email: string;
  domain: string;
  orgId: string;
  name: string;
  accessTier: 'production' | 'sandbox';
  authProvider: 'google.com' | 'github.com';
  githubLogin?: string;
}

interface AuthenticatedRequest extends Request {
  businessUser?: VerifiedBusinessUser;
  sandboxUser?: VerifiedSandboxDeveloper;
  workspaceUser?: VerifiedWorkspaceUser;
}

const payPerCallStore = new PayPerCallChallengeStore();

function extractBearerToken(req: Request): string | null {
  const relayAuthHeader = req.headers['x-relay-auth'];
  const authHeader =
    typeof relayAuthHeader === 'string' && relayAuthHeader.startsWith('Bearer ')
      ? relayAuthHeader
      : req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length > 8192) {
    return null;
  }
  return token;
}

function resolvePublicBaseOrigin(req: Request, port: number): string {
  const rawAppUrl = (process.env.APP_URL ?? '').trim().replace(/\/+$/, '');
  if (rawAppUrl && /^https?:\/\//i.test(rawAppUrl)) {
    return rawAppUrl;
  }
  if (typeof req.headers.origin === 'string' && /^https?:\/\//i.test(req.headers.origin)) {
    return resolveSafeAppOrigin(process.env.APP_URL, req.headers.origin);
  }
  const host = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';
  if (host && /^[a-z0-9.-]+(?::\d+)?$/i.test(host)) {
    const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    return `${proto}://${host}`;
  }
  return `http://localhost:${port}`;
}

async function requireBusinessAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const idToken = extractBearerToken(req);
  if (!idToken) {
    res.status(401).json({
      error: 'Missing Bearer authentication token. Sign in with a verified Google business account.',
      code: 'UNAUTHENTICATED',
    });
    return;
  }

  if (idToken.startsWith('ghsb.')) {
    res.status(403).json({
      error:
        'Developer Sandbox sessions cannot access production billing or settlement APIs. Request a production upgrade with a verified business email.',
      code: 'SANDBOX_PRODUCTION_REQUIRED',
    });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const signInProvider =
      typeof decoded.firebase?.sign_in_provider === 'string'
        ? decoded.firebase.sign_in_provider
        : null;

    const policy = validateBusinessIdentity({
      email: decoded.email ?? null,
      emailVerified: decoded.email_verified === true,
      signInProvider,
      allowedDomains: allowedBusinessDomains,
    });

    if (!policy.allowed || !policy.domain || !policy.orgId || !decoded.email) {
      res.status(403).json({
        error: policy.reason ?? 'Business account verification failed.',
        code: policy.code,
      });
      return;
    }

    const name =
      typeof decoded.name === 'string' && decoded.name.trim() ? decoded.name.trim() : decoded.email;
    req.businessUser = {
      uid: decoded.uid,
      email: decoded.email,
      domain: policy.domain,
      orgId: policy.orgId,
      name,
    };
    req.workspaceUser = {
      ...req.businessUser,
      accessTier: 'production',
      authProvider: 'google.com',
    };
    next();
  } catch {
    res.status(401).json({
      error: 'Authentication token could not be verified or has expired.',
      code: 'TOKEN_VERIFICATION_FAILED',
    });
  }
}

function requireSandboxAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error: 'Missing GitHub Developer Sandbox session token.',
      code: 'UNAUTHENTICATED',
    });
    return;
  }

  const sandboxUser = verifySandboxSessionToken(token);
  if (!sandboxUser) {
    res.status(401).json({
      error: 'GitHub Developer Sandbox session has expired or is invalid. Please sign in again.',
      code: 'INVALID_SANDBOX_TOKEN',
    });
    return;
  }

  req.sandboxUser = sandboxUser;
  req.workspaceUser = {
    uid: sandboxUser.uid,
    email: sandboxUser.email,
    domain: sandboxUser.domain,
    orgId: sandboxUser.orgId,
    name: sandboxUser.displayName,
    accessTier: 'sandbox',
    authProvider: 'github.com',
    githubLogin: sandboxUser.githubLogin,
  };
  next();
}

async function requireWorkspaceAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error: 'Authentication required. Sign in with Google Workspace or GitHub Developer Sandbox.',
      code: 'UNAUTHENTICATED',
    });
    return;
  }

  if (token.startsWith('ghsb.')) {
    const sandboxUser = verifySandboxSessionToken(token);
    if (!sandboxUser) {
      res.status(401).json({
        error: 'GitHub Developer Sandbox session has expired or is invalid.',
        code: 'INVALID_SANDBOX_TOKEN',
      });
      return;
    }
    req.sandboxUser = sandboxUser;
    req.workspaceUser = {
      uid: sandboxUser.uid,
      email: sandboxUser.email,
      domain: sandboxUser.domain,
      orgId: sandboxUser.orgId,
      name: sandboxUser.displayName,
      accessTier: 'sandbox',
      authProvider: 'github.com',
      githubLogin: sandboxUser.githubLogin,
    };
    next();
    return;
  }

  await requireBusinessAuth(req, res, next);
}

function resolveListenPort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const cliPort = Number(process.argv[portFlagIdx + 1]);
    if (Number.isInteger(cliPort) && cliPort > 0 && cliPort < 65536) {
      return cliPort;
    }
  }
  const envPort = Number(process.env.PORT);
  if (Number.isInteger(envPort) && envPort > 0 && envPort < 65536) {
    return envPort;
  }
  return 3000;
}

async function startServer() {
  const app = express();
  const port = resolveListenPort();

  // 1. Stripe Webhook endpoint MUST receive raw body before express.json()
  app.post(
    '/api/stripe/webhook',
    express.raw({ type: 'application/json', limit: '512kb' }),
    (req: Request, res: Response) => {
      const { client } = getStripeClient();
      const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET ?? '').trim();
      if (!client || !webhookSecret) {
        res.status(503).json({ error: 'Stripe webhook verification is not configured.' });
        return;
      }

      const signature = req.headers['stripe-signature'];
      if (typeof signature !== 'string' || !signature) {
        res.status(400).json({ error: 'Missing Stripe-Signature header.' });
        return;
      }

      try {
        const event = client.webhooks.constructEvent(req.body as Buffer, signature, webhookSecret);
        res.status(200).json({ received: true, eventType: event.type, eventId: event.id });
      } catch {
        res.status(400).json({ error: 'Webhook signature verification failed.' });
      }
    },
  );

  // 2. JSON body parser for API routes
  app.use(express.json({ limit: '256kb' }));

  // Public health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'relay-agent-marketplace' });
  });

  // Stripe Gateway Configuration Status (requires verified business account)
  app.get('/api/stripe/config', requireBusinessAuth, (req: AuthenticatedRequest, res: Response) => {
    const { client, mode } = getStripeClient();
    const publishableKey = (process.env.VITE_STRIPE_PUBLISHABLE_KEY ?? '').trim();
    const webhookConfigured = Boolean((process.env.STRIPE_WEBHOOK_SECRET ?? '').trim());
    res.json({
      configured: Boolean(client),
      mode,
      publishableKeyPresent: publishableKey.startsWith('pk_'),
      webhookConfigured,
      currency: 'usd',
      platformFeePct: 12,
      providerPayoutPct: 88,
      organizationDomain: req.businessUser?.domain ?? '',
    });
  });

  // Create Manual-Capture Stripe PaymentIntent for AI Agent Escrow Authorization
  app.post(
    '/api/stripe/escrow-intent',
    requireBusinessAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.businessUser!;
      const validation = validateEscrowIntentPayload(req.body);
      if (!validation.valid) {
        res.status(400).json({ error: validation.error, code: 'INVALID_PAYLOAD' });
        return;
      }

      const { client, mode } = getStripeClient();
      if (!client) {
        res.status(503).json({
          configured: false,
          mode,
          error:
            'Stripe payment gateway is not yet configured. Add STRIPE_SECRET_KEY in Settings -> Secrets to authorize real escrow holds.',
          code: 'STRIPE_NOT_CONFIGURED',
        });
        return;
      }

      const { data, split } = validation;
      try {
        const paymentIntent = await client.paymentIntents.create(
          {
            amount: split.amountCents,
            currency: 'usd',
            capture_method: 'manual',
            automatic_payment_methods: {
              enabled: true,
              allow_redirects: 'never',
            },
            receipt_email: user.email,
            description: `Relay AI Agent Escrow: ${data.agentName} (${data.taskId})`,
            metadata: {
              taskId: data.taskId,
              agentId: data.agentId,
              agentName: data.agentName,
              provider: data.provider,
              vertical: data.vertical,
              organizationDomain: user.domain,
              createdByUid: user.uid,
              platformFeeCents: String(split.platformFeeCents),
              providerPayoutCents: String(split.providerPayoutCents),
            },
          },
          {
            idempotencyKey: `relay-escrow-${user.orgId}-${data.taskId}`,
          },
        );

        res.status(201).json({
          paymentIntentId: paymentIntent.id,
          status: paymentIntent.status,
          amountCents: paymentIntent.amount,
          platformFeeCents: split.platformFeeCents,
          providerPayoutCents: split.providerPayoutCents,
          currency: paymentIntent.currency,
          mode,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Stripe PaymentIntent creation failed.';
        res.status(502).json({ error: message, code: 'STRIPE_API_ERROR' });
      }
    },
  );

  // Capture Authorized Escrow PaymentIntent upon SLA Completion / HITL Approval
  app.post(
    '/api/stripe/escrow-capture',
    requireBusinessAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.businessUser!;
      const paymentIntentId = req.body?.paymentIntentId;
      if (!isValidStripePaymentIntentId(paymentIntentId)) {
        res.status(400).json({ error: 'Invalid Stripe PaymentIntent ID.', code: 'INVALID_PI_ID' });
        return;
      }

      const { client } = getStripeClient();
      if (!client) {
        res.status(503).json({
          configured: false,
          error: 'Stripe payment gateway is not configured on the server.',
          code: 'STRIPE_NOT_CONFIGURED',
        });
        return;
      }

      try {
        const existing = await client.paymentIntents.retrieve(paymentIntentId);
        if (existing.metadata?.organizationDomain !== user.domain) {
          res.status(403).json({
            error: 'PaymentIntent does not belong to your verified business organization.',
            code: 'ORG_MISMATCH',
          });
          return;
        }

        if (existing.status === 'succeeded') {
          res.json({
            paymentIntentId: existing.id,
            status: existing.status,
            amountCapturedCents: existing.amount_received,
          });
          return;
        }

        if (existing.status !== 'requires_capture') {
          res.status(409).json({
            error: `PaymentIntent is currently in "${existing.status}" state and requires client payment method confirmation before capture.`,
            status: existing.status,
            code: 'NOT_CAPTURABLE',
          });
          return;
        }

        const captured = await client.paymentIntents.capture(paymentIntentId);
        res.json({
          paymentIntentId: captured.id,
          status: captured.status,
          amountCapturedCents: captured.amount_received,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to capture escrow PaymentIntent.';
        res.status(502).json({ error: message, code: 'STRIPE_API_ERROR' });
      }
    },
  );

  // Cancel / Void Escrow Authorization on Dispatch Cancellation or HITL Rejection
  app.post(
    '/api/stripe/escrow-cancel',
    requireBusinessAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.businessUser!;
      const paymentIntentId = req.body?.paymentIntentId;
      if (!isValidStripePaymentIntentId(paymentIntentId)) {
        res.status(400).json({ error: 'Invalid Stripe PaymentIntent ID.', code: 'INVALID_PI_ID' });
        return;
      }

      const { client } = getStripeClient();
      if (!client) {
        res.status(503).json({
          configured: false,
          error: 'Stripe payment gateway is not configured on the server.',
          code: 'STRIPE_NOT_CONFIGURED',
        });
        return;
      }

      try {
        const existing = await client.paymentIntents.retrieve(paymentIntentId);
        if (existing.metadata?.organizationDomain !== user.domain) {
          res.status(403).json({
            error: 'PaymentIntent does not belong to your verified business organization.',
            code: 'ORG_MISMATCH',
          });
          return;
        }

        if (existing.status === 'canceled') {
          res.json({ paymentIntentId: existing.id, status: existing.status });
          return;
        }

        const canceled = await client.paymentIntents.cancel(paymentIntentId, {
          cancellation_reason: 'requested_by_customer',
        });
        res.json({ paymentIntentId: canceled.id, status: canceled.status });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to cancel escrow PaymentIntent.';
        res.status(502).json({ error: message, code: 'STRIPE_API_ERROR' });
      }
    },
  );

  // Create Stripe Checkout Session for Enterprise Escrow Funding or Direct Agent Payment
  app.post(
    '/api/stripe/checkout-session',
    requireBusinessAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.businessUser!;
      const amountUsd = Number(req.body?.amountUsd);
      const label =
        typeof req.body?.label === 'string' && req.body.label.trim().length >= 3
          ? req.body.label.trim().slice(0, 120)
          : `Relay Enterprise Escrow Reserve (${user.domain})`;
      const taskId =
        typeof req.body?.taskId === 'string' && SAFE_ID_REGEX.test(req.body.taskId.trim())
          ? req.body.taskId.trim()
          : 'escrow-topup';

      if (!Number.isFinite(amountUsd)) {
        res.status(400).json({ error: 'Valid USD amount is required.', code: 'INVALID_AMOUNT' });
        return;
      }

      let amountCents: number;
      try {
        amountCents = usdToCents(amountUsd);
      } catch {
        res.status(400).json({ error: 'Invalid USD amount.', code: 'INVALID_AMOUNT' });
        return;
      }

      if (amountCents < MIN_ESCROW_CENTS || amountCents > MAX_ESCROW_CENTS) {
        res.status(400).json({
          error: `Checkout amount must be between $${(MIN_ESCROW_CENTS / 100).toFixed(2)} and $${(MAX_ESCROW_CENTS / 100).toFixed(2)}.`,
          code: 'AMOUNT_OUT_OF_RANGE',
        });
        return;
      }

      const { client, mode } = getStripeClient();
      if (!client) {
        res.status(503).json({
          configured: false,
          mode,
          error:
            'Stripe Checkout requires STRIPE_SECRET_KEY in Settings -> Secrets. Configure your Stripe key to launch live/test Checkout sessions.',
          code: 'STRIPE_NOT_CONFIGURED',
        });
        return;
      }

      const origin = resolveSafeAppOrigin(process.env.APP_URL, req.headers.origin);
      try {
        const session = await client.checkout.sessions.create({
          mode: 'payment',
          customer_email: user.email,
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: 'usd',
                unit_amount: amountCents,
                product_data: {
                  name: label,
                  description: `Organization: ${user.domain} · Task Ref: ${taskId}`,
                },
              },
            },
          ],
          metadata: {
            organizationDomain: user.domain,
            createdByUid: user.uid,
            taskId,
          },
          success_url: `${origin}/?stripe_checkout=success&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${origin}/?stripe_checkout=canceled`,
        });

        res.status(201).json({
          sessionId: session.id,
          url: session.url,
          amountCents,
          mode,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to create Stripe Checkout session.';
        res.status(502).json({ error: message, code: 'STRIPE_API_ERROR' });
      }
    },
  );

  // Stripe Connect Express Onboarding for Supply-Side AI Agent Providers (88% Payout Rail)
  app.post(
    '/api/stripe/connect/onboarding',
    requireBusinessAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.businessUser!;
      const agentId = typeof req.body?.agentId === 'string' ? req.body.agentId.trim() : '';
      const agentName = typeof req.body?.agentName === 'string' ? req.body.agentName.trim() : '';
      const provider = typeof req.body?.provider === 'string' ? req.body.provider.trim() : '';

      if (!SAFE_ID_REGEX.test(agentId) || agentName.length < 2 || provider.length < 2) {
        res.status(400).json({ error: 'Valid agentId, agentName, and provider are required.' });
        return;
      }

      const { client, mode } = getStripeClient();
      if (!client) {
        res.status(503).json({
          configured: false,
          mode,
          error:
            'Stripe Connect provider payouts require STRIPE_SECRET_KEY in Settings -> Secrets.',
          code: 'STRIPE_NOT_CONFIGURED',
        });
        return;
      }

      const origin = resolveSafeAppOrigin(process.env.APP_URL, req.headers.origin);
      try {
        const account = await client.accounts.create({
          type: 'express',
          email: user.email,
          business_type: 'company',
          capabilities: {
            transfers: { requested: true },
          },
          metadata: {
            agentId,
            agentName: agentName.slice(0, 120),
            provider: provider.slice(0, 120),
            organizationDomain: user.domain,
          },
        });

        const link = await client.accountLinks.create({
          account: account.id,
          refresh_url: `${origin}/?stripe_connect=refresh&agent=${encodeURIComponent(agentId)}`,
          return_url: `${origin}/?stripe_connect=complete&agent=${encodeURIComponent(agentId)}`,
          type: 'account_onboarding',
        });

        res.status(201).json({
          accountId: account.id,
          onboardingUrl: link.url,
          payoutsEnabled: account.payouts_enabled,
          mode,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to initialize Stripe Connect onboarding.';
        res.status(502).json({ error: message, code: 'STRIPE_API_ERROR' });
      }
    },
  );

  // Pay-Per-Call Protocol Capabilities (MPP + x402 v2)
  app.get(
    '/api/pay-per-call/rails',
    requireBusinessAuth,
    (req: AuthenticatedRequest, res: Response) => {
      res.json({
        protocols: ['MPP', 'x402'],
        mpp: {
          spec: 'IETF HTTP Payment Auth (Stripe & Tempo MPP)',
          challengeHeader: 'WWW-Authenticate',
          credentialHeader: 'Authorization',
          receiptHeader: 'Payment-Receipt',
          rails: MPP_RAIL_METADATA,
        },
        x402: {
          spec: 'x402 v2 Exact Scheme (Coinbase / x402 Foundation)',
          challengeHeader: 'PAYMENT-REQUIRED',
          credentialHeader: 'PAYMENT-SIGNATURE',
          receiptHeader: 'PAYMENT-RESPONSE',
          networks: X402_NETWORK_METADATA,
        },
        minCallUsd: MIN_PAY_PER_CALL_USD,
        maxCallUsd: MAX_PAY_PER_CALL_USD,
        organizationDomain: req.businessUser?.domain ?? '',
      });
    },
  );

  // Real 2-Step HTTP 402 Pay-Per-Call Invocation Endpoint for AI Agents (MPP & x402)
  app.post(
    '/api/pay-per-call/invoke',
    requireBusinessAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const user = req.businessUser!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const protocol = body.protocol === 'MPP' || body.protocol === 'x402' ? body.protocol : null;
      const agentId = typeof body.agentId === 'string' ? body.agentId.trim() : '';
      const mcpServerSlug = typeof body.mcpServerSlug === 'string' ? body.mcpServerSlug.trim() : '';
      const toolName = typeof body.toolName === 'string' ? body.toolName.trim() : '';
      const amountUsd = typeof body.amountUsd === 'number' ? body.amountUsd : Number(body.amountUsd);
      const mppRail = typeof body.mppRail === 'string' ? body.mppRail : undefined;
      const x402Network = typeof body.x402Network === 'string' ? body.x402Network : undefined;
      const payToAddress = typeof body.payToAddress === 'string' ? body.payToAddress.trim() : undefined;

      if (
        !protocol ||
        !SAFE_ID_REGEX.test(agentId) ||
        !SAFE_ID_REGEX.test(mcpServerSlug) ||
        !SAFE_ID_REGEX.test(toolName) ||
        !Number.isFinite(amountUsd) ||
        amountUsd < MIN_PAY_PER_CALL_USD ||
        amountUsd > MAX_PAY_PER_CALL_USD
      ) {
        res.status(400).json({
          error: `Invalid pay-per-call payload. Provide valid protocol (MPP | x402), agentId, mcpServerSlug, toolName, and amountUsd ($${MIN_PAY_PER_CALL_USD}–$${MAX_PAY_PER_CALL_USD}).`,
          code: 'INVALID_PAY_PER_CALL_PAYLOAD',
        });
        return;
      }

      if (payToAddress && payToAddress.length > 128) {
        res.status(400).json({ error: 'Invalid payToAddress length.', code: 'INVALID_PAY_TO' });
        return;
      }

      res.setHeader('Cache-Control', 'no-store');

      // Step 2: Check for incoming payment credential header matching the requested protocol
      if (protocol === 'MPP') {
        const rawAuth = req.headers.authorization;
        const altMppAuth = req.headers['x-mpp-authorization'];
        const mppCredential =
          typeof rawAuth === 'string' && /^Payment\s+/i.test(rawAuth)
            ? rawAuth
            : typeof altMppAuth === 'string' && /^Payment\s+/i.test(altMppAuth)
              ? altMppAuth
              : null;

        if (!mppCredential) {
          const challenge = payPerCallStore.issueChallenge({
            protocol: 'MPP',
            orgId: user.orgId,
            uid: user.uid,
            agentId,
            mcpServerSlug,
            toolName,
            amountUsd,
            mppRail: mppRail as 'stripe-tempo-usdc' | 'stripe-spt-usd' | 'lightning-btc' | undefined,
            payToAddress,
          });
          res.setHeader(challenge.headerName, challenge.headerValue);
          res.status(402).json({
            status: 402,
            protocol: 'MPP',
            challengeId: challenge.challengeId,
            headerName: challenge.headerName,
            headerValue: challenge.headerValue,
            amountUsd: challenge.amountUsd,
            atomicUnits: challenge.atomicUnits,
            asset: challenge.asset,
            rail: challenge.rail,
            network: challenge.network,
            recipient: challenge.recipient,
            expiresAt: challenge.expiresAt,
          });
          return;
        }

        const settled = payPerCallStore.verifyAndSettleMpp(mppCredential, {
          orgId: user.orgId,
          uid: user.uid,
        });
        if (!settled.ok) {
          res.status(settled.status).json({ error: settled.error, code: settled.code });
          return;
        }

        res.setHeader(settled.headerName, settled.headerValue);
        res.status(200).json({
          ok: true,
          protocol: 'MPP',
          challengeId: settled.challengeId,
          headerName: settled.headerName,
          headerValue: settled.headerValue,
          transactionRef: settled.transactionRef,
          amountUsd: settled.amountUsd,
          atomicUnits: settled.atomicUnits,
          asset: settled.asset,
          rail: settled.rail,
          network: settled.network,
          settledAt: settled.settledAt,
          receiptPayload: settled.receiptPayload,
          toolOutput: {
            mcpServerSlug,
            toolName,
            agentId,
            organizationDomain: user.domain,
            status: 'executed',
            summary: `Executed ${mcpServerSlug}/${toolName} via MPP (${settled.rail}) for $${settled.amountUsd.toFixed(4)} (${settled.atomicUnits} ${settled.asset}).`,
          },
        });
        return;
      }

      // x402 Protocol v2
      const x402SigHeader = req.headers['payment-signature'];
      const x402Sig = typeof x402SigHeader === 'string' && x402SigHeader.trim() ? x402SigHeader.trim() : null;
      if (!x402Sig) {
        const challenge = payPerCallStore.issueChallenge({
          protocol: 'x402',
          orgId: user.orgId,
          uid: user.uid,
          agentId,
          mcpServerSlug,
          toolName,
          amountUsd,
          x402Network: x402Network as 'eip155:8453' | 'eip155:84532' | 'solana:mainnet' | undefined,
          payToAddress,
        });
        res.setHeader(challenge.headerName, challenge.headerValue);
        res.status(402).json({
          status: 402,
          protocol: 'x402',
          challengeId: challenge.challengeId,
          headerName: challenge.headerName,
          headerValue: challenge.headerValue,
          amountUsd: challenge.amountUsd,
          atomicUnits: challenge.atomicUnits,
          asset: challenge.asset,
          rail: challenge.rail,
          network: challenge.network,
          recipient: challenge.recipient,
          expiresAt: challenge.expiresAt,
        });
        return;
      }

      const settled = payPerCallStore.verifyAndSettleX402(x402Sig, {
        orgId: user.orgId,
        uid: user.uid,
      });
      if (!settled.ok) {
        res.status(settled.status).json({ error: settled.error, code: settled.code });
        return;
      }

      res.setHeader(settled.headerName, settled.headerValue);
      res.status(200).json({
        ok: true,
        protocol: 'x402',
        challengeId: settled.challengeId,
        headerName: settled.headerName,
        headerValue: settled.headerValue,
        transactionRef: settled.transactionRef,
        amountUsd: settled.amountUsd,
        atomicUnits: settled.atomicUnits,
        asset: settled.asset,
        rail: settled.rail,
        network: settled.network,
        settledAt: settled.settledAt,
        receiptPayload: settled.receiptPayload,
        toolOutput: {
          mcpServerSlug,
          toolName,
          agentId,
          organizationDomain: user.domain,
          status: 'executed',
          summary: `Executed ${mcpServerSlug}/${toolName} via x402 (${settled.network}) for $${settled.amountUsd.toFixed(4)} (${settled.atomicUnits} USDC).`,
        },
      });
    },
  );

  // =========================================================================
  // GitHub Developer Sandbox OAuth & Production Access Upgrade Endpoints
  // =========================================================================
  app.get('/api/auth/github/config', handleGetGitHubConfig(port));
  app.get('/api/auth/github/url', handleGetGitHubAuthUrl(port));
  app.get(['/auth/github/callback', '/auth/github/callback/'], handleGitHubOAuthCallback(port));

  app.get(
    '/api/auth/sandbox/upgrade-status',
    requireSandboxAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const request = getUpgradeRequestForUid(req.sandboxUser!.uid);
      res.json({ request });
    },
  );

  app.post(
    '/api/auth/sandbox/upgrade-request',
    requireSandboxAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const result = createSandboxUpgradeRequest(
        req.sandboxUser!,
        (req.body ?? {}) as Record<string, unknown>,
      );
      if (!result.ok) {
        res.status(result.status).json({
          error: result.error,
          fieldErrors: result.fieldErrors,
        });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json({
        request: result.record,
        verificationCodePreview: result.verificationCode,
      });
    },
  );

  app.post(
    '/api/auth/sandbox/upgrade-verify',
    requireSandboxAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      const result = verifySandboxUpgradeEmailCode(req.sandboxUser!, code);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ request: result.record });
    },
  );

  // =========================================================================
  // Standardized Agent-to-Agent (A2A 0.2.5) Server Discovery, Deployment & RPC
  // =========================================================================
  app.get('/a2a/:slug/.well-known/agent.json', (req: Request, res: Response) => {
    const slug = String(req.params.slug ?? '').trim();
    const deployment = getA2ADeploymentBySlug(slug);
    if (!deployment) {
      res.status(404).json({ error: `A2A agent server "${slug}" not found.` });
      return;
    }
    const baseOrigin = resolvePublicBaseOrigin(req, port);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.json(buildStandardA2AAgentCard(deployment, baseOrigin));
  });

  app.post(
    '/a2a/:slug',
    requireWorkspaceAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const slug = String(req.params.slug ?? '').trim();
      const baseOrigin = resolvePublicBaseOrigin(req, port);
      const caller = req.workspaceUser!;
      const result = await executeA2AJsonRpc(slug, req.body, baseOrigin, {
        orgId: caller.orgId,
        accessTier: caller.accessTier,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.status(result.status).json(result.payload);
    },
  );

  app.get(
    '/api/a2a/deployments',
    requireWorkspaceAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const caller = req.workspaceUser!;
      const baseOrigin = resolvePublicBaseOrigin(req, port);
      const deployments = listA2ADeployments(caller.orgId);
      const geminiConfigured = Boolean(
        (process.env.GEMINI_API_KEY ?? '').trim() &&
          (process.env.GEMINI_API_KEY ?? '').trim() !== 'MY_GEMINI_API_KEY',
      );
      res.json({
        deployments,
        baseOrigin,
        geminiConfigured,
      });
    },
  );

  app.post(
    '/api/a2a/deployments',
    requireWorkspaceAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const caller = req.workspaceUser!;
      const result = deployGoogleAiStudioA2AServer(
        (req.body ?? {}) as Record<string, unknown>,
        {
          email: caller.email,
          orgId: caller.orgId,
          accessTier: caller.accessTier,
        },
      );
      if (!result.ok) {
        res.status(result.status).json({
          error: result.error,
          fieldErrors: result.fieldErrors,
        });
        return;
      }
      const baseOrigin = resolvePublicBaseOrigin(req, port);
      res.status(201).json({
        deployment: result.deployment,
        agentCard: buildStandardA2AAgentCard(result.deployment, baseOrigin),
        baseOrigin,
      });
    },
  );

  app.delete(
    '/api/a2a/deployments/:slug',
    requireWorkspaceAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const slug = String(req.params.slug ?? '').trim();
      const caller = req.workspaceUser!;
      const result = deleteA2ADeployment(slug, caller.orgId);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ ok: true, slug });
    },
  );

  // Return JSON 404 for unknown API paths before SPA fallback
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // 3. Vite Dev Middleware (only during `npm run dev` or when `dist/` is not yet built)
  const distDir = fs.existsSync(path.join(ROOT_DIR, 'dist', 'index.html'))
    ? path.join(ROOT_DIR, 'dist')
    : path.resolve(process.cwd(), 'dist');
  const hasBuiltDist = fs.existsSync(path.join(distDir, 'index.html'));
  const isDevMode =
    process.env.npm_lifecycle_event === 'dev' ||
    (!hasBuiltDist && process.env.NODE_ENV !== 'production');

  if (isDevMode) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir, { index: 'index.html' }));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(
      `Relay Enterprise Server running on http://0.0.0.0:${port} (${isDevMode ? 'development' : 'production'})`,
    );
  });

  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => {
      process.exit(0);
    }, 3000).unref();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start Relay server:', err);
  process.exit(1);
});
