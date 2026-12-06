import type { A2AAgentCard, AgentVertical } from '../types/marketplace.ts';

export const ALLOWED_A2A_GEMINI_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
] as const;

export type AllowedA2AGeminiModel = (typeof ALLOWED_A2A_GEMINI_MODELS)[number];

export type A2AAuthScheme = 'OAuth2 + Bearer' | 'mTLS Client Cert' | 'Scoped API Key';

export interface DeployedA2AAgentServer {
  slug: string;
  name: string;
  provider: string;
  vertical: AgentVertical;
  description: string;
  model: AllowedA2AGeminiModel;
  systemInstruction: string;
  skillId: string;
  skillName: string;
  skillDescription: string;
  skillTags: string[];
  authScheme: A2AAuthScheme;
  streamingSupported: boolean;
  mcpServerIds: string[];
  createdBy: string;
  ownerOrgId: string;
  environment: 'production' | 'sandbox';
  status: 'online' | 'paused';
  deployedAt: string;
  invocationCount: number;
  lastInvokedAt?: string;
  lastLatencyMs?: number;
}

export interface A2ADeploymentInput {
  name: string;
  slug: string;
  provider: string;
  vertical: AgentVertical;
  description: string;
  model: string;
  systemInstruction: string;
  skillName: string;
  skillDescription: string;
  skillTags: string[];
  authScheme: A2AAuthScheme;
  streamingSupported?: boolean;
  mcpServerIds?: string[];
}

export interface A2ADeploymentValidation {
  valid: boolean;
  errors: Record<string, string>;
  normalized?: {
    slug: string;
    name: string;
    provider: string;
    vertical: AgentVertical;
    description: string;
    model: AllowedA2AGeminiModel;
    systemInstruction: string;
    skillId: string;
    skillName: string;
    skillDescription: string;
    skillTags: string[];
    authScheme: A2AAuthScheme;
    streamingSupported: boolean;
    mcpServerIds: string[];
  };
}

export interface A2AJsonRpcRequest {
  jsonrpc: '2.0';
  id: string | number;
  method: 'agent/card' | 'tasks/send' | 'tasks/get' | 'tasks/cancel';
  params?: Record<string, unknown>;
}

export interface A2ATaskArtifact {
  name: string;
  mimeType: string;
  parts: Array<{ type: 'text'; text: string }>;
}

export interface A2ATaskRecord {
  id: string;
  deploymentSlug: string;
  sessionId?: string;
  status: {
    state: 'submitted' | 'working' | 'completed' | 'failed' | 'canceled';
    timestamp: string;
    message?: {
      role: 'agent';
      parts: Array<{ type: 'text'; text: string }>;
    };
  };
  artifacts: A2ATaskArtifact[];
  metadata: {
    model: AllowedA2AGeminiModel;
    protocolVersion: '0.2.5';
    latencyMs: number;
    environment: 'production' | 'sandbox';
  };
}

export const SAFE_A2A_SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/;

const ALLOWED_VERTICALS: readonly AgentVertical[] = [
  'Compliance & Audit',
  'FinOps & Treasury',
  'Legal & Contracts',
  'Supply Chain',
  'Clinical & Life Sciences',
];

const ALLOWED_AUTH_SCHEMES: readonly A2AAuthScheme[] = [
  'OAuth2 + Bearer',
  'mTLS Client Cert',
  'Scoped API Key',
];

export function slugifyA2AAgentName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function isAllowedGeminiModel(model: string): model is AllowedA2AGeminiModel {
  return (ALLOWED_A2A_GEMINI_MODELS as readonly string[]).includes(model);
}

