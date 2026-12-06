import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Bot,
  Gauge,
  LogOut,
  Menu,
  Plus,
  Receipt,
  Server,
  ShieldCheck,
  Terminal,
  Waypoints,
  X,
} from 'lucide-react';
import type {
  AgentListing,
  AgentPayPerCallConfig,
  AgentRegistrationInput,
  AgentVertical,
  CandidateQuote,
  DispatchRequestInput,
  DispatchTask,
  McpServer,
  MicropaymentReceipt,
  ProtocolTraceEvent,
  SettlementRecord,
} from './types/marketplace';
import {
  SEED_AGENTS,
  SEED_MCP_SERVERS,
  SEED_MICROPAYMENTS,
  SEED_SETTLEMENTS,
  SEED_TASKS,
  SEED_TRACES,
} from './data/seedData';
import { advanceTaskLifecycle, calculateEscrowSplit } from './engine/dispatch';
import { DispatchView } from './components/DispatchView';
import { MarketplaceView } from './components/MarketplaceView';
import { McpRegistryView } from './components/McpRegistryView';
import { ProtocolTraceView } from './components/ProtocolTraceView';
import { SettlementsView } from './components/SettlementsView';
import { AgentProfitabilityView } from './components/AgentProfitabilityView';
import { TaskPerformanceMetricsView } from './components/TaskPerformanceMetricsView';
import { A2ADeploymentsView } from './components/A2ADeploymentsView';
import { ComplianceAuditView } from './components/ComplianceAuditView';
import { LegalFooter } from './components/LegalFooter';
import { RequestDispatchModal } from './components/RequestDispatchModal';
import { BusinessAuthGate } from './components/BusinessAuthGate';
import { SandboxUpgradeModal } from './components/SandboxUpgradeModal';
import type { PayPerCallInvokeParams } from './components/PayPerCallPanel';
import { useBusinessAuth } from './contexts/AuthContext';
import {
  cancelStripeEscrowIntent,
  captureStripeEscrowIntent,
  createStripeCheckoutSession,
  createStripeConnectOnboarding,
  createStripeEscrowIntent,
  fetchStripeGatewayConfig,
  type StripeGatewayConfig,
} from './lib/stripeClient';
import { executePayPerCallInvocation } from './lib/payPerCallClient';
import {
  persistDispatchAndEscrow,
  persistMicropaymentReceipt,
  updatePersistedDispatchState,
} from './lib/orgStore';

type WorkspaceTab =
  | 'dispatch'
  | 'marketplace'
  | 'a2a-deploy'
  | 'mcp'
  | 'trace'
  | 'settlements'
  | 'profitability'
  | 'performance'
  | 'compliance';

const STORAGE_KEY = 'relay-agent-marketplace-state-v5';

interface PersistedState {
  agents: AgentListing[];
  mcpServers: McpServer[];
  tasks: DispatchTask[];
  traces: ProtocolTraceEvent[];
  settlements: SettlementRecord[];
  micropayments: MicropaymentReceipt[];
}

function loadInitialState(): PersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        agents: SEED_AGENTS,
        mcpServers: SEED_MCP_SERVERS,
        tasks: SEED_TASKS,
        traces: SEED_TRACES,
        settlements: SEED_SETTLEMENTS,
        micropayments: SEED_MICROPAYMENTS,
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (
      Array.isArray(parsed.agents) &&
      Array.isArray(parsed.mcpServers) &&
      Array.isArray(parsed.tasks) &&
      Array.isArray(parsed.traces) &&
      Array.isArray(parsed.settlements) &&
      Array.isArray(parsed.micropayments)
    ) {
      return parsed as PersistedState;
    }
  } catch {
    // Fallback to deterministic seed data on storage error
  }
  return {
    agents: SEED_AGENTS,
    mcpServers: SEED_MCP_SERVERS,
    tasks: SEED_TASKS,
    traces: SEED_TRACES,
    settlements: SEED_SETTLEMENTS,
    micropayments: SEED_MICROPAYMENTS,
  };
}

const NAV_ITEMS: { id: WorkspaceTab; label: string; breadcrumb: string; icon: typeof Waypoints }[] =
  [
    { id: 'dispatch', label: 'Dispatch', breadcrumb: 'Live Dispatch', icon: Waypoints },
    { id: 'marketplace', label: 'Marketplace', breadcrumb: 'Agent Fleet', icon: Bot },
    { id: 'a2a-deploy', label: 'A2A Servers', breadcrumb: 'Google AI Studio A2A Servers', icon: Terminal },
    { id: 'mcp', label: 'MCP Registry', breadcrumb: 'MCP Servers', icon: Server },
    { id: 'trace', label: 'Protocol Trace', breadcrumb: 'Protocol Wire Log', icon: Activity },
    { id: 'settlements', label: 'Settlements', breadcrumb: 'Settlements & 402 Rails', icon: Receipt },
    {
      id: 'profitability',
      label: 'Agent Profitability',
      breadcrumb: 'Agent Profitability',
      icon: BarChart3,
    },
    {
      id: 'performance',
      label: 'Task Performance Metrics',
      breadcrumb: 'Task Performance Metrics',
      icon: Gauge,
    },
    { id: 'compliance', label: 'Compliance Audit', breadcrumb: 'Compliance Audit', icon: ShieldCheck },
  ];

