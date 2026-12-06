/**
 * Pure integer-cent escrow arithmetic and Stripe payment gateway validation helpers.
 */

export const PLATFORM_FEE_BPS = 1200; // 12.00%
export const MIN_ESCROW_CENTS = 1000; // $10.00
export const MAX_ESCROW_CENTS = 5_000_000; // $50,000.00
export const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{3,80}$/;

export interface EscrowCentsSplit {
  amountCents: number;
  platformFeeCents: number;
  providerPayoutCents: number;
}

export function usdToCents(amountUsd: number): number {
  if (!Number.isFinite(amountUsd) || amountUsd < 0) {
    throw new RangeError('Amount must be a finite non-negative number.');
  }
  return Math.round(amountUsd * 100);
}

export function centsToUsd(cents: number): number {
  if (!Number.isInteger(cents) || cents < 0) {
    throw new RangeError('Cents must be a non-negative integer.');
  }
  return Number((cents / 100).toFixed(2));
}

export function calculateEscrowCentsSplit(amountCents: number): EscrowCentsSplit {
  if (!Number.isInteger(amountCents) || amountCents < MIN_ESCROW_CENTS || amountCents > MAX_ESCROW_CENTS) {
    throw new RangeError(
      `Escrow amount must be between $${(MIN_ESCROW_CENTS / 100).toFixed(2)} and $${(MAX_ESCROW_CENTS / 100).toFixed(2)}.`,
    );
  }
  const platformFeeCents = Math.round((amountCents * PLATFORM_FEE_BPS) / 10_000);
  const providerPayoutCents = amountCents - platformFeeCents;
  return {
    amountCents,
    platformFeeCents,
    providerPayoutCents,
  };
}

export type StripeEscrowStatus =
  | 'requires_payment_method'
  | 'requires_confirmation'
  | 'requires_action'
  | 'processing'
  | 'requires_capture'
  | 'succeeded'
  | 'canceled';

export function mapStripeStatusToSettlementStatus(
  stripeStatus: string,
): 'locked' | 'settled' | 'refunded' {
  if (stripeStatus === 'succeeded') return 'settled';
  if (stripeStatus === 'canceled') return 'refunded';
  return 'locked';
}

export interface EscrowIntentPayload {
  taskId: string;
  agentId: string;
  agentName: string;
  provider: string;
  vertical: string;
  amountUsd: number;
}

export function validateEscrowIntentPayload(
  raw: unknown,
): { valid: true; data: EscrowIntentPayload; split: EscrowCentsSplit } | { valid: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Request payload must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const taskId = typeof obj.taskId === 'string' ? obj.taskId.trim() : '';
  const agentId = typeof obj.agentId === 'string' ? obj.agentId.trim() : '';
  const agentName = typeof obj.agentName === 'string' ? obj.agentName.trim() : '';
  const provider = typeof obj.provider === 'string' ? obj.provider.trim() : '';
  const vertical = typeof obj.vertical === 'string' ? obj.vertical.trim() : '';
  const amountUsd = typeof obj.amountUsd === 'number' ? obj.amountUsd : Number(obj.amountUsd);

  if (!SAFE_ID_REGEX.test(taskId)) {
    return { valid: false, error: 'Invalid taskId format.' };
  }
  if (!SAFE_ID_REGEX.test(agentId)) {
    return { valid: false, error: 'Invalid agentId format.' };
  }
  if (agentName.length < 2 || agentName.length > 120) {
    return { valid: false, error: 'Agent name must be between 2 and 120 characters.' };
  }
  if (provider.length < 2 || provider.length > 120) {
    return { valid: false, error: 'Provider name must be between 2 and 120 characters.' };
  }
  if (vertical.length < 2 || vertical.length > 80) {
    return { valid: false, error: 'Vertical must be between 2 and 80 characters.' };
  }
  if (!Number.isFinite(amountUsd)) {
    return { valid: false, error: 'Amount must be a valid USD number.' };
  }

  let split: EscrowCentsSplit;
  try {
    const cents = usdToCents(amountUsd);
    split = calculateEscrowCentsSplit(cents);
  } catch (err) {
    return { valid: false, error: err instanceof Error ? err.message : 'Invalid escrow amount.' };
  }

  return {
    valid: true,
    data: { taskId, agentId, agentName, provider, vertical, amountUsd: centsToUsd(split.amountCents) },
    split,
  };
}

export function isValidStripePaymentIntentId(id: unknown): id is string {
  return typeof id === 'string' && /^pi_[a-zA-Z0-9_]{8,80}$/.test(id);
}

export function resolveSafeAppOrigin(appUrlEnv: string | undefined, requestOriginHeader: string | undefined): string {
  const candidates = [appUrlEnv, requestOriginHeader];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && parsed.hostname === 'localhost')) {
        return parsed.origin;
      }
    } catch {
      // Ignore malformed candidate
    }
  }
  return 'http://localhost:3000';
}