export function validateA2ADeploymentInput(
  input: Partial<A2ADeploymentInput>,
): A2ADeploymentValidation {
  const errors: Record<string, string> = {};
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const rawSlug =
    typeof input.slug === 'string' && input.slug.trim().length > 0
      ? input.slug.trim().toLowerCase()
      : slugifyA2AAgentName(name);
  const provider = typeof input.provider === 'string' ? input.provider.trim() : '';
  const vertical = input.vertical;
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  const model = typeof input.model === 'string' ? input.model.trim() : 'gemini-4-hydrogen';
  const systemInstruction =
    typeof input.systemInstruction === 'string' ? input.systemInstruction.trim() : '';
  const skillName = typeof input.skillName === 'string' ? input.skillName.trim() : '';
  const skillDescription =
    typeof input.skillDescription === 'string' ? input.skillDescription.trim() : '';
  const authScheme = input.authScheme ?? 'OAuth2 + Bearer';

  if (name.length < 3 || name.length > 80) {
    errors.name = 'Agent server name must be 3–80 characters.';
  }
  if (!SAFE_A2A_SLUG_REGEX.test(rawSlug)) {
    errors.slug =
      'Slug must be 3–48 lowercase alphanumeric characters or hyphens (e.g. soc2-triage-a2a).';
  }
  if (provider.length < 2 || provider.length > 80) {
    errors.provider = 'Provider organization name must be 2–80 characters.';
  }
  if (!vertical || !ALLOWED_VERTICALS.includes(vertical)) {
    errors.vertical = 'Select a valid enterprise vertical.';
  }
  if (description.length < 10 || description.length > 400) {
    errors.description = 'Description must be 10–400 characters.';
  }
  if (!isAllowedGeminiModel(model)) {
    errors.model = `Model must be one of: ${ALLOWED_A2A_GEMINI_MODELS.join(', ')}.`;
  }
  if (systemInstruction.length < 15 || systemInstruction.length > 4000) {
    errors.systemInstruction =
      'Google AI Studio system instruction must be 15–4,000 characters.';
  }
  if (skillName.length < 3 || skillName.length > 80) {
    errors.skillName = 'Primary A2A skill name must be 3–80 characters.';
  }
  if (skillDescription.length < 10 || skillDescription.length > 300) {
    errors.skillDescription = 'Primary A2A skill description must be 10–300 characters.';
  }
  if (!ALLOWED_AUTH_SCHEMES.includes(authScheme)) {
    errors.authScheme = 'Select a supported A2A authentication scheme.';
  }

  if (Object.keys(errors).length > 0 || !vertical || !isAllowedGeminiModel(model)) {
    return { valid: false, errors };
  }

  const skillTags = Array.isArray(input.skillTags)
    ? input.skillTags
        .map((t) => String(t).trim().toLowerCase())
        .filter((t) => t.length >= 2 && t.length <= 32)
        .slice(0, 6)
    : [];

  const mcpServerIds = Array.isArray(input.mcpServerIds)
    ? input.mcpServerIds
        .map((id) => String(id).trim())
        .filter((id) => /^[a-zA-Z0-9_-]{2,64}$/.test(id))
        .slice(0, 8)
    : [];

  return {
    valid: true,
    errors: {},
    normalized: {
      slug: rawSlug,
      name,
      provider,
      vertical,
      description,
      model,
      systemInstruction,
      skillId: slugifyA2AAgentName(skillName) || 'primary-skill',
      skillName,
      skillDescription,
      skillTags: skillTags.length > 0 ? skillTags : [slugifyA2AAgentName(vertical), 'gemini', 'a2a'],
      authScheme,
      streamingSupported: Boolean(input.streamingSupported ?? true),
      mcpServerIds,
    },
  };
}

/**
 * Generates a spec-compliant A2A 0.2.5 Agent Card (/.well-known/agent.json)
 * for a deployed Google AI Studio Gemini agent server.
 */
