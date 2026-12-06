import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import {
  SAFE_A2A_SLUG_REGEX,
  buildStandardA2AAgentCard,
  extractA2ATaskPrompt,
  validateA2ADeploymentInput,
  validateA2AJsonRpcEnvelope,
  type A2ADeploymentInput,
  type A2ATaskRecord,
  type DeployedA2AAgentServer,
} from '../src/engine/a2aServer.ts';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const SEED_A2A_DEPLOYMENTS: DeployedA2AAgentServer[] = [
  {
    slug: 'veritas-soc2-a2a',
    name: 'Veritas SOC2 Control Reviewer',
    provider: 'Relay AI Studio Runtime',
    vertical: 'Compliance & Audit',
    description:
      'Google AI Studio agent deployed as a standardized A2A 0.2.5 server for SOC2 Type II evidence verification and control gap triage.',
    model: 'gemini-4-hydrogen',
    systemInstruction:
      'You are Veritas SOC2 Control Reviewer, an enterprise compliance AI agent operating over the standardized Agent-to-Agent (A2A 0.2.5) protocol. Provide concise, structured compliance assessments with explicit Pass/Warning/Gap findings and actionable remediation steps.',
    skillId: 'soc2-evidence-triage',
    skillName: 'SOC2 Evidence Triage',
    skillDescription:
      'Evaluates security audit artifacts, access logs, and policy attestations against SOC2 Trust Services Criteria.',
    skillTags: ['soc2', 'compliance', 'audit', 'a2a'],
    authScheme: 'OAuth2 + Bearer',
    streamingSupported: true,
    mcpServerIds: ['mcp-soc2-vault', 'mcp-github-audit'],
    createdBy: 'system@relay.enterprise',
    ownerOrgId: 'relay-system',
    environment: 'production',
    status: 'online',
    deployedAt: '2026-11-18T14:20:00.000Z',
    invocationCount: 14,
    lastInvokedAt: '2026-11-23T19:45:00.000Z',
    lastLatencyMs: 842,
  },
  {
    slug: 'ledgerhawk-finops-a2a',
    name: 'LedgerHawk FinOps Variance Agent',
    provider: 'Relay AI Studio Runtime',
    vertical: 'FinOps & Treasury',
    description:
      'Google AI Studio agent serving A2A JSON-RPC tasks/send requests for cloud spend anomaly detection and cost-center attribution.',
    model: 'gemini-4-hydrogen',
    systemInstruction:
      'You are LedgerHawk FinOps Variance Agent operating as an A2A 0.2.5 server. Analyze cloud infrastructure spend anomalies, quantify dollar impact, and recommend concrete right-sizing or commitment actions in concise bullet points.',
    skillId: 'cloud-spend-variance',
    skillName: 'Cloud Spend Variance Analysis',
    skillDescription:
      'Detects abnormal compute/storage burn rates and generates CFO-ready variance briefs.',
    skillTags: ['finops', 'cloud-spend', 'treasury', 'a2a'],
    authScheme: 'OAuth2 + Bearer',
    streamingSupported: true,
    mcpServerIds: ['mcp-snowflake-finops'],
    createdBy: 'system@relay.enterprise',
    ownerOrgId: 'relay-system',
    environment: 'production',
    status: 'online',
    deployedAt: '2026-11-20T09:15:00.000Z',
    invocationCount: 9,
    lastInvokedAt: '2026-11-23T18:10:00.000Z',
    lastLatencyMs: 765,
  },
];

const deploymentsBySlug = new Map<string, DeployedA2AAgentServer>(
  SEED_A2A_DEPLOYMENTS.map((d) => [d.slug, d]),
);
const taskHistoryById = new Map<string, { task: A2ATaskRecord; ownerOrgId: string }>();

export function listA2ADeployments(callerOrgId: string): DeployedA2AAgentServer[] {
  return Array.from(deploymentsBySlug.values())
    .filter((d) => d.ownerOrgId === 'relay-system' || d.ownerOrgId === callerOrgId)
    .sort((a, b) => Date.parse(b.deployedAt) - Date.parse(a.deployedAt));
}

export function getA2ADeploymentBySlug(slug: string): DeployedA2AAgentServer | null {
  if (!SAFE_A2A_SLUG_REGEX.test(slug)) return null;
  return deploymentsBySlug.get(slug) ?? null;
}

