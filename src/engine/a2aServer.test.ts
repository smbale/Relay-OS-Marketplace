import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStandardA2AAgentCard,
  extractA2ATaskPrompt,
  slugifyA2AAgentName,
  validateA2ADeploymentInput,
  validateA2AJsonRpcEnvelope,
  type DeployedA2AAgentServer,
} from './a2aServer';

test('validateA2ADeploymentInput validates Google AI Studio Gemini A2A deployment payloads', () => {
  const bad = validateA2ADeploymentInput({
    name: 'A',
    model: 'gemini-1.5-pro',
    systemInstruction: 'too short',
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.name);
  assert.ok(bad.errors.model);
  assert.ok(bad.errors.systemInstruction);

  const good = validateA2ADeploymentInput({
    name: 'FinOps Anomaly Reviewer',
    slug: '',
    provider: 'Relay Labs',
    vertical: 'FinOps & Treasury',
    description: 'Detects multi-cloud cost anomalies and produces structured CFO triage memos.',
    model: 'gemini-4-hydrogen',
    systemInstruction:
      'You are an enterprise FinOps analyst agent operating over A2A 0.2.5. Return concise, structured remediation plans.',
    skillName: 'Cloud Spend Anomaly Triage',
    skillDescription: 'Analyzes cloud billing spikes and identifies owner cost centers.',
    skillTags: ['finops', 'cost-audit'],
    authScheme: 'OAuth2 + Bearer',
  });

  assert.equal(good.valid, true);
  assert.equal(good.normalized?.slug, 'finops-anomaly-reviewer');
  assert.equal(good.normalized?.model, 'gemini-4-hydrogen');
});

test('buildStandardA2AAgentCard outputs spec-compliant A2A 0.2.5 /.well-known/agent.json card', () => {
  const server: DeployedA2AAgentServer = {
    slug: 'soc2-evidence-a2a',
    name: 'SOC2 Evidence Copilot',
    provider: 'Kestrel Labs',
    vertical: 'Compliance & Audit',
    description: 'Audits SOC2 Type II evidence bundles and flags control gaps.',
    model: 'gemini-4-hydrogen',
    systemInstruction: 'You audit SOC2 controls with strict citation of gaps.',
    skillId: 'soc2-gap-check',
    skillName: 'SOC2 Gap Check',
    skillDescription: 'Inspects control artifacts for missing attestations.',
    skillTags: ['soc2', 'compliance'],
    authScheme: 'OAuth2 + Bearer',
    streamingSupported: true,
    mcpServerIds: ['mcp-soc2-vault'],
    createdBy: 'dev@acme.com',
    ownerOrgId: 'acme-com',
    environment: 'production',
    status: 'online',
    deployedAt: '2026-11-24T00:00:00.000Z',
    invocationCount: 0,
  };

  const card = buildStandardA2AAgentCard(server, 'https://relay.example.run.app/');
  assert.equal(card.protocolVersion, '0.2.5');
  assert.equal(card.url, 'https://relay.example.run.app/a2a/soc2-evidence-a2a');
  assert.equal(card.skills.length, 1);
  assert.equal(card.skills[0].id, 'soc2-gap-check');
});

test('validateA2AJsonRpcEnvelope and extractA2ATaskPrompt handle valid and invalid JSON-RPC payloads', () => {
  const invalid = validateA2AJsonRpcEnvelope({ jsonrpc: '1.0', id: 1, method: 'tasks/send' });
  assert.equal(invalid.valid, false);

  const unsupported = validateA2AJsonRpcEnvelope({
    jsonrpc: '2.0',
    id: '1',
    method: 'tasks/unknown',
  });
  assert.equal(unsupported.valid, false);

  const valid = validateA2AJsonRpcEnvelope({
    jsonrpc: '2.0',
    id: 'rpc-42',
    method: 'tasks/send',
    params: {
      message: {
        role: 'user',
        parts: [{ type: 'text', text: 'Summarize open Q4 compliance controls.' }],
      },
    },
  });
  assert.equal(valid.valid, true);
  if (valid.valid) {
    assert.equal(
      extractA2ATaskPrompt(valid.request.params),
      'Summarize open Q4 compliance controls.',
    );
  }
  assert.equal(slugifyA2AAgentName('  My A2A Agent #1! '), 'my-a2a-agent-1');
});
