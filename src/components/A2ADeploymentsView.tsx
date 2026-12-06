import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Code2,
  Copy,
  FileJson,
  Play,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type {
  A2AAgentCard,
  AgentRegistrationInput,
  AgentVertical,
  McpServer,
} from '../types/marketplace';
import {
  ALLOWED_A2A_GEMINI_MODELS,
  buildA2ACurlSnippets,
  buildStandardA2AAgentCard,
  slugifyA2AAgentName,
  validateA2ADeploymentInput,
  type A2AAuthScheme,
  type A2ATaskRecord,
  type DeployedA2AAgentServer,
} from '../engine/a2aServer';
import {
  createA2ADeployment,
  fetchA2ADeployments,
  fetchLiveA2AAgentCard,
  invokeA2ATaskSend,
  removeA2ADeployment,
} from '../lib/a2aClient';
import type { BusinessAccountSession } from '../lib/orgStore';

interface A2ADeploymentsViewProps {
  session: BusinessAccountSession;
  mcpServers: McpServer[];
  getIdToken: () => Promise<string | null>;
  onPublishToMarketplace?: (input: AgentRegistrationInput) => void;
  initialDeployments?: DeployedA2AAgentServer[];
  initialBaseOrigin?: string;
}

const VERTICAL_OPTIONS: AgentVertical[] = [
  'Compliance & Audit',
  'FinOps & Treasury',
  'Legal & Contracts',
  'Supply Chain',
  'Clinical & Life Sciences',
];

const AUTH_SCHEME_OPTIONS: A2AAuthScheme[] = [
  'OAuth2 + Bearer',
  'mTLS Client Cert',
  'Scoped API Key',
];

type InspectorTab = 'card' | 'rpc' | 'curl';

