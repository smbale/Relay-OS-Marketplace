import { useState, type FormEvent } from 'react';
import { ArrowUpRight, CreditCard, ShieldCheck } from 'lucide-react';
import type { StripeGatewayConfig } from '../lib/stripeClient';

interface StripeGatewayPanelProps {
  config: StripeGatewayConfig | null;
  loadingConfig: boolean;
  organizationDomain: string;
  onCreateCheckoutSession: (amountUsd: number, label: string) => Promise<{ ok: boolean; url?: string | null; error?: string }>;
}

export function StripeGatewayPanel({
  config,
  loadingConfig,
  organizationDomain,
  onCreateCheckoutSession,
}: StripeGatewayPanelProps) {
  const [amountInput, setAmountInput] = useState('500');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string; url?: string | null } | null>(null);

  const handleCheckoutSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const amountUsd = Number(amountInput);
    if (!Number.isFinite(amountUsd) || amountUsd < 10 || amountUsd > 50000) {
      setFeedback({
        type: 'error',
        message: 'Enter an escrow funding amount between $10.00 and $50,000.00 USD.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const result = await onCreateCheckoutSession(
        amountUsd,
        `Relay AI Agent Escrow Reserve (${organizationDomain})`,
      );
      if (!result.ok) {
        setFeedback({
          type: 'error',
          message: result.error || 'Unable to create Stripe Checkout session.',
        });
      } else {
        setFeedback({
          type: 'success',
          message: 'Stripe Checkout session created for enterprise escrow funding.',
          url: result.url,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const modeLabel = loadingConfig
    ? 'Checking gateway...'
    : config?.configured
      ? config.mode === 'live'
        ? 'Live Mode'
        : 'Test Mode'
      : 'Awaiting STRIPE_SECRET_KEY';

  const modeTone = config?.configured
    ? config.mode === 'live'
      ? 'text-emerald-700'
      : 'text-blue-700'
    : 'text-amber-700';

  return (
    <section
      aria-label="Stripe payment gateway controls"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
      data-testid="stripe-gateway-panel"
    >
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <CreditCard className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Stripe Payment Gateway for AI Agents
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Manual-capture PaymentIntents lock escrow on dispatch and disburse 88% to agent providers on SLA verification
            </p>
          </div>
        </div>

        <div className="text-right text-xs">
          <p className={`font-semibold ${modeTone}`}>{modeLabel}</p>
          <p className="font-mono text-slate-500 mt-0.5">Org: {organizationDomain}</p>
        </div>
      </div>

      <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Rail Configuration Specs */}
        <dl className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md">
            <dt className="text-slate-500">Escrow Capture Rail</dt>
            <dd className="mt-1 font-mono font-semibold text-slate-900">Manual Capture</dd>
            <dd className="mt-0.5 text-slate-500">Authorize on A2A dispatch</dd>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md">
            <dt className="text-slate-500">Clearing Split</dt>
            <dd className="mt-1 font-mono font-semibold text-slate-900">88% / 12%</dd>
            <dd className="mt-0.5 text-slate-500">Connect payout &amp; platform fee</dd>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md">
            <dt className="text-slate-500">Webhook Verification</dt>
            <dd className="mt-1 font-mono font-semibold text-slate-900">
              {config?.webhookConfigured ? 'HMAC Verified' : 'Optional Secret'}
            </dd>
            <dd className="mt-0.5 text-slate-500">/api/stripe/webhook</dd>
          </div>
        </dl>

        {/* Enterprise Escrow Top-Up via Stripe Checkout */}
        <form
          onSubmit={handleCheckoutSubmit}
          className="lg:col-span-5 space-y-3 lg:border-l lg:border-slate-200 lg:pl-6"
        >
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="stripe-checkout-amount"
              className="text-xs font-semibold text-slate-900"
            >
              Fund Organization Escrow Reserve (USD)
            </label>
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              Stripe Checkout
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-500">
                $
              </span>
              <input
                id="stripe-checkout-amount"
                type="number"
                min={10}
                max={50000}
                step={25}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full pl-7 pr-3 py-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              {submitting ? 'Creating...' : 'Stripe Checkout'}
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {!config?.configured && !loadingConfig && (
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Configure <span className="font-mono text-slate-700">STRIPE_SECRET_KEY</span> in
              Settings &rarr; Secrets to enable live/test Stripe API holds, captures, and Checkout.
            </p>
          )}

          {feedback && (
            <div
              role={feedback.type === 'error' ? 'alert' : 'status'}
              className={`p-2.5 rounded-md border text-xs ${
                feedback.type === 'error'
                  ? 'bg-amber-50/70 border-amber-200 text-amber-900'
                  : 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
              }`}
            >
              <p>{feedback.message}</p>
              {feedback.url && (
                <a
                  href={feedback.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1.5 inline-flex items-center gap-1 font-medium text-blue-700 hover:text-blue-800 underline"
                >
                  Open Stripe Hosted Checkout
                  <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                </a>
              )}
            </div>
          )}
        </form>
      </div>
    </section>
  );
}
