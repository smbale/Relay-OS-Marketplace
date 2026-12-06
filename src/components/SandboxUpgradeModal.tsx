import { useState, type FormEvent } from 'react';
import { ArrowUpRight, CheckCircle2, MailCheck, ShieldAlert, X } from 'lucide-react';
import {
  validateProductionUpgradeRequest,
  type ProductionUpgradeRecord,
  type ProductionUpgradeRequestInput,
} from '../engine/githubSandboxPolicy';
import type { BusinessAccountSession } from '../lib/orgStore';

interface SandboxUpgradeModalProps {
  open: boolean;
  session: BusinessAccountSession;
  existingRequest: ProductionUpgradeRecord | null;
  onClose: () => void;
  onSubmitRequest: (input: ProductionUpgradeRequestInput) => Promise<{
    ok: boolean;
    error?: string;
    fieldErrors?: Record<string, string>;
    request?: ProductionUpgradeRecord;
    verificationCodePreview?: string;
  }>;
  onVerifyCode: (code: string) => Promise<{
    ok: boolean;
    error?: string;
    request?: ProductionUpgradeRecord;
  }>;
  onSwitchToGoogleWorkspace: (domainHint?: string) => Promise<void>;
}

export function SandboxUpgradeModal({
  open,
  session,
  existingRequest,
  onClose,
  onSubmitRequest,
  onVerifyCode,
  onSwitchToGoogleWorkspace,
}: SandboxUpgradeModalProps) {
  const [businessEmail, setBusinessEmail] = useState(existingRequest?.businessEmail ?? '');
  const [companyName, setCompanyName] = useState(existingRequest?.companyName ?? '');
  const [roleTitle, setRoleTitle] = useState(existingRequest?.roleTitle ?? '');
  const [useCase, setUseCase] = useState(existingRequest?.useCase ?? '');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [verificationCode, setVerificationCode] = useState('');
  const [verificationCodePreview, setVerificationCodePreview] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [localRequest, setLocalRequest] = useState<ProductionUpgradeRecord | null>(existingRequest);

  if (!open) return null;

  const activeRequest = existingRequest ?? localRequest;

  const handleRequestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setServerError(null);
    setVerifyError(null);

    const clientCheck = validateProductionUpgradeRequest({
      businessEmail,
      companyName,
      roleTitle,
      useCase,
    });

    if (!clientCheck.valid) {
      setFieldErrors(clientCheck.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const result = await onSubmitRequest({
        businessEmail,
        companyName,
        roleTitle,
        useCase,
      });
      if (!result.ok) {
        if (result.fieldErrors) setFieldErrors(result.fieldErrors);
        setServerError(result.error ?? 'Unable to submit production upgrade request.');
      } else {
        if (result.request) setLocalRequest(result.request);
        if (result.verificationCodePreview) {
          setVerificationCodePreview(result.verificationCodePreview);
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setVerifyError(null);
    if (!/^\d{6}$/.test(verificationCode.trim())) {
      setVerifyError('Enter the 6-digit verification code issued for your business email.');
      return;
    }
    setVerifying(true);
    try {
      const result = await onVerifyCode(verificationCode.trim());
      if (!result.ok) {
        setVerifyError(result.error ?? 'Verification code failed.');
      } else if (result.request) {
        setLocalRequest(result.request);
      }
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sandbox-upgrade-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
    >
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-xl max-h-[90vh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-wider text-blue-700 font-medium">
              Sandbox to Production Upgrade
            </p>
            <h2
              id="sandbox-upgrade-modal-title"
              className="font-display text-lg font-semibold text-slate-900 mt-0.5"
            >
              Request Production Access
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close production upgrade modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Current Sandbox Identity Summary */}
          <div className="px-4 py-3 bg-slate-50 border border-slate-200 rounded-md flex items-center justify-between gap-4 text-xs">
            <div className="min-w-0">
              <p className="text-slate-500">Current Developer Sandbox Account</p>
              <p className="font-mono font-medium text-slate-900 truncate mt-0.5">
                @{session.githubLogin ?? session.displayName} · {session.email}
              </p>
            </div>
            <span className="font-mono text-[11px] font-medium text-amber-700 whitespace-nowrap shrink-0">
              Sandbox Tier
            </span>
          </div>

          {/* Step 2 / Verified State */}
          {activeRequest?.status === 'business_email_verified' ? (
            <div
              data-testid="upgrade-verified-panel"
              className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-md space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <CheckCircle2
                  className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="text-xs text-slate-700 space-y-1">
                  <p className="font-semibold text-emerald-900 text-sm">
                    Business Email Verified — Ready for Production Workspace
                  </p>
                  <p>
                    Corporate address{' '}
                    <span className="font-mono font-medium text-slate-900">
                      {activeRequest.businessEmail}
                    </span>{' '}
                    ({activeRequest.companyName}) passed domain verification.
                  </p>
                  <p className="text-slate-600">
                    Sign in via Google Workspace on{' '}
                    <span className="font-mono text-slate-800">{activeRequest.domain}</span> to
                    activate live Stripe escrow, Firestore persistence, and production agent
                    dispatch.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap"
                >
                  Stay in Sandbox
                </button>
                <button
                  type="button"
                  onClick={() => void onSwitchToGoogleWorkspace(activeRequest.domain)}
                  data-testid="upgrade-switch-google-btn"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
                >
                  <span>Sign in with Google Workspace ({activeRequest.domain})</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : activeRequest?.status === 'pending_email_verification' ? (
            <div
              data-testid="upgrade-verification-step"
              className="space-y-4 border border-slate-200 rounded-md p-4"
            >
              <div className="flex items-start gap-2.5 text-xs">
                <MailCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold text-slate-900">
                    Verify Business Email Ownership ({activeRequest.businessEmail})
                  </p>
                  <p className="text-slate-600">
                    Enter the 6-digit verification challenge issued for{' '}
                    <span className="font-mono text-slate-800">{activeRequest.domain}</span>, or
                    verify immediately using Google Workspace SSO.
                  </p>
                  {verificationCodePreview && (
                    <p
                      data-testid="upgrade-code-preview"
                      className="mt-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded font-mono text-xs text-slate-800"
                    >
                      Sandbox Challenge Code:{' '}
                      <strong className="text-blue-700">{verificationCodePreview}</strong>
                    </p>
                  )}
                </div>
              </div>

              {verifyError && (
                <div
                  role="alert"
                  className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-xs text-red-800"
                >
                  <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  <span>{verifyError}</span>
                </div>
              )}

              <form onSubmit={handleVerifySubmit} className="space-y-3">
                <div>
                  <label
                    htmlFor="upgrade-verify-code"
                    className="block text-xs font-medium text-slate-700"
                  >
                    6-Digit Business Email Verification Code
                  </label>
                  <input
                    id="upgrade-verify-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={verificationCode}
                    onChange={(e) => setVerificationCode(e.target.value)}
                    placeholder="123456"
                    className="mt-1.5 w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void onSwitchToGoogleWorkspace(activeRequest.domain)}
                    className="text-xs font-medium text-blue-700 hover:text-blue-800 underline underline-offset-2"
                  >
                    Or verify directly via Google Workspace SSO
                  </button>
                  <button
                    type="submit"
                    disabled={verifying}
                    data-testid="verify-upgrade-code-btn"
                    className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md whitespace-nowrap"
                  >
                    {verifying ? 'Verifying Code...' : 'Verify Business Email'}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <form onSubmit={handleRequestSubmit} className="space-y-4">
              {serverError && (
                <div
                  role="alert"
                  data-testid="upgrade-request-error"
                  className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-xs text-red-800"
                >
                  <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  <span>{serverError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="upgrade-business-email"
                  className="block text-xs font-medium text-slate-700"
                >
                  Verified Business Email
                </label>
                <input
                  id="upgrade-business-email"
                  type="email"
                  required
                  value={businessEmail}
                  onChange={(e) => {
                    setBusinessEmail(e.target.value);
                    if (fieldErrors.businessEmail) {
                      setFieldErrors((prev) => ({ ...prev, businessEmail: '' }));
                    }
                  }}
                  placeholder="alex.chen@acme-corp.com"
                  className="mt-1.5 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {fieldErrors.businessEmail ? (
                  <p
                    data-testid="upgrade-email-error"
                    className="mt-1 text-xs text-red-700"
                  >
                    {fieldErrors.businessEmail}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Corporate domain required. Consumer domains (@gmail.com, @outlook.com, etc.) are
                    strictly rejected.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="upgrade-company-name"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Company / Organization
                  </label>
                  <input
                    id="upgrade-company-name"
                    type="text"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Acme Corp"
                    className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {fieldErrors.companyName && (
                    <p className="mt-1 text-xs text-red-700">{fieldErrors.companyName}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="upgrade-role-title"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Engineering / Ops Role
                  </label>
                  <input
                    id="upgrade-role-title"
                    type="text"
                    required
                    value={roleTitle}
                    onChange={(e) => setRoleTitle(e.target.value)}
                    placeholder="Staff Platform Engineer"
                    className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {fieldErrors.roleTitle && (
                    <p className="mt-1 text-xs text-red-700">{fieldErrors.roleTitle}</p>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="upgrade-use-case"
                  className="block text-xs font-medium text-slate-700"
                >
                  Intended Production Workload
                </label>
                <textarea
                  id="upgrade-use-case"
                  rows={3}
                  required
                  value={useCase}
                  onChange={(e) => setUseCase(e.target.value)}
                  placeholder="Describe the A2A agent deployments, MCP integrations, and expected escrow volume."
                  className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {fieldErrors.useCase && (
                  <p className="mt-1 text-xs text-red-700">{fieldErrors.useCase}</p>
                )}
              </div>

              <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  data-testid="submit-upgrade-request-btn"
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md whitespace-nowrap"
                >
                  {submitting ? 'Validating Domain...' : 'Request Production Upgrade'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
