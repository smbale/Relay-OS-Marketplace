/**
 * Typed client for Relay's authenticated server-side Stripe Payment Gateway API.
 */

export interface StripeGatewayConfig {
  configured: boolean;
  mode: 'live' | 'test' | 'unconfigured';
  publishableKeyPresent: boolean;
  webhookConfigured: boolean;
  currency: string;
  platformFeePct: number;
  providerPayoutPct: number;
  organizationDomain: string;
}

export interface StripeEscrowIntentResponse {
  paymentIntentId: string;
  status: 'requires_payment_method' | 'requires_capture' | 'succeeded' | 'canceled';
  amountCents: number;
  platformFeeCents: number;
  providerPayoutCents: number;
  currency: string;
  mode: 'live' | 'test';
}

export interface StripeCheckoutResponse {
  sessionId: string;
  url: string | null;
  amountCents: number;
  mode: 'live' | 'test';
}

export interface StripeConnectOnboardingResponse {
  accountId: string;
  onboardingUrl: string;
  payoutsEnabled: boolean;
  mode: 'live' | 'test';
}

export interface StripeApiError {
  error: string;
  code?: string;
  configured?: boolean;
}

async function requestStripeApi<T>(
  idToken: string,
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown } = {},
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: StripeApiError }> {
  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = (await res.json().catch(() => ({}))) as T & StripeApiError;
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: {
        error: payload.error || `Stripe gateway request failed (${res.status}).`,
        code: payload.code,
        configured: payload.configured,
      },
    };
  }
  return { ok: true, data: payload };
}

export function fetchStripeGatewayConfig(idToken: string) {
  return requestStripeApi<StripeGatewayConfig>(idToken, '/api/stripe/config');
}

export function createStripeEscrowIntent(
  idToken: string,
  payload: {
    taskId: string;
    agentId: string;
    agentName: string;
    provider: string;
    vertical: string;
    amountUsd: number;
  },
) {
  return requestStripeApi<StripeEscrowIntentResponse>(idToken, '/api/stripe/escrow-intent', {
    method: 'POST',
    body: payload,
  });
}

export function captureStripeEscrowIntent(idToken: string, paymentIntentId: string) {
  return requestStripeApi<{ paymentIntentId: string; status: string; amountCapturedCents: number }>(
    idToken,
    '/api/stripe/escrow-capture',
    {
      method: 'POST',
      body: { paymentIntentId },
    },
  );
}

export function cancelStripeEscrowIntent(idToken: string, paymentIntentId: string) {
  return requestStripeApi<{ paymentIntentId: string; status: string }>(
    idToken,
    '/api/stripe/escrow-cancel',
    {
      method: 'POST',
      body: { paymentIntentId },
    },
  );
}

export function createStripeCheckoutSession(
  idToken: string,
  payload: { amountUsd: number; label?: string; taskId?: string },
) {
  return requestStripeApi<StripeCheckoutResponse>(idToken, '/api/stripe/checkout-session', {
    method: 'POST',
    body: payload,
  });
}

export function createStripeConnectOnboarding(
  idToken: string,
  payload: { agentId: string; agentName: string; provider: string },
) {
  return requestStripeApi<StripeConnectOnboardingResponse>(
    idToken,
    '/api/stripe/connect/onboarding',
    {
      method: 'POST',
      body: payload,
    },
  );
}