export function deployGoogleAiStudioA2AServer(
  input: Partial<A2ADeploymentInput>,
  caller: { email: string; orgId: string; accessTier: 'production' | 'sandbox' },
):
  | { ok: true; deployment: DeployedA2AAgentServer }
  | { ok: false; status: number; error: string; fieldErrors?: Record<string, string> } {
  const validation = validateA2ADeploymentInput(input);
  if (!validation.valid || !validation.normalized) {
    const firstErr = Object.values(validation.errors)[0] ?? 'Invalid A2A server deployment input.';
    return {
      ok: false,
      status: 400,
      error: firstErr,
      fieldErrors: validation.errors,
    };
  }

  const norm = validation.normalized;
  if (deploymentsBySlug.has(norm.slug)) {
    return {
      ok: false,
      status: 409,
      error: `An A2A server with slug "${norm.slug}" is already deployed. Choose a unique slug.`,
      fieldErrors: { slug: 'Slug is already deployed.' },
    };
  }

  const deployment: DeployedA2AAgentServer = {
    slug: norm.slug,
    name: norm.name,
    provider: norm.provider,
    vertical: norm.vertical,
    description: norm.description,
    model: norm.model,
    systemInstruction: norm.systemInstruction,
    skillId: norm.skillId,
    skillName: norm.skillName,
    skillDescription: norm.skillDescription,
    skillTags: norm.skillTags,
    authScheme: norm.authScheme,
    streamingSupported: norm.streamingSupported,
    mcpServerIds: norm.mcpServerIds,
    createdBy: caller.email,
    ownerOrgId: caller.orgId,
    environment: caller.accessTier,
    status: 'online',
    deployedAt: new Date().toISOString(),
    invocationCount: 0,
  };

  deploymentsBySlug.set(deployment.slug, deployment);
  return { ok: true, deployment };
}

export function deleteA2ADeployment(
  slug: string,
  callerOrgId: string,
): { ok: true } | { ok: false; status: number; error: string } {
  const existing = getA2ADeploymentBySlug(slug);
  if (!existing) {
    return { ok: false, status: 404, error: 'A2A server deployment not found.' };
  }
  if (existing.ownerOrgId === 'relay-system') {
    return {
      ok: false,
      status: 403,
      error: 'Built-in reference A2A servers cannot be deleted.',
    };
  }
  if (existing.ownerOrgId !== callerOrgId) {
    return {
      ok: false,
      status: 403,
      error: 'You do not have permission to delete an A2A server owned by another workspace.',
    };
  }
  deploymentsBySlug.delete(slug);
  return { ok: true };
}

