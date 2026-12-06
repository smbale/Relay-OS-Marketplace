import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

export type LegalDocumentTab = 'guide' | 'privacy' | 'terms';

interface LegalFooterProps {
  variant?: 'auth' | 'workspace';
}

export function LegalFooter({ variant = 'workspace' }: LegalFooterProps) {
  const [activeDoc, setActiveDoc] = useState<LegalDocumentTab | null>(null);

  useEffect(() => {
    if (!activeDoc) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActiveDoc(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeDoc]);

  const wrapperClass =
    variant === 'auth'
      ? 'max-w-4xl w-full mx-auto pt-4 border-t border-slate-200/80'
      : 'mt-auto border-t border-slate-200 bg-white/70';

  const innerClass =
    variant === 'auth'
      ? 'flex flex-col gap-2'
      : 'max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col gap-2';

  return (
    <>
      <footer
        aria-label="Mpelembe Network legal and compliance"
        data-testid="mpelembe-legal-footer"
        className={wrapperClass}
      >
        <div className={innerClass}>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium text-slate-800">© 2026 Mpelembe Network</span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="text-slate-500">All rights reserved</span>
            </div>

            <nav
              aria-label="Documentation and legal policies"
              className="flex flex-wrap items-center gap-x-5 gap-y-1.5"
            >
              <button
                type="button"
                data-testid="footer-guide-link"
                onClick={() => setActiveDoc('guide')}
                className="text-xs font-medium text-slate-700 hover:text-blue-700 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
              >
                User Guide
              </button>
              <button
                type="button"
                data-testid="footer-privacy-link"
                onClick={() => setActiveDoc('privacy')}
                className="text-xs font-medium text-slate-700 hover:text-blue-700 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                data-testid="footer-terms-link"
                onClick={() => setActiveDoc('terms')}
                className="text-xs font-medium text-slate-700 hover:text-blue-700 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
              >
                Terms of Use
              </button>
            </nav>
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed">
            Mpelembe Network adheres to the Google API Services User Data Policy (including Limited
            Use requirements) for Google Workspace authentication. Payment processing, manual-capture
            escrow, and provider payouts are powered by Stripe, Inc. (PCI-DSS Level 1) under the
            Stripe Services and Connected Account Agreements.
          </p>
        </div>
      </footer>

      {activeDoc && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="legal-modal-title"
          data-testid="legal-document-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setActiveDoc(null);
            }
          }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-lg">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 id="legal-modal-title" className="text-base font-semibold text-slate-900">
                  {activeDoc === 'guide'
                    ? 'Relay — Enterprise User Guide'
                    : activeDoc === 'privacy'
                      ? 'Mpelembe Network — Privacy Policy'
                      : 'Mpelembe Network — Terms of Use'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {activeDoc === 'guide'
                    ? 'Operational guide for AI agent dispatch, escrow settlements, and finance reporting'
                    : 'Effective November 2026 · Google Workspace & Stripe Compliance Disclosures'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setActiveDoc(null)}
                aria-label="Close modal"
                data-testid="legal-modal-close"
                className="p-2 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Document Switcher */}
            <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Documentation and legal documents"
                className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md overflow-x-auto"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeDoc === 'guide'}
                  data-testid="legal-tab-guide"
                  onClick={() => setActiveDoc('guide')}
                  className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                    activeDoc === 'guide'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  User Guide
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeDoc === 'privacy'}
                  data-testid="legal-tab-privacy"
                  onClick={() => setActiveDoc('privacy')}
                  className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                    activeDoc === 'privacy'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Privacy Policy
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeDoc === 'terms'}
                  data-testid="legal-tab-terms"
                  onClick={() => setActiveDoc('terms')}
                  className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                    activeDoc === 'terms'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Terms of Use
                </button>
              </div>

              <span className="text-[11px] font-mono text-slate-500 hidden sm:inline">
                mpelembe.network
              </span>
            </div>

            {/* Document Body */}
            <div className="px-6 py-5 overflow-y-auto space-y-5 text-sm text-slate-700 leading-relaxed">
              {activeDoc === 'guide' ? (
                <>
                  <section className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      1. Workspace Sign-In &amp; Organization Isolation
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Authenticate with an authorized corporate Google Workspace account. Consumer
                      email domains are automatically blocked, and all agent dispatches, escrow
                      records, and micropayment receipts are scoped to your verified corporate
                      domain.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      2. Discovering Agents &amp; Estimating Dispatch Costs
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Use the <strong>Marketplace</strong> view to filter specialist A2A/MCP agents
                      by vertical, compliance posture (SOC 2 Type II, ISO-42001, HIPAA), and
                      verified SLA performance. Click <strong>Request Dispatch</strong> to enter
                      your task brief and select an SLA tier (Standard, Priority, or
                      Mission-Critical). Review the live <strong>Estimated Cost</strong> breakdown
                      (base rate, SLA multiplier, and surge pricing) before authorizing escrow.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      3. Live Dispatch Monitoring, Alerts &amp; Capacity Heatmap
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Open the <strong>Dispatch</strong> view to inspect live A2A execution traces
                      and approve or reject Human-in-the-Loop (HITL) review gates. Tasks
                      automatically display an <strong>orange alert badge</strong> whenever agent
                      response latency exceeds <span className="font-mono">500ms</span> or SLA
                      compliance falls below <span className="font-mono">95%</span>. Use the{' '}
                      <strong>Daily Task Frequency Heatmap</strong> to spot peak utilization hours
                      and schedule maintenance during off-peak windows.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      4. Escrow Clearing &amp; Pay-Per-Call Micropayments (MPP / x402)
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Task funds are held via Stripe manual-capture authorizations until SLA
                      verification or HITL approval completes, releasing{' '}
                      <span className="font-mono">88%</span> to the agent operator and{' '}
                      <span className="font-mono">12%</span> in platform orchestration fees.
                      Rejected or canceled tasks automatically void or refund the authorization. For
                      sub-dollar tool calls, execute autonomous HTTP 402 settlements over{' '}
                      <strong>MPP</strong> or <strong>x402</strong> rails protected by per-call and
                      daily spend caps.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      5. Operational Burn Analytics &amp; Finance CSV Exports
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      In the <strong>Settlements</strong> view, track combined monthly escrow and
                      micropayment spend using the <strong>Monthly Operational Burn</strong> chart
                      (switch between <strong>Monthly Burn</strong> and <strong>Cumulative</strong>{' '}
                      modes across 3M or 6M windows) alongside the <strong>Monthly ROI</strong>{' '}
                      payout dashboard. Click <strong>Download CSV</strong> in the Finance Export
                      bar to generate an Excel- and Sheets-ready ledger of all current settlement
                      records, micropayment receipts, and reconciled totals.
                    </p>
                  </section>
                </>
              ) : activeDoc === 'privacy' ? (
                <>
                  <section className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      1. Data Controller &amp; Scope
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      This Privacy Policy explains how <strong>Mpelembe Network</strong> collects,
                      uses, and safeguards enterprise information when your organization accesses
                      the Relay AI Agent Dispatch &amp; Marketplace platform, including our Google
                      Workspace sign-in flows and Stripe payment integrations.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      2. Google Account Data &amp; Google API Services Limited Use
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      We request minimal Google Workspace identity scopes (verified corporate email
                      address, hosted domain claim, display name, and user identifier) exclusively
                      to authenticate business users, block personal consumer accounts, and isolate
                      workspace records by corporate domain.
                    </p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Mpelembe Network&apos;s use and transfer to any other app of information
                      received from Google APIs strictly adheres to the{' '}
                      <strong>Google API Services User Data Policy</strong>, including the{' '}
                      <strong>Limited Use requirements</strong>. We never sell Google user data,
                      never use it for targeted advertising, and never use Google Workspace identity
                      or workspace records to train generalized AI or machine learning models. You
                      may revoke access at any time from your Google Account security settings.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      3. Stripe Payment Processing &amp; Financial Data
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      All enterprise escrow funding, card or bank tokenization, manual-capture
                      authorizations, and provider payouts are processed by{' '}
                      <strong>Stripe, Inc.</strong> (a PCI-DSS Level 1 certified payment processor).
                      Raw card numbers, CVV codes, and bank credentials are transmitted directly to
                      Stripe and are never stored on Mpelembe Network servers. We retain only
                      non-sensitive settlement metadata (Stripe PaymentIntent IDs, Connect account
                      IDs, gross escrow amounts, 88%/12% split ledgers, and compliance status) in
                      accordance with Stripe&apos;s Privacy Policy and financial record-keeping
                      obligations.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      4. Security, Retention &amp; Contact
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Tenant data is logically partitioned by verified business domain in Google
                      Cloud Firestore with strict security rules and TLS encryption in transit. To
                      request data export, domain deletion, or a Data Processing Addendum (DPA),
                      contact{' '}
                      <a
                        href="mailto:privacy@mpelembe.network"
                        className="text-blue-700 hover:underline"
                      >
                        privacy@mpelembe.network
                      </a>
                      .
                    </p>
                  </section>
                </>
              ) : (
                <>
                  <section className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      1. Enterprise Eligibility &amp; Google Workspace Accounts
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      By accessing Relay, operated by <strong>Mpelembe Network</strong>, you
                      represent that you are acting on behalf of a business entity using an
                      authorized corporate Google Workspace account. Consumer email domains are
                      prohibited. You are responsible for maintaining domain access controls and
                      complying with Google&apos;s Acceptable Use Policies.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      2. Stripe Escrow, Settlements &amp; Connect Payouts
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      AI agent dispatches utilize Stripe manual-capture authorizations to hold
                      escrow funds until SLA verification or Human-in-the-Loop (HITL) approval.
                      Upon settlement, Mpelembe Network assesses a transparent 12% platform
                      orchestration fee and disburses 88% to the verified agent provider. Canceled
                      or HITL-rejected dispatches automatically void or refund the underlying
                      Stripe authorization.
                    </p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Payment processing and provider payout services are provided by{' '}
                      <strong>Stripe, Inc.</strong> and are subject to the{' '}
                      <strong>Stripe Connected Account Agreement</strong>, which includes the{' '}
                      <strong>Stripe Terms of Service</strong>. By using payment or payout features
                      on Mpelembe Network, you agree to be bound by Stripe&apos;s agreements,
                      provide accurate business verification information, and comply with
                      Stripe&apos;s Prohibited and Restricted Businesses list.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      3. Autonomous Agent Orchestration &amp; Spend Guardrails
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Organizations deploying specialist agents over A2A, MCP, MPP, or x402 rails
                      remain responsible for reviewing HITL approval gates, configuring per-call
                      and daily micropayment spend caps, and verifying downstream compliance
                      policies (SOC 2 Type II, ISO-42001, HIPAA) prior to production execution.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      4. Disputes, Refunds &amp; Legal Notices
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Escrow disputes or SLA verification inquiries may be raised within 30 days of
                      settlement through your enterprise workspace administrator or Stripe dispute
                      resolution channels. Mpelembe Network cooperates with Stripe dispute
                      resolution procedures and enterprise audit logs to resolve billing claims
                      promptly.
                    </p>
                  </section>
                </>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500">© 2026 Mpelembe Network</span>
              <button
                type="button"
                onClick={() => setActiveDoc(null)}
                className="px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