export function A2ADeploymentsView({
  session,
  mcpServers,
  getIdToken,
  onPublishToMarketplace,
  initialDeployments,
  initialBaseOrigin,
}: A2ADeploymentsViewProps) {
  const [deployments, setDeployments] = useState<DeployedA2AAgentServer[]>(
    initialDeployments ?? [],
  );
  const [baseOrigin, setBaseOrigin] = useState<string>(
    initialBaseOrigin ?? (typeof window !== 'undefined' ? window.location.origin : ''),
  );
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [loading, setLoading] = useState<boolean>(!initialDeployments);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedSlug, setSelectedSlug] = useState<string>(
    initialDeployments?.[0]?.slug ?? 'veritas-soc2-a2a',
  );
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('card');
  const [liveAgentCard, setLiveAgentCard] = useState<A2AAgentCard | null>(null);
  const [loadingCard, setLoadingCard] = useState(false);

  // Deploy new Google AI Studio Agent form state
  const [deployFormOpen, setDeployFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [provider, setProvider] = useState(
    session.accessTier === 'sandbox'
      ? `GitHub Sandbox (@${session.githubLogin ?? session.displayName})`
      : session.domain,
  );
  const [vertical, setVertical] = useState<AgentVertical>('Compliance & Audit');
  const [model, setModel] = useState<string>('gemini-4-hydrogen');
  const [authScheme, setAuthScheme] = useState<A2AAuthScheme>('OAuth2 + Bearer');
  const [description, setDescription] = useState('');
  const [systemInstruction, setSystemInstruction] = useState('');
  const [skillName, setSkillName] = useState('');
  const [skillDescription, setSkillDescription] = useState('');
  const [skillTagsInput, setSkillTagsInput] = useState('gemini, a2a, enterprise');
  const [publishToFleet, setPublishToFleet] = useState(true);
  const [deployErrors, setDeployErrors] = useState<Record<string, string>>({});
  const [deploySubmitError, setDeploySubmitError] = useState<string | null>(null);
  const [deploying, setDeploying] = useState(false);

  // Live JSON-RPC 2.0 console state
  const [rpcPrompt, setRpcPrompt] = useState(
    'Summarize SOC2 CC6.1 access control readiness and list 3 immediate evidence checks.',
  );
  const [rpcRunning, setRpcRunning] = useState(false);
  const [rpcError, setRpcError] = useState<string | null>(null);
  const [rpcResult, setRpcResult] = useState<{
    rpcRequest: Record<string, unknown>;
    rpcResponse: Record<string, unknown>;
    task: A2ATaskRecord;
  } | null>(null);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadDeployments = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const token = await getIdToken();
    if (!token) {
      setLoadError('Active session token required to load A2A deployments.');
      setLoading(false);
      return;
    }
    const res = await fetchA2ADeployments(token);
    if (!res.ok) {
      setLoadError(res.error);
    } else {
      setDeployments(res.data.deployments);
      setBaseOrigin(res.data.baseOrigin);
      setGeminiConfigured(res.data.geminiConfigured);
      if (
        res.data.deployments.length > 0 &&
        !res.data.deployments.some((d) => d.slug === selectedSlug)
      ) {
        setSelectedSlug(res.data.deployments[0].slug);
      }
    }
    setLoading(false);
  }, [getIdToken, selectedSlug]);

  useEffect(() => {
    if (initialDeployments) return;
    void loadDeployments();
  }, [initialDeployments, loadDeployments]);

  const selectedDeployment = useMemo(
    () => deployments.find((d) => d.slug === selectedSlug) ?? deployments[0] ?? null,
    [deployments, selectedSlug],
  );

  const refreshLiveCard = useCallback(async (slugToFetch: string) => {
    setLoadingCard(true);
    const res = await fetchLiveA2AAgentCard(slugToFetch);
    if (res.ok) {
      setLiveAgentCard(res.data);
    }
    setLoadingCard(false);
  }, []);

  useEffect(() => {
    if (!selectedDeployment) {
      setLiveAgentCard(null);
      return;
    }
    setRpcResult(null);
    setRpcError(null);
    setLiveAgentCard(buildStandardA2AAgentCard(selectedDeployment, baseOrigin));
    if (!initialDeployments) {
      void refreshLiveCard(selectedDeployment.slug);
    }
  }, [selectedDeployment, baseOrigin, initialDeployments, refreshLiveCard]);

  const totalRpcCalls = useMemo(
    () => deployments.reduce((sum, d) => sum + d.invocationCount, 0),
    [deployments],
  );

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Ignore clipboard API failure
    }
  };

  const handleDeploySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setDeploySubmitError(null);

    const parsedTags = skillTagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const payload = {
      name,
      slug: slug || slugifyA2AAgentName(name),
      provider,
      vertical,
      description,
      model,
      systemInstruction,
      skillName,
      skillDescription,
      skillTags: parsedTags,
      authScheme,
      streamingSupported: true,
      mcpServerIds: mcpServers.slice(0, 2).map((s) => s.id),
    };

    const validation = validateA2ADeploymentInput(payload);
    if (!validation.valid) {
      setDeployErrors(validation.errors);
      return;
    }

    setDeployErrors({});
    setDeploying(true);
    try {
      const token = await getIdToken();
      if (!token) {
        setDeploySubmitError('Session expired. Sign in again to deploy an A2A server.');
        return;
      }
      const res = await createA2ADeployment(token, payload);
      if (!res.ok) {
        if (res.fieldErrors) setDeployErrors(res.fieldErrors);
        setDeploySubmitError(res.error);
        return;
      }

      const created = res.data.deployment;
      setDeployments((prev) => [created, ...prev]);
      setSelectedSlug(created.slug);
      setBaseOrigin(res.data.baseOrigin);
      setLiveAgentCard(res.data.agentCard);
      setDeployFormOpen(false);

      if (publishToFleet && onPublishToMarketplace) {
        const cleanOrigin = res.data.baseOrigin.replace(/\/+$/, '');
        onPublishToMarketplace({
          name: created.name,
          provider: created.provider,
          vertical: created.vertical,
          summary: created.description,
          endpointUrl: `${cleanOrigin}/a2a/${created.slug}`,
          baseTaskRateUsd: '45',
          maxConcurrency: '4',
          skillName: created.skillName,
          skillDescription: created.skillDescription,
          compliance: ['SOC2-Type2', 'ISO-42001'],
          supportedMcpServerIds: created.mcpServerIds,
        });
      }

      setName('');
      setSlug('');
      setSlugTouched(false);
      setDescription('');
      setSystemInstruction('');
      setSkillName('');
      setSkillDescription('');
    } finally {
      setDeploying(false);
    }
  };

  const handleDeleteDeployment = async (targetSlug: string) => {
    const token = await getIdToken();
    if (!token) return;
    const res = await removeA2ADeployment(token, targetSlug);
    if (!res.ok) {
      setLoadError(res.error);
      return;
    }
    setDeployments((prev) => {
      const next = prev.filter((d) => d.slug !== targetSlug);
      if (selectedSlug === targetSlug) {
        setSelectedSlug(next[0]?.slug ?? '');
      }
      return next;
    });
  };

  const handleRunRpc = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedDeployment) return;
    setRpcError(null);
    setRpcResult(null);
    if (!rpcPrompt.trim()) {
      setRpcError('Enter a task prompt to send over A2A JSON-RPC 2.0.');
      return;
    }

    const token = await getIdToken();
    if (!token) {
      setRpcError('Active workspace session required to invoke A2A JSON-RPC endpoints.');
      return;
    }

    setRpcRunning(true);
    try {
      const res = await invokeA2ATaskSend(token, selectedDeployment.slug, rpcPrompt.trim());
      if (!res.ok) {
        setRpcError(res.error);
      } else {
        setRpcResult(res.data);
        setDeployments((prev) =>
          prev.map((d) =>
            d.slug === selectedDeployment.slug
              ? {
                  ...d,
                  invocationCount: d.invocationCount + 1,
                  lastInvokedAt: res.data.task.status.timestamp,
                  lastLatencyMs: res.data.task.metadata.latencyMs,
                }
              : d,
          ),
        );
      }
    } finally {
      setRpcRunning(false);
    }
  };

  const cleanOrigin = baseOrigin.replace(/\/+$/, '');
  const agentCardUrl = selectedDeployment
    ? `${cleanOrigin}/a2a/${selectedDeployment.slug}/.well-known/agent.json`
    : '';
  const rpcEndpointUrl = selectedDeployment
    ? `${cleanOrigin}/a2a/${selectedDeployment.slug}`
    : '';
  const curlSnippets = selectedDeployment
    ? buildA2ACurlSnippets(selectedDeployment, baseOrigin)
    : null;

  return (
    <div className="space-y-6" data-testid="a2a-deployments-view">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Google AI Studio A2A Agent Servers
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Deploy Gemini-powered Google AI Studio agents as standardized Agent-to-Agent (A2A
            0.2.5) HTTP servers with live{' '}
            <code className="font-mono text-slate-700">/.well-known/agent.json</code> discovery and
            JSON-RPC 2.0 <code className="font-mono text-slate-700">tasks/send</code> execution.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!initialDeployments && (
            <button
              type="button"
              onClick={() => void loadDeployments()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          )}
          <button
            type="button"
            onClick={() => setDeployFormOpen((prev) => !prev)}
            data-testid="toggle-deploy-a2a-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap shrink-0"
          >
            {deployFormOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {deployFormOpen ? 'Close Deploy Form' : 'Deploy AI Studio Agent'}
          </button>
        </div>
      </div>

      {/* Flat 4-Column KPI Strip */}
      <section
        aria-label="A2A deployment metrics"
        className="grid grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500 font-medium">Deployed A2A Servers</p>
          <p className="mt-1.5 text-2xl font-mono font-semibold tabular-nums text-slate-900">
            {deployments.length}
          </p>
          <p className="mt-1 text-[11px] text-emerald-700 font-medium">All Endpoints Online</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500 font-medium">Protocol Standard</p>
          <p className="mt-1.5 text-2xl font-mono font-semibold tabular-nums text-slate-900">
            A2A 0.2.5
          </p>
          <p className="mt-1 text-[11px] text-slate-500">JSON-RPC 2.0 · Agent Cards</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500 font-medium">Gemini Runtime</p>
          <p className="mt-1.5 text-lg font-mono font-semibold text-slate-900 truncate">
            gemini-4-hydrogen
          </p>
          <p
            className={`mt-1.5 text-[11px] font-medium ${
              geminiConfigured === false ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {geminiConfigured === false
              ? 'Requires GEMINI_API_KEY Secret'
              : 'Server-Side @google/genai'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500 font-medium">Total A2A RPC Calls</p>
          <p className="mt-1.5 text-2xl font-mono font-semibold tabular-nums text-slate-900">
            {totalRpcCalls}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Scope: {session.accessTier === 'sandbox' ? 'Developer Sandbox' : session.domain}
          </p>
        </div>
      </section>

      {loadError && (
        <div
          role="alert"
          className="p-3.5 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-xs text-red-800"
        >
          <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Deploy New Google AI Studio A2A Server Panel */}
      {deployFormOpen && (
        <section
          data-testid="a2a-deploy-form-section"
          className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
        >
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Deploy Google AI Studio Agent as Standardized A2A Server
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Publishes a live{' '}
                <code className="font-mono text-slate-700">/a2a/&lt;slug&gt;/.well-known/agent.json</code>{' '}
                card and JSON-RPC 2.0 handler backed by Gemini on the server.
              </p>
            </div>
          </div>

          {deploySubmitError && (
            <div
              role="alert"
              className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-xs text-red-800"
            >
              <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
              <span>{deploySubmitError}</span>
            </div>
          )}

          <form onSubmit={handleDeploySubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="a2a-agent-name"
                  className="block text-xs font-medium text-slate-700"
                >
                  Agent Server Name
                </label>
                <input
                  id="a2a-agent-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => {
                    const next = e.target.value;
                    setName(next);
                    if (!slugTouched) {
                      setSlug(slugifyA2AAgentName(next));
                    }
                  }}
                  placeholder="Contract Risk Reviewer A2A"
                  className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {deployErrors.name && (
                  <p className="mt-1 text-xs text-red-700">{deployErrors.name}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="a2a-agent-slug"
                  className="block text-xs font-medium text-slate-700"
                >
                  Endpoint Slug (/a2a/:slug)
                </label>
                <input
                  id="a2a-agent-slug"
                  type="text"
                  required
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value.toLowerCase());
                  }}
                  placeholder="contract-risk-reviewer-a2a"
                  className="mt-1.5 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {deployErrors.slug && (
                  <p className="mt-1 text-xs text-red-700">{deployErrors.slug}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="a2a-gemini-model"
                  className="block text-xs font-medium text-slate-700"
                >
                  Google AI Studio Model
                </label>
                <select
                  id="a2a-gemini-model"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="mt-1.5 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {ALLOWED_A2A_GEMINI_MODELS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                {deployErrors.model && (
                  <p className="mt-1 text-xs text-red-700">{deployErrors.model}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="a2a-provider"
                  className="block text-xs font-medium text-slate-700"
                >
                  Provider Organization
                </label>
                <input
                  id="a2a-provider"
                  type="text"
                  required
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                  className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {deployErrors.provider && (
                  <p className="mt-1 text-xs text-red-700">{deployErrors.provider}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="a2a-vertical"
                  className="block text-xs font-medium text-slate-700"
                >
                  Enterprise Vertical
                </label>
                <select
                  id="a2a-vertical"
                  value={vertical}
                  onChange={(e) => setVertical(e.target.value as AgentVertical)}
                  className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {VERTICAL_OPTIONS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="a2a-auth-scheme"
                  className="block text-xs font-medium text-slate-700"
                >
                  A2A Auth Scheme
                </label>
                <select
                  id="a2a-auth-scheme"
                  value={authScheme}
                  onChange={(e) => setAuthScheme(e.target.value as A2AAuthScheme)}
                  className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {AUTH_SCHEME_OPTIONS.map((scheme) => (
                    <option key={scheme} value={scheme}>
                      {scheme}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="a2a-description"
                  className="block text-xs font-medium text-slate-700"
                >
                  Agent Card Description (Published in /.well-known/agent.json)
                </label>
                <textarea
                  id="a2a-description"
                  rows={2}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Reviews SaaS vendor DPAs and flags liability cap exceptions over A2A 0.2.5."
                  className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {deployErrors.description && (
                  <p className="mt-1 text-xs text-red-700">{deployErrors.description}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="a2a-system-instruction"
                  className="block text-xs font-medium text-slate-700"
                >
                  Google AI Studio System Instruction (Kept Private on Server)
                </label>
                <textarea
                  id="a2a-system-instruction"
                  rows={2}
                  required
                  value={systemInstruction}
                  onChange={(e) => setSystemInstruction(e.target.value)}
                  placeholder="You are an enterprise legal review agent. Return concise risk severity ratings and clause redlines."
                  className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {deployErrors.systemInstruction && (
                  <p className="mt-1 text-xs text-red-700">{deployErrors.systemInstruction}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="a2a-skill-name"
                  className="block text-xs font-medium text-slate-700"
                >
                  Primary A2A Skill Name
                </label>
                <input
                  id="a2a-skill-name"
                  type="text"
                  required
                  value={skillName}
                  onChange={(e) => setSkillName(e.target.value)}
                  placeholder="DPA Redline Review"
                  className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {deployErrors.skillName && (
                  <p className="mt-1 text-xs text-red-700">{deployErrors.skillName}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="a2a-skill-desc"
                  className="block text-xs font-medium text-slate-700"
                >
                  Primary A2A Skill Description
                </label>
                <input
                  id="a2a-skill-desc"
                  type="text"
                  required
                  value={skillDescription}
                  onChange={(e) => setSkillDescription(e.target.value)}
                  placeholder="Evaluates data processing terms and indemnity clauses."
                  className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {deployErrors.skillDescription && (
                  <p className="mt-1 text-xs text-red-700">{deployErrors.skillDescription}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="a2a-skill-tags"
                  className="block text-xs font-medium text-slate-700"
                >
                  Skill Tags (Comma-Separated)
                </label>
                <input
                  id="a2a-skill-tags"
                  type="text"
                  value={skillTagsInput}
                  onChange={(e) => setSkillTagsInput(e.target.value)}
                  placeholder="legal, dpa, gemini, a2a"
                  className="mt-1.5 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              {onPublishToMarketplace ? (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={publishToFleet}
                    onChange={(e) => setPublishToFleet(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span>Also register deployed A2A server in Relay Marketplace Agent Fleet</span>
                </label>
              ) : (
                <span />
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeployFormOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deploying}
                  data-testid="submit-deploy-a2a-btn"
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md whitespace-nowrap"
                >
                  {deploying ? 'Deploying A2A Server...' : 'Deploy Standardized A2A Server'}
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* Split Workspace: Deployed A2A Servers List + Live Protocol Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: Deployed Servers List */}
        <section
          aria-label="Deployed A2A servers"
          className="xl:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Active A2A Endpoints</h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {deployments.length} online
            </span>
          </div>

          {deployments.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No A2A servers deployed yet. Click &quot;Deploy AI Studio Agent&quot; to publish your
              first standardized endpoint.
            </div>
          ) : (
            <ul className="divide-y divide-slate-200">
              {deployments.map((item) => {
                const selected = selectedDeployment?.slug === item.slug;
                const canDelete = item.ownerOrgId !== 'relay-system';
                return (
                  <li key={item.slug}>
                    <div
                      className={`px-4 py-3.5 transition-colors ${
                        selected ? 'bg-slate-50' : 'hover:bg-slate-50/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedSlug(item.slug)}
                          className="text-left min-w-0 flex-1"
                        >
                          <div className="flex items-center gap-2">
                            <Server
                              className={`w-4 h-4 shrink-0 ${
                                selected ? 'text-blue-700' : 'text-slate-400'
                              }`}
                              aria-hidden="true"
                            />
                            <span className="text-sm font-semibold text-slate-900 truncate">
                              {item.name}
                            </span>
                          </div>
                          <p className="mt-1 font-mono text-xs text-blue-700 truncate">
                            /a2a/{item.slug}
                          </p>
                          <p className="mt-1 text-xs text-slate-600 line-clamp-2">
                            {item.description}
                          </p>
                        </button>

                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteDeployment(item.slug)}
                            aria-label={`Delete ${item.name}`}
                            className="p-1.5 text-slate-400 hover:text-red-700 rounded-md shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-500">
                        <span className="text-slate-700">{item.model}</span>
                        <span>{item.vertical}</span>
                        <span
                          className={
                            item.environment === 'sandbox'
                              ? 'text-amber-700 font-medium'
                              : 'text-emerald-700 font-medium'
                          }
                        >
                          {item.environment === 'sandbox' ? 'Sandbox' : 'Production'}
                        </span>
                        <span className="tabular-nums">{item.invocationCount} calls</span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right: Live A2A Protocol Inspector & JSON-RPC Console */}
        <section
          aria-label="A2A protocol inspector"
          className="xl:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col"
        >
          {selectedDeployment ? (
            <>
              <div className="px-5 py-4 border-b border-slate-200 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
                      {selectedDeployment.vertical} · {selectedDeployment.model}
                    </p>
                    <h3 className="font-display text-base font-semibold text-slate-900 mt-0.5">
                      {selectedDeployment.name}
                    </h3>
                  </div>
                  <span className="text-xs font-mono font-medium text-emerald-700">
                    Online · A2A 0.2.5
                  </span>
                </div>

                {/* Live Endpoint URLs */}
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-md">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-mono font-semibold text-emerald-700 shrink-0">GET</span>
                      <code
                        data-testid="a2a-agent-card-url"
                        className="font-mono text-slate-800 truncate"
                      >
                        {agentCardUrl}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopy('card-url', agentCardUrl)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded whitespace-nowrap shrink-0"
                    >
                      {copiedKey === 'card-url' ? (
                        <Check className="w-3 h-3 text-emerald-700" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {copiedKey === 'card-url' ? 'Copied' : 'Copy'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-md">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-mono font-semibold text-blue-700 shrink-0">POST</span>
                      <code
                        data-testid="a2a-rpc-endpoint-url"
                        className="font-mono text-slate-800 truncate"
                      >
                        {rpcEndpointUrl}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopy('rpc-url', rpcEndpointUrl)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded whitespace-nowrap shrink-0"
                    >
                      {copiedKey === 'rpc-url' ? (
                        <Check className="w-3 h-3 text-emerald-700" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {copiedKey === 'rpc-url' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                {/* Inspector Tabs */}
                <div className="flex items-center gap-1 pt-1 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setInspectorTab('card')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                      inspectorTab === 'card'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <FileJson className="w-3.5 h-3.5" />
                    Agent Card
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectorTab('rpc')}
                    data-testid="a2a-tab-rpc"
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                      inspectorTab === 'rpc'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Play className="w-3.5 h-3.5" />
                    Live A2A RPC Console
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectorTab('curl')}
                    data-testid="a2a-tab-curl"
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                      inspectorTab === 'curl'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    cURL Snippets
                  </button>
                </div>
              </div>

              <div className="p-5 flex-1">
                {inspectorTab === 'card' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-500">
                        Standardized A2A 0.2.5 discovery document served at{' '}
                        <code className="font-mono text-slate-700">/.well-known/agent.json</code>
                      </span>
                      {!initialDeployments && (
                        <button
                          type="button"
                          onClick={() => void refreshLiveCard(selectedDeployment.slug)}
                          className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                        >
                          {loadingCard ? 'Fetching...' : 'Re-fetch Live Card'}
                        </button>
                      )}
                    </div>
                    <pre
                      data-testid="a2a-agent-card-json"
                      className="p-4 bg-slate-950 text-slate-100 rounded-md text-xs font-mono whitespace-pre-wrap break-words overflow-x-auto leading-relaxed max-h-[420px]"
                    >
                      {JSON.stringify(
                        liveAgentCard ?? buildStandardA2AAgentCard(selectedDeployment, baseOrigin),
                        null,
                        2,
                      )}
                    </pre>
                  </div>
                )}

                {inspectorTab === 'rpc' && (
                  <div className="space-y-4">
                    <form onSubmit={handleRunRpc} className="space-y-3">
                      <div>
                        <label
                          htmlFor="a2a-rpc-prompt"
                          className="block text-xs font-medium text-slate-700"
                        >
                          A2A <code className="font-mono">tasks/send</code> Message Payload
                        </label>
                        <textarea
                          id="a2a-rpc-prompt"
                          rows={3}
                          value={rpcPrompt}
                          onChange={(e) => setRpcPrompt(e.target.value)}
                          placeholder="Enter a task prompt to dispatch to this Gemini A2A server..."
                          className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[11px] font-mono text-slate-500">
                          Model: {selectedDeployment.model} · Auth: Bearer Token
                        </span>
                        <button
                          type="submit"
                          disabled={rpcRunning}
                          data-testid="send-a2a-rpc-btn"
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md whitespace-nowrap"
                        >
                          <Play className="w-3.5 h-3.5" />
                          {rpcRunning ? 'Executing tasks/send...' : 'Send tasks/send RPC'}
                        </button>
                      </div>
                    </form>

                    {rpcError && (
                      <div
                        role="alert"
                        data-testid="a2a-rpc-error"
                        className="p-3.5 bg-red-50 border border-red-200 rounded-md flex items-start gap-2.5 text-xs text-red-800"
                      >
                        <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                        <span>{rpcError}</span>
                      </div>
                    )}

                    {rpcResult && (
                      <div className="space-y-3" data-testid="a2a-rpc-result">
                        <div className="p-4 bg-emerald-50/60 border border-emerald-200 rounded-md space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-emerald-900">
                              A2A Task Completed ({rpcResult.task.id})
                            </span>
                            <span className="font-mono tabular-nums text-emerald-800">
                              {rpcResult.task.metadata.latencyMs}ms ·{' '}
                              {rpcResult.task.metadata.model}
                            </span>
                          </div>
                          <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                            {rpcResult.task.artifacts[0]?.parts[0]?.text ??
                              rpcResult.task.status.message?.parts[0]?.text ??
                              ''}
                          </p>
                        </div>

                        <details className="text-xs">
                          <summary className="cursor-pointer font-medium text-slate-600 hover:text-slate-900">
                            Inspect Raw JSON-RPC 2.0 Envelope
                          </summary>
                          <pre className="mt-2 p-3 bg-slate-950 text-slate-100 rounded-md text-[11px] font-mono overflow-x-auto max-h-64">
                            {JSON.stringify(rpcResult.rpcResponse, null, 2)}
                          </pre>
                        </details>
                      </div>
                    )}
                  </div>
                )}

                {inspectorTab === 'curl' && curlSnippets && (
                  <div className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-medium text-slate-700">
                          1. Discover Agent Card (Standard A2A 0.2.5)
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopy('curl-card', curlSnippets.agentCardCurl)}
                          className="text-xs font-medium text-blue-700 hover:text-blue-800"
                        >
                          {copiedKey === 'curl-card' ? 'Copied' : 'Copy cURL'}
                        </button>
                      </div>
                      <pre className="p-3 bg-slate-950 text-slate-100 rounded-md text-xs font-mono overflow-x-auto">
                        {curlSnippets.agentCardCurl}
                      </pre>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-medium text-slate-700">
                          2. Invoke tasks/send over JSON-RPC 2.0
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopy('curl-send', curlSnippets.tasksSendCurl)}
                          className="text-xs font-medium text-blue-700 hover:text-blue-800"
                        >
                          {copiedKey === 'curl-send' ? 'Copied' : 'Copy cURL'}
                        </button>
                      </div>
                      <pre className="p-3 bg-slate-950 text-slate-100 rounded-md text-xs font-mono overflow-x-auto leading-relaxed">
                        {curlSnippets.tasksSendCurl}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="p-8 text-center text-xs text-slate-500">
              Select a deployed A2A server to inspect its Agent Card and JSON-RPC 2.0 endpoint.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
