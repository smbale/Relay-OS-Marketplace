import { useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  CreditCard,
  GitBranch,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { useBusinessAuth } from '../contexts/AuthContext';
import { isConsumerDomain, sanitizeDomainHint } from '../engine/authPolicy';
import { LegalFooter } from './LegalFooter';

interface GitHubSandboxConfig {
  configured: boolean;
  callbackUrl: string;
  accessTier: string;
  restrictedToDeveloperAccounts: boolean;
  allowedOrgsCount: number;
}

export function BusinessAuthGate() {
  const {
    signingIn,
    githubSigningIn,
    policyRejection,
    clearPolicyRejection,
    signInWithGoogleBusiness,
    signInWithGitHubSandbox,
  } = useBusinessAuth();
  const [domainHint, setDomainHint] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [githubConfig, setGithubConfig] = useState<GitHubSandboxConfig | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/github/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data.callbackUrl === 'string') {
          setGithubConfig(data as GitHubSandboxConfig);
        }
      })
      .catch(() => {
        // Non-blocking config discovery
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const displayedError = localError || policyRejection;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearPolicyRejection();

    if (domainHint.trim()) {
      const cleaned = sanitizeDomainHint(domainHint);
      if (!cleaned) {
        setLocalError('Enter a valid corporate domain such as acme.com, or leave blank.');
        return;
      }
      if (isConsumerDomain(cleaned)) {
        setLocalError(
          `Personal domain "@${cleaned}" is strictly blocked. Relay requires a corporate Google Workspace domain.`,
        );
        return;
      }
    }

    await signInWithGoogleBusiness(domainHint);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between p-4 sm:p-8">
      <header className="max-w-4xl w-full mx-auto flex items-center justify-between">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900">Relay</span>
        <span className="text-xs font-mono text-slate-500">Enterprise Control Plane</span>
      </header>

      <main className="max-w-4xl w-full mx-auto my-8">
        <div className="bg-white border border-slate-200 rounded-lg grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* Left: Enterprise Access Policy Brief */}
          <section className="lg:col-span-6 p-6 sm:p-8 bg-slate-50/70 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col justify-between gap-6">
            <div>
              <p className="text-xs font-mono uppercase tracking-wider text-blue-700 font-medium">
                Tiered Enterprise Access Policy
              </p>
              <h1 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                Enterprise AI Agent Dispatch &amp; A2A Control Plane
              </h1>
              <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                Production billing, Stripe escrow, and tenant Firestore storage require a verified
                Google Workspace corporate account. Developers may evaluate A2A servers inside an
                isolated GitHub Sandbox.
              </p>
            </div>

            <dl className="space-y-4 pt-4 border-t border-slate-200 text-xs">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <dt className="font-semibold text-slate-900">Production — Google Workspace Only</dt>
                  <dd className="text-slate-600 mt-0.5 leading-relaxed">
                    Consumer domains (@gmail.com, @outlook.com, @yahoo.com, @icloud.com) are
                    blocked across sign-in, Firestore rules, and Stripe API routes.
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Terminal className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <dt className="font-semibold text-slate-900">
                    Developer Sandbox — GitHub User Accounts
                  </dt>
                  <dd className="text-slate-600 mt-0.5 leading-relaxed">
                    Restricted to individual GitHub developer accounts (bots and org accounts
                    blocked). Isolated from production Firestore tenants and live Stripe charges.
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Building2 className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <dt className="font-semibold text-slate-900">Verified Business Email Upgrade</dt>
                  <dd className="text-slate-600 mt-0.5 leading-relaxed">
                    Sandbox developers can request a Production upgrade inside the console by
                    verifying ownership of a corporate business email address.
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <CreditCard className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <dt className="font-semibold text-slate-900">Stripe Escrow &amp; A2A 0.2.5</dt>
                  <dd className="text-slate-600 mt-0.5 leading-relaxed">
                    Deploy Google AI Studio Gemini agents as standardized A2A servers and settle
                    production dispatches with 88% / 12% Stripe splits.
                  </dd>
                </div>
              </div>
            </dl>
          </section>

          {/* Right: Production & Developer Sandbox Sign-In */}
          <section className="lg:col-span-6 p-6 sm:p-8 flex flex-col justify-center">
            <div className="space-y-1.5">
              <p className="text-[11px] font-mono uppercase tracking-wider text-emerald-700 font-medium">
                Production Workspace
              </p>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Sign in with Google Workspace
              </h2>
              <p className="text-xs text-slate-500">
                Authenticate using your verified corporate Google identity for full production
                access.
              </p>
            </div>

            {displayedError && (
              <div
                role="alert"
                data-testid="business-auth-error"
                className="mt-4 p-3.5 bg-red-50 border border-red-200 rounded-md flex items-start gap-2.5 text-xs text-red-800"
              >
                <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">{displayedError}</p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="workspace-domain-hint"
                  className="block text-xs font-medium text-slate-700"
                >
                  Corporate Google Workspace Domain (Optional)
                </label>
                <input
                  id="workspace-domain-hint"
                  type="text"
                  autoComplete="organization"
                  value={domainHint}
                  onChange={(e) => {
                    setDomainHint(e.target.value);
                    if (localError) setLocalError(null);
                    if (policyRejection) clearPolicyRejection();
                  }}
                  placeholder="company.com"
                  className="mt-1.5 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Pre-filters the Google sign-in selector to your organization&apos;s hosted domain.
                </p>
              </div>

              <button
                type="submit"
                disabled={signingIn || githubSigningIn}
                data-testid="google-workspace-signin-btn"
                className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.48-1.69 4.35-5.27 4.35-3.17 0-5.76-2.63-5.76-5.87s2.59-5.87 5.76-5.87c1.81 0 3.02.77 3.71 1.43l2.53-2.45C16.79 4.16 14.69 3.2 12.17 3.2 7.21 3.2 3.2 7.21 3.2 12.56s4.01 9.36 8.97 9.36c5.18 0 8.61-3.64 8.61-8.77 0-.59-.06-1.04-.14-1.48l-.29-.57z"
                  />
                </svg>
                {signingIn ? 'Verifying Workspace Account...' : 'Sign in with Google Workspace'}
              </button>
            </form>

            {/* Divider */}
            <div className="my-6 flex items-center gap-3">
              <div className="flex-1 h-px bg-slate-200" />
              <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                Developer Evaluation
              </span>
              <div className="flex-1 h-px bg-slate-200" />
            </div>

            {/* GitHub Developer Sandbox Sign-In */}
            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    GitHub Developer Sandbox
                  </h3>
                  <span className="text-[11px] font-mono text-amber-700 font-medium">
                    Sandbox Tier
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                  Restricted to individual GitHub developer accounts. Test A2A server deployments
                  and request a Production upgrade with a verified business email at any time.
                </p>
              </div>

              <button
                type="button"
                disabled={signingIn || githubSigningIn}
                onClick={() => {
                  setLocalError(null);
                  clearPolicyRejection();
                  void signInWithGitHubSandbox();
                }}
                data-testid="github-sandbox-signin-btn"
                className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-slate-900"
              >
                <GitBranch className="w-4 h-4 shrink-0 text-slate-700" aria-hidden="true" />
                {githubSigningIn
                  ? 'Authenticating GitHub Developer...'
                  : 'Sign in with GitHub (Developer Sandbox)'}
              </button>

              {githubConfig && !githubConfig.configured && (
                <p
                  data-testid="github-oauth-setup-hint"
                  className="text-[11px] text-slate-500 leading-relaxed"
                >
                  Admin setup required: add{' '}
                  <code className="font-mono text-slate-700">GITHUB_CLIENT_ID</code> &amp;{' '}
                  <code className="font-mono text-slate-700">GITHUB_CLIENT_SECRET</code> with
                  callback{' '}
                  <code className="font-mono text-slate-700 break-all">
                    {githubConfig.callbackUrl}
                  </code>
                  .
                </p>
              )}
            </div>

            <div className="mt-6 pt-5 border-t border-slate-200 flex items-center gap-2 text-[11px] text-slate-500">
              <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <span>
                Enforced via OAuth verification, Firestore security rules, and server-side Bearer
                token checks.
              </span>
            </div>
          </section>
        </div>
      </main>

      <LegalFooter variant="auth" />
    </div>
  );
}
