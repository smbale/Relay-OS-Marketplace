import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth } from '../lib/firebase';
import {
  isConsumerDomain,
  sanitizeDomainHint,
  validateBusinessIdentity,
} from '../engine/authPolicy';
import type {
  ProductionUpgradeRecord,
  ProductionUpgradeRequestInput,
} from '../engine/githubSandboxPolicy';
import {
  ensureBusinessOrganizationMembership,
  type BusinessAccountSession,
} from '../lib/orgStore';

interface UpgradeSubmitResult {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  request?: ProductionUpgradeRecord;
  verificationCodePreview?: string;
}

interface UpgradeVerifyResult {
  ok: boolean;
  error?: string;
  request?: ProductionUpgradeRecord;
}

interface AuthContextValue {
  loading: boolean;
  signingIn: boolean;
  githubSigningIn: boolean;
  user: User | null;
  session: BusinessAccountSession | null;
  policyRejection: string | null;
  upgradeRequest: ProductionUpgradeRecord | null;
  clearPolicyRejection: () => void;
  signInWithGoogleBusiness: (domainHint?: string) => Promise<void>;
  signInWithGitHubSandbox: () => Promise<void>;
  signOutBusiness: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
  submitProductionUpgrade: (input: ProductionUpgradeRequestInput) => Promise<UpgradeSubmitResult>;
  verifyProductionUpgradeCode: (code: string) => Promise<UpgradeVerifyResult>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isTrustedOAuthOrigin(origin: string): boolean {
  if (!origin) return false;
  if (origin === window.location.origin) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      return true;
    }
    if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.run.app')) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [githubSigningIn, setGithubSigningIn] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [googleSession, setGoogleSession] = useState<BusinessAccountSession | null>(null);
  const [sandboxSession, setSandboxSession] = useState<BusinessAccountSession | null>(null);
  // Sandbox Bearer token is held strictly in React memory (never persisted to localStorage/sessionStorage)
  const [sandboxToken, setSandboxToken] = useState<string | null>(null);
  const [upgradeRequest, setUpgradeRequest] = useState<ProductionUpgradeRecord | null>(null);
  const [policyRejection, setPolicyRejection] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);

  useEffect(() => {
    let active = true;

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!active) return;

      if (!firebaseUser) {
        setUser(null);
        setGoogleSession(null);
        setLoading(false);
        return;
      }

      const googleProvider = firebaseUser.providerData.find((p) => p.providerId === 'google.com');
      const policy = validateBusinessIdentity({
        email: firebaseUser.email,
        emailVerified: firebaseUser.emailVerified,
        signInProvider: googleProvider
          ? 'google.com'
          : (firebaseUser.providerData[0]?.providerId ?? null),
      });

      if (!policy.allowed || !policy.domain || !policy.orgId || !firebaseUser.email) {
        setPolicyRejection(
          policy.reason ??
            'Personal Google accounts are blocked. Sign in with a verified Google Workspace business account.',
        );
        setUser(null);
        setGoogleSession(null);
        setLoading(false);
        try {
          await signOut(auth);
        } catch {
          // Best-effort sign-out of rejected non-business account
        }
        return;
      }

      const verifiedSession: BusinessAccountSession = {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        displayName: firebaseUser.displayName?.trim() || firebaseUser.email.split('@')[0],
        domain: policy.domain,
        orgId: policy.orgId,
        accessTier: 'production',
        authProvider: 'google.com',
        avatarUrl: firebaseUser.photoURL ?? null,
      };

      setPolicyRejection(null);
      setUser(firebaseUser);
      setGoogleSession(verifiedSession);
      // Production sign-in cleanly supersedes any prior sandbox session
      setSandboxSession(null);
      setSandboxToken(null);
      setUpgradeRequest(null);
      setLoading(false);

      // Provision organization & membership records in background
      try {
        await ensureBusinessOrganizationMembership(verifiedSession);
      } catch (err) {
        console.error('Organization bootstrap error:', err);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Listen for OAuth completion messages from the GitHub Developer Sandbox popup
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'GITHUB_OAUTH_SUCCESS') {
        const token = typeof data.sandboxToken === 'string' ? data.sandboxToken : '';
        const rawUser = data.user as Record<string, unknown> | undefined;
        if (!token || !rawUser || typeof rawUser.uid !== 'string') {
          setPolicyRejection('Received an incomplete GitHub sandbox authentication payload.');
          setGithubSigningIn(false);
          return;
        }

        const nextSession: BusinessAccountSession = {
          uid: String(rawUser.uid),
          email: String(rawUser.email ?? ''),
          displayName: String(rawUser.displayName ?? rawUser.githubLogin ?? 'GitHub Developer'),
          domain: String(rawUser.domain ?? 'sandbox.github'),
          orgId: String(rawUser.orgId ?? 'sandbox-gh'),
          accessTier: 'sandbox',
          authProvider: 'github.com',
          githubLogin: typeof rawUser.githubLogin === 'string' ? rawUser.githubLogin : undefined,
          avatarUrl: typeof rawUser.avatarUrl === 'string' ? rawUser.avatarUrl : null,
        };

        setPolicyRejection(null);
        setSandboxToken(token);
        setSandboxSession(nextSession);
        setUpgradeRequest((data.upgradeRequest as ProductionUpgradeRecord | null) ?? null);
        setGithubSigningIn(false);
        popupRef.current = null;
      } else if (data.type === 'GITHUB_OAUTH_ERROR') {
        const msg =
          typeof data.error === 'string'
            ? data.error
            : 'GitHub Developer Sandbox sign-in was rejected.';
        setPolicyRejection(msg);
        setGithubSigningIn(false);
        popupRef.current = null;
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const signInWithGoogleBusiness = useCallback(async (domainHintInput?: string) => {
    setPolicyRejection(null);

    let sanitizedHint: string | null = null;
    if (domainHintInput && domainHintInput.trim().length > 0) {
      sanitizedHint = sanitizeDomainHint(domainHintInput);
      if (!sanitizedHint) {
        setPolicyRejection(
          'Enter a valid corporate domain (for example, company.com) or leave blank to select your Google Workspace account.',
        );
        return;
      }
      if (isConsumerDomain(sanitizedHint)) {
        setPolicyRejection(
          `Personal email domain (@${sanitizedHint}) is strictly prohibited. Use your corporate Google Workspace domain.`,
        );
        return;
      }
    }

    setSigningIn(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.addScope('email');
      provider.addScope('profile');
      const customParams: Record<string, string> = {
        prompt: 'select_account',
      };
      if (sanitizedHint) {
        customParams.hd = sanitizedHint;
      }
      provider.setCustomParameters(customParams);

      const credential = await signInWithPopup(auth, provider);
      const signedInUser = credential.user;

      const policy = validateBusinessIdentity({
        email: signedInUser.email,
        emailVerified: signedInUser.emailVerified,
        signInProvider: 'google.com',
      });

      if (!policy.allowed) {
        await signOut(auth);
        setUser(null);
        setGoogleSession(null);
        setPolicyRejection(
          policy.reason ??
            'Personal accounts are strictly blocked. Sign in with a verified Google Workspace corporate account.',
        );
      }
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        // User dismissed popup; do not display an error banner
      } else if (code === 'auth/popup-blocked') {
        setPolicyRejection(
          'Browser popup was blocked. Allow popups for this site to authenticate with Google Workspace.',
        );
      } else {
        const message = err instanceof Error ? err.message : 'Google Workspace sign-in failed.';
        setPolicyRejection(message);
      }
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signInWithGitHubSandbox = useCallback(async () => {
    setPolicyRejection(null);
    setGithubSigningIn(true);
    try {
      const response = await fetch('/api/auth/github/url');
      const json = (await response.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };
      if (!response.ok || !json.url) {
        setPolicyRejection(
          json.error ||
            'GitHub Developer Sandbox OAuth is not configured on this server. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings -> Secrets.',
        );
        setGithubSigningIn(false);
        return;
      }

      // Open GitHub's authorize URL directly in a popup (never an internal container route)
      const popup = window.open(
        json.url,
        'relay_github_sandbox_oauth',
        'width=600,height=700,noopener=no',
      );
      if (!popup) {
        setPolicyRejection(
          'Popup window was blocked by your browser. Allow popups to authenticate with GitHub Developer Sandbox.',
        );
        setGithubSigningIn(false);
        return;
      }

      popupRef.current = popup;
      const pollTimer = window.setInterval(() => {
        if (!popupRef.current || popupRef.current.closed) {
          window.clearInterval(pollTimer);
          popupRef.current = null;
          setGithubSigningIn(false);
        }
      }, 600);
    } catch {
      setPolicyRejection('Failed to initialize GitHub Developer Sandbox OAuth.');
      setGithubSigningIn(false);
    }
  }, []);

  const signOutBusiness = useCallback(async () => {
    setPolicyRejection(null);
    if (auth.currentUser) {
      await signOut(auth);
    }
    setUser(null);
    setGoogleSession(null);
    setSandboxSession(null);
    setSandboxToken(null);
    setUpgradeRequest(null);
  }, []);

  const getIdToken = useCallback(async () => {
    if (auth.currentUser) {
      return auth.currentUser.getIdToken();
    }
    if (sandboxToken) {
      return sandboxToken;
    }
    return null;
  }, [sandboxToken]);

  const submitProductionUpgrade = useCallback(
    async (input: ProductionUpgradeRequestInput): Promise<UpgradeSubmitResult> => {
      if (!sandboxToken) {
        return {
          ok: false,
          error: 'Active GitHub Developer Sandbox session is required to request a production upgrade.',
        };
      }
      try {
        const res = await fetch('/api/auth/sandbox/upgrade-request', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sandboxToken}`,
          },
          body: JSON.stringify(input),
        });
        const json = (await res.json().catch(() => ({}))) as {
          request?: ProductionUpgradeRecord;
          verificationCodePreview?: string;
          error?: string;
          fieldErrors?: Record<string, string>;
        };
        if (!res.ok || !json.request) {
          return {
            ok: false,
            error: json.error || 'Could not submit production upgrade request.',
            fieldErrors: json.fieldErrors,
          };
        }
        setUpgradeRequest(json.request);
        return {
          ok: true,
          request: json.request,
          verificationCodePreview: json.verificationCodePreview,
        };
      } catch {
        return { ok: false, error: 'Network error submitting production upgrade request.' };
      }
    },
    [sandboxToken],
  );

  const verifyProductionUpgradeCode = useCallback(
    async (code: string): Promise<UpgradeVerifyResult> => {
      if (!sandboxToken) {
        return { ok: false, error: 'Active GitHub Developer Sandbox session is required.' };
      }
      try {
        const res = await fetch('/api/auth/sandbox/upgrade-verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sandboxToken}`,
          },
          body: JSON.stringify({ code }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          request?: ProductionUpgradeRecord;
          error?: string;
        };
        if (!res.ok || !json.request) {
          return {
            ok: false,
            error: json.error || 'Verification code did not match.',
          };
        }
        setUpgradeRequest(json.request);
        return { ok: true, request: json.request };
      } catch {
        return { ok: false, error: 'Network error verifying business email code.' };
      }
    },
    [sandboxToken],
  );

  const clearPolicyRejection = useCallback(() => {
    setPolicyRejection(null);
  }, []);

  const session = googleSession ?? sandboxSession;

  const value = useMemo<AuthContextValue>(
    () => ({
      loading,
      signingIn,
      githubSigningIn,
      user,
      session,
      policyRejection,
      upgradeRequest,
      clearPolicyRejection,
      signInWithGoogleBusiness,
      signInWithGitHubSandbox,
      signOutBusiness,
      getIdToken,
      submitProductionUpgrade,
      verifyProductionUpgradeCode,
    }),
    [
      loading,
      signingIn,
      githubSigningIn,
      user,
      session,
      policyRejection,
      upgradeRequest,
      clearPolicyRejection,
      signInWithGoogleBusiness,
      signInWithGitHubSandbox,
      signOutBusiness,
      getIdToken,
      submitProductionUpgrade,
      verifyProductionUpgradeCode,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useBusinessAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useBusinessAuth must be used inside <AuthProvider>.');
  }
  return ctx;
}