export default function App() {
  const {
    loading: authLoading,
    session,
    upgradeRequest,
    signInWithGoogleBusiness,
    signOutBusiness,
    getIdToken,
    submitProductionUpgrade,
    verifyProductionUpgradeCode,
  } = useBusinessAuth();
  const [state, setState] = useState<PersistedState>(loadInitialState);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dispatch');
  const [selectedTaskId, setSelectedTaskId] = useState<string>(
    () => state.tasks[0]?.id ?? 'dsp-9042',
  );
  const [inspectedAgentId, setInspectedAgentId] = useState<string | null>(null);
  const [selectedMcpId, setSelectedMcpId] = useState<string>(
    () => state.mcpServers[0]?.id ?? 'mcp-sec-edgar',
  );
  const [traceTaskFilter, setTraceTaskFilter] = useState<string>('all');
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [requestInitialVertical, setRequestInitialVertical] =
    useState<AgentVertical>('Compliance & Audit');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [stripeConfig, setStripeConfig] = useState<StripeGatewayConfig | null>(null);
  const [loadingStripeConfig, setLoadingStripeConfig] = useState(false);
  const [gatewayNotice, setGatewayNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }, [state]);

  useEffect(() => {
    if (!session || session.accessTier === 'sandbox') {
      setStripeConfig(null);
      setLoadingStripeConfig(false);
      return;
    }
    let cancelled = false;
    setLoadingStripeConfig(true);
    (async () => {
      try {
        const token = await getIdToken();
        if (!token || cancelled) return;
        const res = await fetchStripeGatewayConfig(token);
        if (!cancelled && res.ok) {
          setStripeConfig(res.data);
        }
      } finally {
        if (!cancelled) setLoadingStripeConfig(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, getIdToken]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="font-display text-lg font-bold text-slate-900">Relay</p>
          <p className="text-xs text-slate-500">Verifying Google Workspace business session...</p>
        </div>
      </div>
    );
  }

  if (!session) {
    return <BusinessAuthGate />;
  }

  const isSandbox = session.accessTier === 'sandbox';
  const pendingApprovals = state.tasks.filter((t) => t.state === 'input-required').length;

  const handleDispatchAgent = async (request: DispatchRequestInput, quote: CandidateQuote) => {
    const nowIso = new Date().toISOString();
    const nextNum = 9043 + state.tasks.length;
    const taskId = `dsp-${nextNum}`;
    const split = calculateEscrowSplit(quote.quotedTotalUsd);
    const primaryMcp =
      state.mcpServers.find((s) => s.id === request.requiredMcpServerIds[0]) ??
      state.mcpServers[0];

    // Authorize escrow hold via server-side Stripe PaymentIntent API (production tier only)
    let stripePaymentIntentId: string | undefined;
    let stripePaymentStatus: DispatchTask['stripePaymentStatus'] = 'unconfigured';
    if (isSandbox) {
      setGatewayNotice(
        `Sandbox dispatch ${taskId} started locally. Live Stripe escrow authorization requires a Production upgrade.`,
      );
    } else {
      const idToken = await getIdToken();
      if (idToken) {
        const intentRes = await createStripeEscrowIntent(idToken, {
          taskId,
          agentId: quote.agent.id,
          agentName: quote.agent.name,
          provider: quote.agent.provider,
          vertical: request.vertical,
          amountUsd: split.grossUsd,
        });
        if (intentRes.ok) {
          stripePaymentIntentId = intentRes.data.paymentIntentId;
          stripePaymentStatus = intentRes.data.status;
          setGatewayNotice(
            `Stripe escrow authorized (${intentRes.data.paymentIntentId}) for $${split.grossUsd.toFixed(2)}.`,
          );
        } else {
          setGatewayNotice(intentRes.error.error);
        }
      }
    }

    const newTask: DispatchTask = {
      id: taskId,
      title: request.title.trim(),
      objective: request.objective.trim(),
      vertical: request.vertical,
      state: 'working',
      slaTier: request.slaTier,
      primaryAgentId: quote.agent.id,
      primaryAgentName: quote.agent.name,
      delegatedAgentIds: [],
      mcpServerIds:
        request.requiredMcpServerIds.length > 0
          ? request.requiredMcpServerIds
          : [primaryMcp.id],
      createdAt: nowIso,
      updatedAt: nowIso,
      surgeMultiplier: quote.surgeMultiplier,
      escrowUsd: split.grossUsd,
      platformFeeUsd: split.platformFeeUsd,
      providerPayoutUsd: split.providerPayoutUsd,
      progressPct: 32,
      slaMet: quote.agent.slaCompliancePct >= 95,
      responseLatencyMs: primaryMcp.latencyMs,
      slaCompliancePct: quote.agent.slaCompliancePct,
      stripePaymentIntentId,
      stripePaymentStatus,
      hitlGate: request.requireHumanApproval
        ? {
            id: `gate-${nextNum}`,
            requestedAt: nowIso,
            mcpServerSlug: primaryMcp.slug,
            toolName: primaryMcp.tools[primaryMcp.tools.length - 1]?.name ?? 'execute_action',
            summary: `Proposed write invocation on ${primaryMcp.slug} for "${request.title.trim()}".`,
            riskLevel: 'high',
            payload: {
              task_id: taskId,
              vertical: request.vertical,
              escrow_cap_usd: split.grossUsd,
              approved_scope: request.requiredCompliance,
            },
          }
        : undefined,
    };

    const newTraces: ProtocolTraceEvent[] = [
      {
        id: `trc-${nextNum}-card`,
        taskId,
        timestamp: nowIso,
        protocol: 'A2A',
        direction: 'outbound',
        method: 'GET /.well-known/agent.json',
        source: 'relay-orchestrator',
        target: quote.agent.name,
        statusCode: 'OK',
        durationMs: 34,
        payload: {
          discoveryUrl: `${quote.agent.endpointUrl}/.well-known/agent.json`,
          protocolVersion: quote.agent.agentCard.protocolVersion,
          matchScore: quote.matchScore,
        },
      },
      {
        id: `trc-${nextNum}-send`,
        taskId,
        timestamp: nowIso,
        protocol: 'A2A',
        direction: 'outbound',
        method: 'tasks/sendSubscribe',
        source: 'relay-orchestrator',
        target: quote.agent.name,
        statusCode: 'OK',
        durationMs: 68,
        payload: {
          jsonrpc: '2.0',
          id: `rpc-${nextNum}`,
          method: 'tasks/sendSubscribe',
          params: {
            id: taskId,
            slaTier: request.slaTier,
            escrowLockedUsd: split.grossUsd,
            surgeMultiplier: quote.surgeMultiplier,
          },
        },
      },
      {
        id: `trc-${nextNum}-mcp`,
        taskId,
        timestamp: nowIso,
        protocol: 'MCP',
        direction: 'outbound',
        method: 'tools/list',
        source: quote.agent.name,
        target: primaryMcp.slug,
        statusCode: 'OK',
        durationMs: primaryMcp.latencyMs,
        payload: {
          jsonrpc: '2.0',
          method: 'tools/list',
          params: { scope: taskId },
        },
      },
    ];

    const newSettlement: SettlementRecord = {
      id: `stl-${taskId}`,
      taskId,
      taskTitle: newTask.title,
      agentName: quote.agent.name,
      provider: quote.agent.provider,
      vertical: request.vertical,
      settledAt: nowIso,
      status: 'locked',
      grossUsd: split.grossUsd,
      platformFeeUsd: split.platformFeeUsd,
      providerPayoutUsd: split.providerPayoutUsd,
      slaVerified: false,
      stripePaymentIntentId,
      stripePaymentStatus,
    };

    setState((prev) => ({
      ...prev,
      tasks: [newTask, ...prev.tasks],
      traces: [...prev.traces, ...newTraces],
      settlements: [newSettlement, ...prev.settlements],
      agents: prev.agents.map((a) =>
        a.id === quote.agent.id
          ? {
              ...a,
              activeJobs: Math.min(a.maxConcurrency, a.activeJobs + 1),
              availability:
                a.activeJobs + 1 >= Math.ceil(a.maxConcurrency * 0.75) ? 'busy' : 'online',
            }
          : a,
      ),
    }));
    setSelectedTaskId(taskId);
    setActiveTab('dispatch');

    // Persist dispatch + escrow record atomically to organization Firestore workspace (production tier only)
    if (!isSandbox) {
      void persistDispatchAndEscrow(session, newTask, quote.agent.provider).catch((err) => {
        console.error('Firestore dispatch persistence error:', err);
      });
    }
  };

  const applyTaskTransition = (
    taskId: string,
    action: 'advance' | 'approve-hitl' | 'reject-hitl' | 'cancel',
  ) => {
    const nowIso = new Date().toISOString();
    setState((prev) => {
      const target = prev.tasks.find((t) => t.id === taskId);
      if (!target) return prev;
      const primaryMcpSlug =
        prev.mcpServers.find((s) => s.id === target.mcpServerIds[0])?.slug ??
        'mcp-postgres-readonly';

      const result = advanceTaskLifecycle(target, action, nowIso, primaryMcpSlug);
      const taskFinished =
        (result.task.state === 'completed' || result.task.state === 'canceled') &&
        target.state !== 'completed' &&
        target.state !== 'canceled';

      const updatedSettlements = result.settlementUpdate
        ? prev.settlements.some((s) => s.taskId === taskId)
          ? prev.settlements.map((s) =>
              s.taskId === taskId
                ? { ...result.settlementUpdate!, provider: s.provider }
                : s,
            )
          : [result.settlementUpdate, ...prev.settlements]
        : prev.settlements;

      const updatedAgents: AgentListing[] = taskFinished
        ? prev.agents.map((a): AgentListing => {
            if (a.id !== target.primaryAgentId) return a;
            const nextActive = Math.max(0, a.activeJobs - 1);
            return {
              ...a,
              activeJobs: nextActive,
              completedDispatches:
                result.task.state === 'completed'
                  ? a.completedDispatches + 1
                  : a.completedDispatches,
              availability:
                a.availability === 'offline'
                  ? 'offline'
                  : nextActive >= Math.ceil(a.maxConcurrency * 0.75)
                    ? 'busy'
                    : 'online',
            };
          })
        : prev.agents;

      return {
        ...prev,
        tasks: prev.tasks.map((t) => (t.id === taskId ? result.task : t)),
        traces: [...prev.traces, ...result.newTraces],
        settlements: updatedSettlements,
        agents: updatedAgents,
      };
    });
    const currentTarget = state.tasks.find((t) => t.id === taskId);
    if (currentTarget) {
      const nextPrimaryMcp =
        state.mcpServers.find((s) => s.id === currentTarget.mcpServerIds[0])?.slug ??
        'mcp-postgres-readonly';
      const preview = advanceTaskLifecycle(currentTarget, action, nowIso, nextPrimaryMcp);
      let nextStripeStatus = currentTarget.stripePaymentStatus ?? 'unconfigured';

      if (!isSandbox) {
        if (currentTarget.stripePaymentIntentId) {
          void (async () => {
            const token = await getIdToken();
            if (!token) return;
            if (preview.task.state === 'completed') {
              const cap = await captureStripeEscrowIntent(
                token,
                currentTarget.stripePaymentIntentId!,
              );
              if (cap.ok) {
                nextStripeStatus = 'succeeded';
                setGatewayNotice(`Stripe escrow captured (${cap.data.paymentIntentId}).`);
              } else {
                setGatewayNotice(cap.error.error);
              }
            } else if (preview.task.state === 'canceled') {
              const canc = await cancelStripeEscrowIntent(
                token,
                currentTarget.stripePaymentIntentId!,
              );
              if (canc.ok) {
                nextStripeStatus = 'canceled';
                setGatewayNotice(`Stripe escrow voided (${canc.data.paymentIntentId}).`);
              } else {
                setGatewayNotice(canc.error.error);
              }
            }
            await updatePersistedDispatchState(session, taskId, {
              state: preview.task.state,
              progressPct: preview.task.progressPct,
              stripePaymentStatus: nextStripeStatus,
            });
          })();
        } else {
          void updatePersistedDispatchState(session, taskId, {
            state: preview.task.state,
            progressPct: preview.task.progressPct,
            stripePaymentStatus: nextStripeStatus,
          });
        }
      }
    }
  };

  const handleCreateCheckoutSession = async (amountUsd: number, label: string) => {
    if (isSandbox) {
      setUpgradeModalOpen(true);
      return {
        ok: false,
        error:
          'Stripe Checkout escrow funding requires Production Access. Request an upgrade with a verified business email.',
      };
    }
    const token = await getIdToken();
    if (!token) return { ok: false, error: 'Authentication session expired. Please sign in again.' };
    const res = await createStripeCheckoutSession(token, { amountUsd, label });
    if (!res.ok) {
      return { ok: false, error: res.error.error };
    }
    return { ok: true, url: res.data.url };
  };

  const handleSetupProviderPayouts = async (agent: AgentListing) => {
    if (isSandbox) {
      setUpgradeModalOpen(true);
      return {
        ok: false,
        error:
          'Stripe Connect provider payouts require Production Access. Request an upgrade with a verified business email.',
      };
    }
    const token = await getIdToken();
    if (!token) return { ok: false, error: 'Authentication session expired. Please sign in again.' };
    const res = await createStripeConnectOnboarding(token, {
      agentId: agent.id,
      agentName: agent.name,
      provider: agent.provider,
    });
    if (!res.ok) {
      return { ok: false, error: res.error.error };
    }
    setState((prev) => ({
      ...prev,
      agents: prev.agents.map((a) =>
        a.id === agent.id ? { ...a, stripeConnectAccountId: res.data.accountId } : a,
      ),
    }));
    return {
      ok: true,
      accountId: res.data.accountId,
      onboardingUrl: res.data.onboardingUrl,
    };
  };

  const handleRateTask = (taskId: string, rating: number) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, ratingGiven: rating } : t)),
    }));
  };

  const handleToggleAgentAvailability = (agentId: string) => {
    setState((prev) => ({
      ...prev,
      agents: prev.agents.map((a) => {
        if (a.id !== agentId) return a;
        if (a.availability === 'offline') {
          return {
            ...a,
            availability: a.activeJobs >= Math.ceil(a.maxConcurrency * 0.75) ? 'busy' : 'online',
          };
        }
        return { ...a, availability: 'offline' };
      }),
    }));
  };

  const handleRegisterAgent = (input: AgentRegistrationInput) => {
    const slugId = `agt-${input.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 24)}-${Date.now().toString().slice(-3)}`;

    const baseRate = Number(input.baseTaskRateUsd);
    const maxConc = Number(input.maxConcurrency);
    const defaultPayPerCall: AgentPayPerCallConfig = {
      enabled: true,
      supportedProtocols: ['MPP', 'x402'],
      preferredProtocol: 'MPP',
      perCallRateUsd: 0.025,
      mppRail: 'stripe-tempo-usdc',
      x402Network: 'eip155:8453',
      maxAutonomousCallUsd: 0.25,
      dailySpendCapUsd: 15,
      payToAddress: `0x${slugId.replace(/[^a-f0-9]/gi, '').padEnd(40, '7').slice(0, 40)}`,
    };

    const newAgent: AgentListing = {
      id: slugId,
      name: input.name.trim(),
      provider: input.provider.trim(),
      vertical: input.vertical,
      summary:
        input.summary.trim() ||
        `Specialist ${input.vertical} agent registered over A2A 0.2.5.`,
      availability: 'online',
      endpointUrl: input.endpointUrl.trim(),
      baseTaskRateUsd: baseRate,
      estimatedComputeUsd: Math.max(8, Math.round(baseRate * 0.22)),
      avgLatencySec: 26,
      slaCompliancePct: 99.0,
      completedDispatches: 0,
      rating: 4.9,
      activeJobs: 0,
      maxConcurrency: maxConc,
      compliance: input.compliance.length > 0 ? input.compliance : ['SOC2-Type2'],
      supportedMcpServerIds: input.supportedMcpServerIds,
      payPerCall: defaultPayPerCall,
      agentCard: {
        protocolVersion: '0.2.5',
        name: input.name.trim(),
        description:
          input.summary.trim() || `Enterprise ${input.vertical} autonomous agent.`,
        url: input.endpointUrl.trim(),
        provider: {
          organization: input.provider.trim(),
          url: input.endpointUrl.trim(),
        },
        version: '1.0.0',
        capabilities: {
          streaming: true,
          pushNotifications: true,
          stateTransitionHistory: true,
        },
        authentication: { schemes: ['OAuth2', 'mTLS'] },
        paymentProtocols: {
          mpp: {
            enabled: true,
            realm: 'relay.enterprise.ai',
            methods: ['tempo', 'stripe'],
            perCallRateUsd: defaultPayPerCall.perCallRateUsd,
          },
          x402: {
            enabled: true,
            version: 2,
            network: defaultPayPerCall.x402Network,
            asset: 'USDC',
            payTo: defaultPayPerCall.payToAddress,
            perCallRateUsd: defaultPayPerCall.perCallRateUsd,
          },
        },
        defaultInputModes: ['application/json'],
        defaultOutputModes: ['application/json'],
        skills: [
          {
            id: input.skillName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            name: input.skillName.trim(),
            description:
              input.skillDescription.trim() ||
              `Executes ${input.skillName.trim()} workflows over MCP.`,
            tags: [input.vertical.toLowerCase()],
            inputModes: ['application/json'],
            outputModes: ['application/json'],
          },
        ],
      },
    };

    setState((prev) => ({
      ...prev,
      agents: [newAgent, ...prev.agents],
    }));
  };

  const handleUpdateAgentPayPerCall = (agentId: string, nextConfig: AgentPayPerCallConfig) => {
    setState((prev) => ({
      ...prev,
      agents: prev.agents.map((agent) => {
        if (agent.id !== agentId) return agent;
        return {
          ...agent,
          payPerCall: nextConfig,
          agentCard: {
            ...agent.agentCard,
            paymentProtocols: {
              mpp: {
                enabled: nextConfig.enabled && nextConfig.supportedProtocols.includes('MPP'),
                realm: 'relay.enterprise.ai',
                methods: ['tempo', 'stripe'],
                perCallRateUsd: nextConfig.perCallRateUsd,
              },
              x402: {
                enabled: nextConfig.enabled && nextConfig.supportedProtocols.includes('x402'),
                version: 2,
                network: nextConfig.x402Network,
                asset: 'USDC',
                payTo: nextConfig.payToAddress,
                perCallRateUsd: nextConfig.perCallRateUsd,
              },
            },
          },
        };
      }),
    }));
  };

  const handleExecutePayPerCall = async (params: PayPerCallInvokeParams) => {
    const agent = state.agents.find((a) => a.id === params.agentId);
    const server = state.mcpServers.find((s) => s.id === params.mcpServerId);
    if (!agent || !server) {
      return { ok: false, error: 'Selected agent or MCP server was not found.', code: 'NOT_FOUND' };
    }

    const token = await getIdToken();
    if (!token) {
      return {
        ok: false,
        error: 'Authentication session expired. Please sign in again.',
        code: 'AUTH_EXPIRED',
      };
    }

    const spentTodayUsd = state.micropayments
      .filter((m) => m.agentId === agent.id && m.status === 'settled')
      .reduce((sum, m) => sum + m.amountUsd, 0);

    const res = await executePayPerCallInvocation({
      idToken: token,
      agent,
      server,
      toolName: params.toolName,
      protocol: params.protocol,
      amountUsd: params.amountUsd,
      spentTodayUsd,
      mppRail: params.mppRail,
      x402Network: params.x402Network,
    });

    if (!res.ok) {
      return { ok: false, error: res.error, code: res.code };
    }

    setState((prev) => ({
      ...prev,
      micropayments: [res.receipt, ...prev.micropayments],
      traces: [...prev.traces, ...res.traces],
      mcpServers: prev.mcpServers.map((s) =>
        s.id === server.id ? { ...s, callsToday: s.callsToday + 1 } : s,
      ),
    }));

    setGatewayNotice(
      `HTTP 402 settled ${res.receipt.protocol} call ($${res.receipt.amountUsd.toFixed(4)}) for ${agent.name} → ${server.slug}/${params.toolName}.`,
    );

    if (!isSandbox) {
      void persistMicropaymentReceipt(session, res.receipt).catch((err) => {
        console.error('Firestore micropayment receipt persistence error:', err);
      });
    }

    return { ok: true, receipt: res.receipt };
  };

  const handleSpinUpAgentInstance = (agentId: string) => {
    const target = state.agents.find((a) => a.id === agentId);
    if (!target) return;
    const nextConcurrency = target.maxConcurrency + 1;
    setState((prev) => ({
      ...prev,
      agents: prev.agents.map((a) =>
        a.id === agentId
          ? {
              ...a,
              availability: 'online',
              maxConcurrency: a.maxConcurrency + 1,
            }
          : a,
      ),
    }));
    setGatewayNotice(
      `Provisioned +1 parallel instance for ${target.name} (${nextConcurrency} concurrent slots online).`,
    );
  };

  const handleToggleMcpStatus = (serverId: string) => {
    setState((prev) => ({
      ...prev,
      mcpServers: prev.mcpServers.map((s) =>
        s.id === serverId
          ? { ...s, status: s.status === 'connected' ? 'disconnected' : 'connected' }
          : s,
      ),
    }));
  };

  const handleProbeMcpServer = (serverId: string) => {
    const srv = state.mcpServers.find((s) => s.id === serverId);
    if (!srv) return;
    const nowIso = new Date().toISOString();
    const probeEvent: ProtocolTraceEvent = {
      id: `trc-probe-${Date.now().toString().slice(-5)}`,
      taskId: 'system-probe',
      timestamp: nowIso,
      protocol: 'MCP',
      direction: 'outbound',
      method: 'tools/list',
      source: 'relay-orchestrator',
      target: srv.slug,
      statusCode: 'OK',
      durationMs: srv.latencyMs,
      payload: {
        jsonrpc: '2.0',
        method: 'tools/list',
        result: { tools: srv.tools.map((t) => t.name) },
      },
    };
    setState((prev) => ({
      ...prev,
      mcpServers: prev.mcpServers.map((s) =>
        s.id === serverId ? { ...s, callsToday: s.callsToday + 1 } : s,
      ),
      traces: [...prev.traces, probeEvent],
    }));
  };

  const currentNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar Navigation (252px) */}
      <aside
        aria-label="Primary workspace navigation"
        className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen"
      >
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Relay
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'dispatch' && pendingApprovals > 0 && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      active ? 'text-amber-300' : 'text-amber-700'
                    }`}
                  >
                    {pendingApprovals}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="px-4 py-4 border-t border-slate-200 space-y-3 text-xs">
          <div className="min-w-0">
            <p className="font-semibold text-slate-900 truncate">{session.displayName}</p>
            <p className="font-mono text-[11px] text-slate-500 truncate mt-0.5">{session.email}</p>
            {isSandbox ? (
              <p className="text-[11px] text-amber-700 font-medium mt-1 truncate">
                GitHub Sandbox · @{session.githubLogin ?? session.displayName}
              </p>
            ) : (
              <p className="text-[11px] text-emerald-700 font-medium mt-1 truncate">
                Verified Workspace · {session.domain}
              </p>
            )}
          </div>
          {isSandbox && (
            <button
              type="button"
              onClick={() => setUpgradeModalOpen(true)}
              data-testid="sidebar-request-upgrade-btn"
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
            >
              <span>Request Production</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => void signOutBusiness()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[80vw] bg-white border-r border-slate-200 h-full flex flex-col z-50">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="font-display text-lg font-bold tracking-tight text-slate-900">
                Relay
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-slate-500 hover:text-slate-900 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 text-sm font-medium rounded-md transition-colors ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'dispatch' && pendingApprovals > 0 && (
                      <span className="text-xs font-mono tabular-nums">{pendingApprovals}</span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="px-4 py-4 border-t border-slate-200 space-y-2.5 text-xs">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900 truncate">{session.displayName}</p>
                <p className="font-mono text-[11px] text-slate-500 truncate">{session.email}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  void signOutBusiness();
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="h-14 lg:h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="lg:hidden font-display font-bold text-slate-900 whitespace-nowrap">
                Relay
              </span>
              <span className="lg:hidden text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="hidden lg:inline text-slate-500 whitespace-nowrap">Relay</span>
              <span className="hidden lg:inline text-slate-300" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-slate-900 truncate">
                {currentNav.breadcrumb}
              </h1>
            </div>
          </div>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => {
                setRequestInitialVertical('Compliance & Audit');
                setRequestModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Request Agent
            </button>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {isSandbox && (
            <div
              data-testid="developer-sandbox-banner"
              className="mb-5 px-4 py-3 bg-amber-50/80 border border-amber-200 rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs"
            >
              <div className="min-w-0">
                <p className="font-semibold text-amber-950">
                  Developer Sandbox Environment (@{session.githubLogin ?? session.displayName})
                </p>
                <p className="text-amber-900/80 mt-0.5">
                  {upgradeRequest?.status === 'business_email_verified'
                    ? `Business email ${upgradeRequest.businessEmail} verified. Sign in via Google Workspace to activate Production Access.`
                    : upgradeRequest?.status === 'pending_email_verification'
                      ? `Production upgrade pending verification for ${upgradeRequest.businessEmail}.`
                      : 'You can deploy and test Google AI Studio A2A servers here. Live Stripe billing and Firestore tenant persistence require a Production upgrade.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUpgradeModalOpen(true)}
                data-testid="banner-request-upgrade-btn"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
              >
                <span>
                  {upgradeRequest?.status === 'business_email_verified'
                    ? 'Activate Production Access'
                    : upgradeRequest?.status === 'pending_email_verification'
                      ? 'Complete Email Verification'
                      : 'Request Production Access'}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {gatewayNotice && (
            <div
              role="status"
              className="mb-5 px-4 py-3 bg-white border border-slate-200 rounded-lg flex items-center justify-between gap-4 text-xs text-slate-700"
            >
              <span>{gatewayNotice}</span>
              <button
                type="button"
                onClick={() => setGatewayNotice(null)}
                aria-label="Dismiss payment notice"
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {activeTab === 'dispatch' && (
            <DispatchView
              tasks={state.tasks}
              agents={state.agents}
              mcpServers={state.mcpServers}
              traces={state.traces}
              settlements={state.settlements}
              selectedTaskId={selectedTaskId}
              onSelectTask={setSelectedTaskId}
              onOpenRequestModal={() => setRequestModalOpen(true)}
              onAdvanceTask={(id) => applyTaskTransition(id, 'advance')}
              onApproveHitl={(id) => applyTaskTransition(id, 'approve-hitl')}
              onRejectHitl={(id) => applyTaskTransition(id, 'reject-hitl')}
              onCancelTask={(id) => applyTaskTransition(id, 'cancel')}
              onRateTask={handleRateTask}
              onViewFullTrace={(taskId) => {
                setTraceTaskFilter(taskId);
                setActiveTab('trace');
              }}
              onInspectAgent={(agentId) => {
                setInspectedAgentId(agentId);
                setActiveTab('marketplace');
              }}
              onInspectMcp={(serverId) => {
                setSelectedMcpId(serverId);
                setActiveTab('mcp');
              }}
              onSpinUpAgentInstance={handleSpinUpAgentInstance}
            />
          )}

          {activeTab === 'marketplace' && (
            <MarketplaceView
              agents={state.agents}
              mcpServers={state.mcpServers}
              inspectedAgentId={inspectedAgentId}
              onInspectAgent={setInspectedAgentId}
              onToggleAvailability={handleToggleAgentAvailability}
              onRegisterAgent={handleRegisterAgent}
              onHireVertical={(vertical) => {
                setRequestInitialVertical(vertical);
                setRequestModalOpen(true);
              }}
              onSetupProviderPayouts={handleSetupProviderPayouts}
              onUpdateAgentPayPerCall={handleUpdateAgentPayPerCall}
            />
          )}

          {activeTab === 'a2a-deploy' && (
            <A2ADeploymentsView
              session={session}
              mcpServers={state.mcpServers}
              getIdToken={getIdToken}
              onPublishToMarketplace={(input) => {
                handleRegisterAgent(input);
                setGatewayNotice(
                  `Deployed Google AI Studio A2A server "${input.name}" and registered it in the Marketplace Fleet.`,
                );
              }}
            />
          )}

          {activeTab === 'mcp' && (
            <McpRegistryView
              servers={state.mcpServers}
              agents={state.agents}
              selectedServerId={selectedMcpId}
              onSelectServer={setSelectedMcpId}
              onToggleServerStatus={handleToggleMcpStatus}
              onProbeServer={handleProbeMcpServer}
              onExecutePayPerCall={handleExecutePayPerCall}
            />
          )}

          {activeTab === 'trace' && (
            <ProtocolTraceView
              traces={state.traces}
              tasks={state.tasks}
              initialTaskFilter={traceTaskFilter}
              onChangeTaskFilter={setTraceTaskFilter}
            />
          )}

          {activeTab === 'settlements' && (
            <SettlementsView
              settlements={state.settlements}
              agents={state.agents}
              mcpServers={state.mcpServers}
              micropayments={state.micropayments}
              stripeConfig={stripeConfig}
              loadingStripeConfig={loadingStripeConfig}
              organizationDomain={session.domain}
              onCreateCheckoutSession={handleCreateCheckoutSession}
              onExecutePayPerCall={handleExecutePayPerCall}
            />
          )}

          {activeTab === 'profitability' && (
            <AgentProfitabilityView
              agents={state.agents}
              settlements={state.settlements}
              tasks={state.tasks}
              micropayments={state.micropayments}
              onInspectAgent={(agentId) => {
                setInspectedAgentId(agentId);
                setActiveTab('marketplace');
              }}
              onDispatchVertical={(vertical) => {
                setRequestInitialVertical(vertical);
                setRequestModalOpen(true);
              }}
            />
          )}

          {activeTab === 'performance' && (
            <TaskPerformanceMetricsView
              tasks={state.tasks}
              settlements={state.settlements}
              agents={state.agents}
              onInspectAgent={(agentId) => {
                setInspectedAgentId(agentId);
                setActiveTab('marketplace');
              }}
              onDispatchVertical={(vertical) => {
                setRequestInitialVertical(vertical);
                setRequestModalOpen(true);
              }}
            />
          )}

          {activeTab === 'compliance' && (
            <ComplianceAuditView
              session={session}
              agents={state.agents}
              mcpServers={state.mcpServers}
              traces={state.traces}
              micropayments={state.micropayments}
              workspaceTasks={state.tasks}
              onOpenRequestModal={() => setRequestModalOpen(true)}
              disableLiveSubscription={isSandbox}
              initialRecords={
                isSandbox
                  ? state.tasks.map((t) => ({
                      id: t.id,
                      organizationDomain: session.domain,
                      createdByUid: session.uid,
                      title: t.title,
                      objective: t.objective,
                      vertical: t.vertical,
                      state: t.state,
                      slaTier: t.slaTier,
                      primaryAgentId: t.primaryAgentId,
                      primaryAgentName: t.primaryAgentName,
                      escrowUsd: t.escrowUsd,
                      platformFeeUsd: t.platformFeeUsd,
                      providerPayoutUsd: t.providerPayoutUsd,
                      progressPct: t.progressPct,
                      stripePaymentIntentId: t.stripePaymentIntentId ?? '',
                      stripePaymentStatus: t.stripePaymentStatus ?? 'unconfigured',
                      createdAt: t.createdAt,
                      updatedAt: t.updatedAt,
                    }))
                  : undefined
              }
            />
          )}
        </main>

        <LegalFooter variant="workspace" />
      </div>

      {/* Uber-like On-Demand Agent Request & Matching Modal */}
      <RequestDispatchModal
        open={requestModalOpen}
        agents={state.agents}
        mcpServers={state.mcpServers}
        initialVertical={requestInitialVertical}
        stripeConfigured={Boolean(stripeConfig?.configured)}
        onClose={() => setRequestModalOpen(false)}
        onDispatch={handleDispatchAgent}
      />

      {/* GitHub Developer Sandbox -> Production Upgrade Modal */}
      <SandboxUpgradeModal
        open={upgradeModalOpen}
        session={session}
        existingRequest={upgradeRequest}
        onClose={() => setUpgradeModalOpen(false)}
        onSubmitRequest={submitProductionUpgrade}
        onVerifyCode={verifyProductionUpgradeCode}
        onSwitchToGoogleWorkspace={async (domainHint) => {
          setUpgradeModalOpen(false);
          await signInWithGoogleBusiness(domainHint);
        }}
      />
    </div>
  );
}
