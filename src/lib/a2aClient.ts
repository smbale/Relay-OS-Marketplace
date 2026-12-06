import type { A2AAgentCard } from '../types/marketplace';
import type {
  A2ADeploymentInput,
  A2ATaskRecord,
  DeployedA2AAgentServer,
} from '../engine/a2aServer';

export interface A2ADeploymentsListResponse {
  deployments: DeployedA2AAgentServer[];
  baseOrigin: string;
  geminiConfigured: boolean;
}

export interface A2ADeployResult {
  deployment: DeployedA2AAgentServer;
  agentCard: A2AAgentCard;
  baseOrigin: string;
}

export type A2AApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string>; status: number };

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function fetchA2ADeployments(
  token: string,
): Promise<A2AApiResult<A2ADeploymentsListResponse>> {
  try {
    const res = await fetch('/api/a2a/deployments', {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    const json = await parseJsonSafe(res);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: typeof json.error === 'string' ? json.error : 'Failed to load A2A deployments.',
      };
    }
    return {
      ok: true,
      data: {
        deployments: Array.isArray(json.deployments)
          ? (json.deployments as DeployedA2AAgentServer[])
          : [],
        baseOrigin:
          typeof json.baseOrigin === 'string' ? json.baseOrigin : window.location.origin,
        geminiConfigured: Boolean(json.geminiConfigured),
      },
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Unable to reach Relay A2A deployment service.',
    };
  }
}

export async function createA2ADeployment(
  token: string,
  input: A2ADeploymentInput,
): Promise<A2AApiResult<A2ADeployResult>> {
  try {
    const res = await fetch('/api/a2a/deployments', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(input),
    });
    const json = await parseJsonSafe(res);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: typeof json.error === 'string' ? json.error : 'Failed to deploy A2A server.',
        fieldErrors:
          json.fieldErrors && typeof json.fieldErrors === 'object'
            ? (json.fieldErrors as Record<string, string>)
            : undefined,
      };
    }
    return {
      ok: true,
      data: {
        deployment: json.deployment as DeployedA2AAgentServer,
        agentCard: json.agentCard as A2AAgentCard,
        baseOrigin:
          typeof json.baseOrigin === 'string' ? json.baseOrigin : window.location.origin,
      },
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Network error deploying Google AI Studio A2A server.',
    };
  }
}

export async function removeA2ADeployment(
  token: string,
  slug: string,
): Promise<A2AApiResult<{ slug: string }>> {
  try {
    const res = await fetch(`/api/a2a/deployments/${encodeURIComponent(slug)}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    const json = await parseJsonSafe(res);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: typeof json.error === 'string' ? json.error : 'Failed to delete A2A deployment.',
      };
    }
    return { ok: true, data: { slug } };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Network error removing A2A deployment.',
    };
  }
}

export async function fetchLiveA2AAgentCard(
  slug: string,
): Promise<A2AApiResult<A2AAgentCard>> {
  try {
    const res = await fetch(`/a2a/${encodeURIComponent(slug)}/.well-known/agent.json`);
    const json = await parseJsonSafe(res);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error:
          typeof json.error === 'string'
            ? json.error
            : `Failed to fetch Agent Card for "${slug}".`,
      };
    }
    return { ok: true, data: json as unknown as A2AAgentCard };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Network error fetching /.well-known/agent.json.',
    };
  }
}

export async function invokeA2ATaskSend(
  token: string,
  slug: string,
  prompt: string,
): Promise<
  A2AApiResult<{
    rpcRequest: Record<string, unknown>;
    rpcResponse: Record<string, unknown>;
    task: A2ATaskRecord;
  }>
> {
  const reqId = `rpc-${Date.now().toString(36)}`;
  const taskId = `a2a-${Date.now().toString(36)}`;
  const rpcRequest = {
    jsonrpc: '2.0',
    id: reqId,
    method: 'tasks/send',
    params: {
      id: taskId,
      message: {
        role: 'user',
        parts: [{ type: 'text', text: prompt }],
      },
    },
  };

  try {
    const res = await fetch(`/a2a/${encodeURIComponent(slug)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(rpcRequest),
    });
    const json = await parseJsonSafe(res);
    const rpcErr =
      json.error && typeof json.error === 'object'
        ? (json.error as { message?: string })
        : null;
    if (!res.ok || rpcErr) {
      return {
        ok: false,
        status: res.status,
        error:
          rpcErr?.message ??
          (typeof json.error === 'string' ? json.error : 'A2A JSON-RPC invocation failed.'),
      };
    }
    return {
      ok: true,
      data: {
        rpcRequest,
        rpcResponse: json,
        task: json.result as A2ATaskRecord,
      },
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Network error invoking A2A JSON-RPC endpoint.',
    };
  }
}