export async function executeA2AJsonRpc(
  slug: string,
  body: unknown,
  baseOrigin: string,
  caller: { orgId: string; accessTier: 'production' | 'sandbox' },
): Promise<{ status: number; payload: Record<string, unknown> }> {
  const deployment = getA2ADeploymentBySlug(slug);
  if (!deployment) {
    return {
      status: 404,
      payload: {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32004, message: `A2A server "${slug}" not found.` },
      },
    };
  }

  if (deployment.ownerOrgId !== 'relay-system' && deployment.ownerOrgId !== caller.orgId) {
    return {
      status: 403,
      payload: {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32003, message: 'A2A server belongs to another workspace.' },
      },
    };
  }

  const envelope = validateA2AJsonRpcEnvelope(body);
  if (!envelope.valid) {
    return {
      status: 400,
      payload: {
        jsonrpc: '2.0',
        id: null,
        error: { code: envelope.code, message: envelope.message },
      },
    };
  }

  const rpcReq = envelope.request;

  if (rpcReq.method === 'agent/card') {
    return {
      status: 200,
      payload: {
        jsonrpc: '2.0',
        id: rpcReq.id,
        result: buildStandardA2AAgentCard(deployment, baseOrigin),
      },
    };
  }

  if (rpcReq.method === 'tasks/get') {
    const taskId = typeof rpcReq.params?.id === 'string' ? rpcReq.params.id.trim() : '';
    const record = taskHistoryById.get(taskId);
    if (!record || record.ownerOrgId !== caller.orgId || record.task.deploymentSlug !== slug) {
      return {
        status: 404,
        payload: {
          jsonrpc: '2.0',
          id: rpcReq.id,
          error: { code: -32001, message: `Task "${taskId}" not found.` },
        },
      };
    }
    return {
      status: 200,
      payload: { jsonrpc: '2.0', id: rpcReq.id, result: record.task },
    };
  }

  if (rpcReq.method === 'tasks/cancel') {
    const taskId = typeof rpcReq.params?.id === 'string' ? rpcReq.params.id.trim() : '';
    const record = taskHistoryById.get(taskId);
    if (!record || record.ownerOrgId !== caller.orgId || record.task.deploymentSlug !== slug) {
      return {
        status: 404,
        payload: {
          jsonrpc: '2.0',
          id: rpcReq.id,
          error: { code: -32001, message: `Task "${taskId}" not found.` },
        },
      };
    }
    record.task.status = {
      ...record.task.status,
      state: 'canceled',
      timestamp: new Date().toISOString(),
    };
    return {
      status: 200,
      payload: { jsonrpc: '2.0', id: rpcReq.id, result: record.task },
    };
  }

  // Method: tasks/send — invoke Google AI Studio Gemini model via server-side @google/genai SDK
  const prompt = extractA2ATaskPrompt(rpcReq.params);
  if (!prompt) {
    return {
      status: 400,
      payload: {
        jsonrpc: '2.0',
        id: rpcReq.id,
        error: {
          code: -32602,
          message:
            'Missing prompt text in params.message.parts[0].text (or params.prompt).',
        },
      },
    };
  }

  const ai = getGeminiClient();
  if (!ai) {
    return {
      status: 503,
      payload: {
        jsonrpc: '2.0',
        id: rpcReq.id,
        error: {
          code: -32010,
          message:
            'Gemini API key is not configured on the server. Configure GEMINI_API_KEY in Settings -> Secrets to invoke deployed Google AI Studio A2A agents.',
        },
      },
    };
  }

  const taskId =
    typeof rpcReq.params?.id === 'string' && rpcReq.params.id.trim().length > 0
      ? rpcReq.params.id.trim().slice(0, 64)
      : `a2a-task-${crypto.randomBytes(4).toString('hex')}`;

  const startedAt = Date.now();
  try {
    const response = await ai.models.generateContent({
      model: deployment.model,
      contents: prompt,
      config: {
        systemInstruction: deployment.systemInstruction,
      },
    });

    const latencyMs = Math.max(1, Date.now() - startedAt);
    const outputText = (response.text ?? '').trim();
    if (!outputText) {
      return {
        status: 502,
        payload: {
          jsonrpc: '2.0',
          id: rpcReq.id,
          error: {
            code: -32012,
            message: 'Gemini runtime returned an empty response for this A2A task.',
          },
        },
      };
    }

    const nowIso = new Date().toISOString();
    const taskRecord: A2ATaskRecord = {
      id: taskId,
      deploymentSlug: deployment.slug,
      sessionId:
        typeof rpcReq.params?.sessionId === 'string' ? rpcReq.params.sessionId.slice(0, 64) : undefined,
      status: {
        state: 'completed',
        timestamp: nowIso,
        message: {
          role: 'agent',
          parts: [{ type: 'text', text: outputText }],
        },
      },
      artifacts: [
        {
          name: `${deployment.skillId}-result`,
          mimeType: 'text/plain',
          parts: [{ type: 'text', text: outputText }],
        },
      ],
      metadata: {
        model: deployment.model,
        protocolVersion: '0.2.5',
        latencyMs,
        environment: caller.accessTier,
      },
    };

    taskHistoryById.set(taskId, { task: taskRecord, ownerOrgId: caller.orgId });
    deployment.invocationCount += 1;
    deployment.lastInvokedAt = nowIso;
    deployment.lastLatencyMs = latencyMs;

    return {
      status: 200,
      payload: {
        jsonrpc: '2.0',
        id: rpcReq.id,
        result: taskRecord,
      },
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Upstream Gemini invocation failed.';
    return {
      status: 502,
      payload: {
        jsonrpc: '2.0',
        id: rpcReq.id,
        error: {
          code: -32011,
          message: `Gemini A2A execution error: ${message}`,
        },
      },
    };
  }
}
