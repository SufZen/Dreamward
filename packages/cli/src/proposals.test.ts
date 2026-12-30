import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { DreamwardClient, type AgentDraft, type AgentDraftReceipt } from '@dreamward/client';
import { createDreamwardServer, toolAccess } from '@dreamward/mcp';
import type * as Shared from '../../shared/src/agent';
import { requireConfig } from './config';
import { runSetup } from './setup';

const config = { baseUrl: 'https://test.invalid', apiKey: 'dwp_private' };
const me = { user: null, key: { name: 'private', scope: 'propose' }, server: { version: '0.9.1', schema: 8 } };
const draft: AgentDraft = {
  kind: 'insight', title: 'Private title', text: 'Private note', sourceLabel: 'Sample reading', sourceRef: 'example_01', sourceDate: '2026-12-01',
};
const receipt = { id: 'draft-' + 'a'.repeat(64), received: true };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function connect() {
  const client = new DreamwardClient(config);
  const server = createDreamwardServer({ client, scope: 'propose', version: 'test' });
  const transport: Parameters<typeof server.connect>[0] = { start: async () => {}, close: async () => {}, send: async () => {} };
  await server.connect(transport);
  let id = 0;
  function rpc(method: string, params = {}) {
    return new Promise<{ result: { tools: { name: string }[] }; error?: unknown }>((resolve) => {
      transport.send = async (message) => resolve(message as unknown as Parameters<typeof resolve>[0]);
      transport.onmessage!({ jsonrpc: '2.0', id: ++id, method, params });
    });
  }
  const call = (name: string, args = {}) => rpc('tools/call', { name, arguments: args });
  return { server, rpc, call };
}

