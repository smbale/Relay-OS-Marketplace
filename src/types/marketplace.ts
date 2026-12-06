export type AgentVertical =
  | 'Compliance & Audit'
  | 'FinOps & Treasury'
  | 'Legal & Contracts'
  | 'Supply Chain'
  | 'Clinical & Life Sciences';

export type ComplianceStandard = 'SOC2-Type2' | 'ISO-42001' | 'HIPAA' | 'Zero-Data-Retention';

export type AgentAvailability = 'online' | 'busy' | 'offline';

export type A2ATaskState =
  | 'submitted'
  | 'matched'
  | 'working'
  | 'input-required'
  | 'completed'
  | 'failed'
  | 'canceled';

export type SlaTier = 'standard' | 'priority' | 'mission-critical';

export type PayPerCallProtocol = 'MPP' | 'x402';

export type MppPaymentRail = 'stripe-tempo-usdc' | 'stripe-spt-usd' | 'lightning-btc';

export type X402Network = 'eip155:8453' | 'eip155:84532' | 'solana:mainnet';

export interface AgentPayPerCallConfig {
  enabled: boolean;
  preferredProtocol: PayPerCallProtocol;
  supportedProtocols: PayPerCallProtocol[];
  perCallRateUsd: number;
  mppRail: MppPaymentRail;
  x402Network: X402Network;
  payToAddress: string;
  maxAutonomousCallUsd: number;
  dailySpendCapUsd: number;
}

export interface MicropaymentHeaderTrace {
  challengeStatus: 402;
  challengeHeaderName: 'WWW-Authenticate' | 'PAYMENT-REQUIRED';
  challengeHeaderValue: string;
  credentialHeaderName: 'Authorization' | 'PAYMENT-SIGNATURE';
  credentialHeaderValue: string;
  receiptStatus: 200 | 402;
  receiptHeaderName: 'Payment-Receipt' | 'PAYMENT-RESPONSE';
  receiptHeaderValue: string;
}

export interface MicropaymentReceipt {
  id: string;
  protocol: PayPerCallProtocol;
  rail: string;
  network: string;
  agentId: string;
  agentName: string;
  provider: string;
  vertical: AgentVertical;
  mcpServerId: string;
  mcpServerSlug: string;
  toolName: string;
  amountUsd: number;
  atomicUnits: string;
  asset: 'USDC' | 'USD' | 'SAT';
  status: 'settled' | 'rejected';
  challengeId: string;
  transactionRef: string;
  latencyMs: number;
  timestamp: string;
  resultSummary?: string;
  headers: MicropaymentHeaderTrace;
}

export interface A2ASkill {
  id: string;
  name: string;
  description: string;
  tags: string[];
  inputModes: string[];
  outputModes: string[];
}

export interface A2AAgentCard {
  protocolVersion: string;
  name: string;
  description: string;
  url: string;
  provider: {
    organization: string;
    url: string;
  };
  version: string;
  capabilities: {
    streaming: boolean;
    pushNotifications: boolean;
    stateTransitionHistory: boolean;
  };
  authentication: {
    schemes: string[];
  };
  defaultInputModes: string[];
  defaultOutputModes: string[];
  skills: A2ASkill[];
  paymentProtocols?: {
    mpp?: {
      enabled: boolean;
      realm: string;
      methods: string[];
      perCallRateUsd: number;
    };
    x402?: {
      enabled: boolean;
      version: 2;
      network: X402Network;
      asset: 'USDC';
      payTo: string;
      perCallRateUsd: number;
    };
  };
}

export interface AgentListing {
  id: string;
  name: string;
  provider: string;
  vertical: AgentVertical;
  summary: string;
  availability: AgentAvailability;
  endpointUrl: string;
  baseTaskRateUsd: number;
  estimatedComputeUsd: number;
  avgLatencySec: number;
  slaCompliancePct: number;
  completedDispatches: number;
  rating: number;
  activeJobs: number;
  maxConcurrency: number;
  compliance: ComplianceStandard[];
  supportedMcpServerIds: string[];
  agentCard: A2AAgentCard;
  stripeConnectAccountId?: string;
  payPerCall: AgentPayPerCallConfig;
}