export function buildStandardA2AAgentCard(
  deployment: DeployedA2AAgentServer,
  baseOrigin: string,
): A2AAgentCard {
  const cleanOrigin = baseOrigin.replace(/\/+$/, '');
  const endpointUrl = `${cleanOrigin}/a2a/${deployment.slug}`;
  return {
    protocolVersion: '0.2.5',
    name: deployment.name,
    description: deployment.description,
    url: endpointUrl,
    provider: {
      organization: deployment.provider,
      url: cleanOrigin,
    },
    version: '1.0.0',
    capabilities: {
      streaming: deployment.streamingSupported,
      pushNotifications: false,
      stateTransitionHistory: true,
    },
    authentication: {
      schemes: [deployment.authScheme],
    },
    defaultInputModes: ['text/plain', 'application/json'],
    defaultOutputModes: ['text/plain', 'application/json'],
    skills: [
      {
        id: deployment.skillId,
        name: deployment.skillName,
        description: deployment.skillDescription,
        tags: deployment.skillTags,
        inputModes: ['text/plain', 'application/json'],
        outputModes: ['text/plain', 'application/json'],
      },
    ],
  };
}

export function validateA2AJsonRpcEnvelope(
  body: unknown,
): { valid: true; request: A2AJsonRpcRequest } | { valid: false; code: number; message: string } {
  if (!body || typeof body !== 'object') {
    return { valid: false, code: -32600, message: 'Invalid JSON-RPC 2.0 request object.' };
  }
  const obj = body as Record<string, unknown>;
  if (obj.jsonrpc !== '2.0') {
    return { valid: false, code: -32600, message: 'Expected jsonrpc: "2.0".' };
  }
  const id = obj.id;
  if (typeof id !== 'string' && typeof id !== 'number') {
    return { valid: false, code: -32600, message: 'JSON-RPC id must be a string or number.' };
  }
  const method = obj.method;
  if (
    method !== 'agent/card' &&
    method !== 'tasks/send' &&
    method !== 'tasks/get' &&
    method !== 'tasks/cancel'
  ) {
    return {
      valid: false,
      code: -32601,
      message: `Unsupported A2A method "${String(method)}". Supported: agent/card, tasks/send, tasks/get, tasks/cancel.`,
    };
  }
  const params =
    obj.params && typeof obj.params === 'object'
      ? (obj.params as Record<string, unknown>)
      : undefined;

  return {
    valid: true,
    request: {
      jsonrpc: '2.0',
      id,
      method,
      params,
    },
  };
}

export function extractA2ATaskPrompt(params: Record<string, unknown> | undefined): string | null {
  if (!params) return null;
  const message = params.message as Record<string, unknown> | undefined;
  if (message && Array.isArray(message.parts)) {
    const texts = message.parts
      .map((part) => {
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text.trim();
        }
        return '';
      })
      .filter(Boolean);
    if (texts.length > 0) {
      return texts.join('\n').slice(0, 8000);
    }
  }
  if (typeof params.prompt === 'string' && params.prompt.trim().length > 0) {
    return params.prompt.trim().slice(0, 8000);
  }
  return null;
}

export function buildA2ACurlSnippets(
  deployment: DeployedA2AAgentServer,
  baseOrigin: string,
): { agentCardCurl: string; tasksSendCurl: string } {
  const cleanOrigin = baseOrigin.replace(/\/+$/, '');
  const cardUrl = `${cleanOrigin}/a2a/${deployment.slug}/.well-known/agent.json`;
  const rpcUrl = `${cleanOrigin}/a2a/${deployment.slug}`;

  const agentCardCurl = `curl -s "${cardUrl}" | jq .`;
  const tasksSendCurl = `curl -s -X POST "${rpcUrl}" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer <WORKSPACE_TOKEN>" \\
  -d '{
    "jsonrpc": "2.0",
    "id": "req-1",
    "method": "tasks/send",
    "params": {
      "id": "task-001",
      "message": {
        "role": "user",
        "parts": [{ "type": "text", "text": "Run a compliance readiness summary for Q4." }]
      }
    }
  }'`;

  return { agentCardCurl, tasksSendCurl };
}