describe('proposal access', () => {
  it('keeps the portable client in sync with the shared contract', () => {
    expectTypeOf<AgentDraft>().toEqualTypeOf<Shared.AgentDraft>();
    expectTypeOf<AgentDraftReceipt>().toEqualTypeOf<Shared.AgentDraftReceipt>();
  });

  it('keeps proposal credentials out of normal CLI commands and setup output', async () => {
    vi.stubEnv('DREAMWARD_URL', config.baseUrl);
    vi.stubEnv('DREAMWARD_API_KEY', config.apiKey);
    expect(() => requireConfig()).toThrow('--proposals-only');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await expect(runSetup('other', {
      apiKey: config.apiKey, url: config.baseUrl, showKey: true, write: false, yes: false, npx: false,
    })).rejects.toThrow('--proposals-only');
    expect(log).not.toHaveBeenCalled();
  });

  it('rejects scope confusion and account routes before sending', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const client = new DreamwardClient(config);
    const ordinary = new DreamwardClient({ ...config, apiKey: 'lbk_synthetic' });
    expect(() => createDreamwardServer({ client, scope: 'write', version: 'test' })).toThrow();
    expect(() => createDreamwardServer({ client: ordinary, scope: 'propose', version: 'test' })).toThrow();
    expect(() => createDreamwardServer({ client, scope: 'propose', checkOnly: true, version: 'test' })).toThrow();
    await expect(client.get('/overview')).rejects.toThrow();
    await expect(ordinary.submitDraft(draft)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    'http://private.example', 'http://127.0.0.1.private.example', 'ftp://localhost',
    'https://test.invalid?private', 'https://test.invalid/#private', 'https://private@test.invalid',
    'https://user:private@test.invalid', 'private invalid URL',
  ])('rejects unsafe proposal URLs without echoing configuration (%#)', (baseUrl) => {
    expect(() => new DreamwardClient({ ...config, baseUrl })).toThrow(/^Use HTTPS or local HTTP .+\.$/);
    expect(() => new DreamwardClient({ ...config, baseUrl })).not.toThrow(/private/);
  });

  it.each(['http://127.0.0.1:4000', 'http://localhost:4000', 'http://[::1]:4000'])('allows local HTTP at %s', (baseUrl) => {
    expect(new DreamwardClient({ ...config, baseUrl }).proposalsOnly).toBe(true);
  });

  it('validates the receipt even when the HTTP client is used on its own', async () => {
    const client = new DreamwardClient(config);
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ id: 'private', received: true }))
      .mockResolvedValueOnce(Response.json({ ...receipt, text: 'private' })));
    await expect(client.submitDraft(draft)).rejects.toThrow(/^Draft receipt unavailable/);
    await expect(client.submitDraft(draft)).rejects.toThrow(/^Draft receipt unavailable/);
  });

  it('offers only metadata and draft submission, and checks access again without exposing identity', async ({ onTestFinished }) => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(me)).mockResolvedValueOnce(Response.json({ ...me, user: 'private' }));
    vi.stubGlobal('fetch', fetch);
    const { server, rpc, call } = await connect();
    onTestFinished(() => server.close());
    const { tools } = (await rpc('tools/list')).result;
    expect(tools.map((tool) => tool.name)).toEqual(['get_access_status', 'submit_draft']);
    expect(toolAccess('submit_draft')).toBe('write');
    expect(tools[1]).toMatchObject({
      description: expect.stringMatching(/explicit consent.*approve.*separately/),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      inputSchema: { additionalProperties: false, required: Object.keys(draft) },
    });
    for (const method of ['resources/list', 'resources/templates/list', 'prompts/list']) {
      expect((await rpc(method)).error).toBeDefined();
    }
    expect((await call('get_overview')).result).toMatchObject({ isError: true });
    expect((await call('get_access_status')).result).toEqual({
      content: [{ type: 'text', text: JSON.stringify({ scope: 'propose', ...me.server }) }],
    });
    const denied = await call('get_access_status');
    expect(denied.result).toMatchObject({ isError: true });
    expect(JSON.stringify(denied)).not.toContain('private');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('rejects invalid and extra fields without reflecting values or field names', async ({ onTestFinished }) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { server, call } = await connect();
    onTestFinished(() => server.close());
    for (const invalid of [{ privateField: true }, { kind: 'private value' }, { text: ' ' }, { sourceDate: 'bad date' }]) {
      const result = await call('submit_draft', { ...draft, ...invalid });
      expect(result.result).toMatchObject({ isError: true });
      expect(JSON.stringify(result)).not.toMatch(/private/i);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [409, 'source_conflict'], [429, 'pending_limit'], [429, 'rate_limited'],
  ] as const)('returns a safe recovery hint for HTTP %s %s', async (status, error) => {
    vi.stubGlobal('fetch', async () => Response.json({ error, detail: 'private text' }, { status }));
    const { server, call } = await connect();
    try {
      const result = await call('submit_draft', draft);
      expect(result.result).toMatchObject({ isError: true, content: [{ text: expect.stringContaining(error) }] });
      expect(JSON.stringify(result)).not.toContain('private');
    } finally {
      await server.close();
    }
  });

  it('posts only to the configured server, returns only a receipt, and suppresses upstream errors', async ({ onTestFinished }) => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(receipt))
      .mockResolvedValueOnce(Response.json({ error: 'private' }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ id: 'private', received: true }))
      .mockResolvedValueOnce(new Response('private invalid JSON'))
      .mockRejectedValueOnce(new Error('private network details'));
    vi.stubGlobal('fetch', fetch);
    const { server, call } = await connect();
    onTestFinished(() => server.close());
    expect((await call('submit_draft', draft)).result).toEqual({ content: [{ type: 'text', text: JSON.stringify(receipt) }] });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(config.baseUrl + '/api/v1/drafts', {
      method: 'POST', redirect: 'error', body: JSON.stringify(draft),
      headers: { Authorization: 'Bearer ' + config.apiKey, 'Content-Type': 'application/json' },
    });
    for (let i = 0; i < 4; i++) {
      const result = await call('submit_draft', draft);
      expect(result.result).toMatchObject({ isError: true });
      expect(JSON.stringify(result)).not.toMatch(/private/i);
    }
  });
});