export interface McpToolSchema {
  name: string;
  description: string;
  parameters: string[];
  requiresApproval: boolean;
  callPriceUsd?: number;
  acceptedPaymentProtocols?: PayPerCallProtocol[];
}

export interface McpServer {
  id: string;
  name: string;
  slug: string;
  category: string;
  transport: 'streamable-http' | 'stdio';
  endpoint: string;
  authScheme: 'OAuth 2.1 + PKCE' | 'mTLS Client Cert' | 'Scoped Bearer';
  status: 'connected' | 'degraded' | 'disconnected';
  latencyMs: number;
  callsToday: number;
  rateLimitRpm: number;
  tools: McpToolSchema[];
}

export interface DispatchRequestInput {
  title: string;
  objective: string;
  vertical: AgentVertical;
  requiredMcpServerIds: string[];
  requiredCompliance: ComplianceStandard[];
  slaTier: SlaTier;
  maxBudgetUsd: number;
  requireHumanApproval: boolean;
}

export interface CandidateQuote {
  agent: AgentListing;
  matchScore: number;
  surgeMultiplier: number;
  quotedTotalUsd: number;
  estimatedDurationSec: number;
  missingMcpIds: string[];
  missingCompliance: ComplianceStandard[];
  eligible: boolean;
  ineligibleReason?: string;
}

export interface HitlGate {
  id: string;
  requestedAt: string;
  mcpServerSlug: string;
  toolName: string;
  summary: string;
  riskLevel: 'high' | 'medium';
  payload: Record<string, unknown>;
  decision?: 'approved' | 'rejected';
  decidedAt?: string;
}

export interface ProtocolTraceEvent {
  id: string;
  taskId: string;
  timestamp: string;
  protocol: 'A2A' | 'MCP' | 'MPP' | 'x402';
  direction: 'outbound' | 'inbound';
  method: string;
  source: string;
  target: string;
  statusCode: 'OK' | 'PENDING' | 'ACTION_REQUIRED' | 'PAYMENT_REQUIRED' | 'ERROR';
  durationMs: number;
  payload: Record<string, unknown>;
}

export interface DispatchTask {
  id: string;
  title: string;
  objective: string;
  vertical: AgentVertical;
  state: A2ATaskState;
  slaTier: SlaTier;
  primaryAgentId: string;
  primaryAgentName: string;
  delegatedAgentIds: string[];
  mcpServerIds: string[];
  createdAt: string;
  updatedAt: string;
  surgeMultiplier: number;
  escrowUsd: number;
  platformFeeUsd: number;
  providerPayoutUsd: number;
  progressPct: number;
  slaMet: boolean;
  responseLatencyMs?: number;
  slaCompliancePct?: number;
  outputSummary?: string;
  hitlGate?: HitlGate;
  ratingGiven?: number;
  stripePaymentIntentId?: string;
  stripePaymentStatus?:
    | 'unconfigured'
    | 'requires_payment_method'
    | 'requires_capture'
    | 'succeeded'
    | 'canceled';
}

export interface SettlementRecord {
  id: string;
  taskId: string;
  taskTitle: string;
  agentName: string;
  provider: string;
  vertical: AgentVertical;
  settledAt: string;
  status: 'locked' | 'settled' | 'refunded';
  grossUsd: number;
  platformFeeUsd: number;
  providerPayoutUsd: number;
  slaVerified: boolean;
  stripePaymentIntentId?: string;
  stripePaymentStatus?: string;
}

export interface AgentRegistrationInput {
  name: string;
  provider: string;
  vertical: AgentVertical;
  endpointUrl: string;
  summary: string;
  skillName: string;
  skillDescription: string;
  baseTaskRateUsd: string;
  maxConcurrency: string;
  compliance: ComplianceStandard[];
  supportedMcpServerIds: string[];
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}
