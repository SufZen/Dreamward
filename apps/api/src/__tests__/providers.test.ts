/* ============================================================================
 * Bring-your-own AI: model discovery, provider DTO kind, kind-managed fields,
 * outbound headers, and per-user usage — against a local fake
 * OpenAI-compatible server.
 * ========================================================================= */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'dreamward-providers-'));
process.env.NODE_ENV = 'test';
process.env.DATA_DIR = root;
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
process.env.KEY_ENCRYPTION_SECRET = 'test-key-encryption-secret-123456';
process.env.DREAMWARD_EMAIL = 'admin@test.local';
process.env.DREAMWARD_PASSWORD = 'admin-pass-123';

const { buildServer } = await import('../server');
const { closeControlDb, getControlDb, controlSchema } = await import('../db/control');
const { closeAllUserDbs, runAsUser } = await import('../db/registry');
const { getDb, schema } = await import('../db/client');
const { adapterFor } = await import('../llm/adapters');
const { chatOnce } = await import('../llm/dispatch');
const { testProvider } = await import('../llm/test');

let app: Awaited<ReturnType<typeof buildServer>>['app'];
let cookie: string;
let fake: Server;
let fakeUrl: string;
const seenHeaders: IncomingHttpHeaders[] = [];
const seenUrls: string[] = [];

beforeAll(async () => {
  fake = createServer((req, res) => {
    seenHeaders.push(req.headers);
    seenUrls.push(req.url ?? '');
    res.setHeader('Content-Type', 'application/json');
    // A provider URL that bounces elsewhere (e.g. to an internal service).
    if (req.url?.startsWith('/bounce/')) {
      res.statusCode = 302;
      res.setHeader('Location', `/v1/${req.url.slice('/bounce/'.length)}`);
      return res.end();
    }
    if (req.url === '/v1/models') {
      if (req.headers.authorization !== 'Bearer sk-good') {
        res.statusCode = 401;
        return res.end('{"error":"bad key"}');
      }
      return res.end(JSON.stringify({ data: [{ id: 'zeta-model' }, { id: 'alpha-model', context_length: 128000 }] }));
    }
    if (req.url === '/v1/chat/completions') {
      return res.end(JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 1 } }));
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', () => r()));
  fakeUrl = `http://127.0.0.1:${(fake.address() as { port: number }).port}/v1`;

  ({ app } = await buildServer());
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: 'admin@test.local', password: 'admin-pass-123' },
  });
  cookie = `lb_session=${res.cookies.find((c) => c.name === 'lb_session')!.value}`;
});

afterAll(async () => {
  await app.close();
  await new Promise<void>((r) => fake.close(() => r()));
  closeAllUserDbs();
  closeControlDb();
  rmSync(root, { recursive: true, force: true });
});

const api = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) =>
  app.inject({ method, url: `/api${url}`, headers: { cookie }, payload: payload as object | undefined });

describe('model discovery', () => {
  it('lists models of an endpoint before saving (sorted, with context length)', async () => {
    const res = await api('POST', '/llm/models', { baseUrl: fakeUrl, apiKey: 'sk-good' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      models: [
        { id: 'alpha-model', contextLength: 128000 },
        { id: 'zeta-model', contextLength: null },
      ],
    });
  });

  it('reports provider errors clearly', async () => {
    const res = await api('POST', '/llm/models', { baseUrl: fakeUrl, apiKey: 'sk-bad' });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ error: 'provider_error', message: expect.stringContaining('401') });
  });

  it('never follows a redirect from the provider URL (SSRF)', async () => {
    const bounce = fakeUrl.replace(/\/v1$/, '/bounce');
    seenUrls.length = 0;
    const res = await api('POST', '/llm/models', { baseUrl: bounce, apiKey: 'sk-good' });
    expect(res.statusCode).toBe(502);
    await expect(
      runAsUser(1, 'admin', () =>
        chatOnce(
          { id: 'x', name: 'x', kind: 'openai-compat', baseUrl: bounce, apiKey: 'sk-good', model: 'alpha-model', toolsMode: 'off', toolsDetected: null, contextLength: null },
          { messages: [{ role: 'user', content: 'hi' }], maxTokens: 5 },
        ),
      ),
    ).rejects.toThrow();
    expect(seenUrls.some((u) => u.startsWith('/v1/'))).toBe(false);
  });

  it('lists models of a saved provider and exposes its kind', async () => {
    const created = (await api('POST', '/llm/providers', { name: 'Fake', baseUrl: fakeUrl, apiKey: 'sk-good', model: 'alpha-model' })).json() as {
      id: string;
      kind: string;
    };
    expect(created.kind).toBe('openai-compat');
    expect(created).toMatchObject({ hasKey: true, apiKeyMasked: '…' });
    const res = await api('GET', `/llm/providers/${created.id}/models`);
    expect((res.json() as { models: unknown[] }).models).toHaveLength(2);
  });

  it('turns Clarity off without losing the saved provider or calling it', async () => {
    const available = async () => (await api('GET', '/agent/available')).json().available;
    const provider = (await api('POST', '/llm/providers', {
      name: 'Practice', baseUrl: fakeUrl, apiKey: 'synthetic-fixture', model: 'alpha-model',
    })).json();
    const path = '/llm/providers/' + provider.id;
    await api('POST', path + '/activate');
    expect((await app.inject({ method: 'POST', url: '/api' + path + '/deactivate' })).statusCode).toBe(401);
    expect(await available()).toBe(true);
    const calls = seenUrls.length;
    expect((await api('POST', path + '/deactivate')).statusCode).toBe(200);
    expect(await available()).toBe(false);
    expect((await api('GET', '/llm/providers')).json()).toContainEqual(
      expect.objectContaining({ id: provider.id, hasKey: true, isActive: false }));
    expect((await api('POST', path + '/activate')).statusCode).toBe(200);
    expect(await available()).toBe(true);
    expect(seenUrls).toHaveLength(calls);
  });

  it('keeps upstream errors out of the connection center', async () => {
    const provider = (await api('POST', '/llm/providers', {
      name: 'Offline', baseUrl: fakeUrl + '/unavailable', model: 'offline',
    })).json();
    const test = await api('POST', '/llm/providers/' + provider.id + '/test');
    expect(test.json()).toMatchObject({ ok: false, error: 'provider_test_failed' });
  });
});

describe('kind-managed providers', () => {
  it('refuses edits to fields the sign-in flow owns (Codex)', async () => {
    const id = 'codex-row';
    runAsUser(1, 'admin', () =>
      getDb()
        .insert(schema.llmProviders)
        .values({ id, name: 'ChatGPT (Codex)', kind: 'openai-codex', baseUrl: 'https://chatgpt.com/backend-api/codex', model: 'gpt-5.5', toolsMode: 'auto', isActive: 0, createdAt: Date.now(), updatedAt: Date.now() })
        .run(),
    );
    const bad = await api('PATCH', `/llm/providers/${id}`, { baseUrl: 'https://evil.example.com/v1' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ error: 'not_editable', fields: ['baseUrl'] });
    const ok = await api('PATCH', `/llm/providers/${id}`, { model: 'gpt-5.4', name: 'My ChatGPT' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ kind: 'openai-codex', model: 'gpt-5.4' });
    const models = (await api('GET', `/llm/providers/${id}/models`)).json() as { models: { id: string }[] };
    expect(models.models.map((m) => m.id)).toContain('gpt-5.5');
  });

  it('knows Codex has native tools (no generic probe)', () => {
    expect(adapterFor('openai-codex')).toMatchObject({ nativeTools: true, probeTools: false, userBaseUrl: false });
    expect(adapterFor('openai-compat')).toMatchObject({ probeTools: true, userBaseUrl: true });
  });

  it.each([
    ['response.failed', 'partial answer', false],
    ['response.incomplete', 'partial answer', false],
    ['response.completed', ' ', false],
    ['response.completed', 'ok', true],
  ] as const)('requires a usable completion for a provider test (%s, %s)', async (type, delta, ok) => {
    const frames = [{ type: 'response.output_text.delta', delta }, { type }];
    const send = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(frames.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join('')),
    );
    try {
      const result = await runAsUser(1, 'admin', () => testProvider({
        id: 'fixture', name: 'Fixture', kind: 'openai-codex', baseUrl: fakeUrl, apiKey: null,
        model: 'fixture', toolsMode: 'auto', toolsDetected: null, contextLength: null,
        oauthJson: JSON.stringify({ expiresAt: Date.now() + 120_000 }),
      }));
      expect(result).toMatchObject({ ok, toolsDetected: ok ? true : null });
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      send.mockRestore();
    }
  });

  it('checks the selection again before retrying the experimental adapter', async () => {
    let active = true;
    const send = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      active = false;
      return new Response('instructions unsupported', { status: 400 });
    });
    try {
      await expect(chatOnce({
        id: 'fixture', name: 'Fixture', kind: 'openai-codex', baseUrl: fakeUrl, apiKey: null,
        model: 'fixture', toolsMode: 'off', toolsDetected: null, contextLength: null,
        oauthJson: JSON.stringify({ expiresAt: Date.now() + 120_000 }),
        assertActive() { if (!active) throw new Error('no_provider'); },
      }, { messages: [{ role: 'user', content: 'test' }] })).rejects.toThrow('no_provider');
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      send.mockRestore();
    }
  });
});

describe('outbound calls', () => {
  it.each(['completion', 'probe', 'failed probe', 'unchanged'])('checks saved settings during a manual test (%s)', async (phase) => {
    const { id } = (await api('POST', '/llm/providers', {
      name: 'Manual check', baseUrl: fakeUrl, model: 'alpha-model', apiKey: 'fixture', toolsMode: 'auto',
    })).json();
    const path = '/llm/providers/' + id;
    const active = phase === 'failed probe';
    await api('POST', path + (active ? '/activate' : '/deactivate'));
    const send = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const probing = !!JSON.parse(String(init?.body)).tools;
      if (probing && phase === 'failed probe') {
        await api('PATCH', path, { toolsMode: 'off' });
        return new Response(null, { status: 503 });
      }
      if (phase === (probing ? 'probe' : 'completion')) {
        await api('PATCH', path, probing ? { model: 'zeta-model' } : { apiKey: null });
      }
      const message = probing ? { tool_calls: [{ function: { name: 'ping' } }] } : { content: 'ok' };
      return Response.json({ choices: [{ message, finish_reason: 'stop' }] });
    });
    try {
      const test = await api('POST', path + '/test');
      expect(send).toHaveBeenCalledTimes(phase === 'completion' ? 1 : 2);
      expect(test.json()).toMatchObject(phase === 'unchanged'
        ? { ok: true, toolsDetected: true }
        : { ok: false, error: 'provider_test_failed', toolsDetected: null });
      expect((await api('GET', '/llm/providers')).json()).toContainEqual(expect.objectContaining({
        id, isActive: active, toolsMode: phase === 'failed probe' ? 'off' : 'auto',
        toolsDetected: phase === 'unchanged' ? true : null,
        hasKey: phase !== 'completion', model: phase === 'probe' ? 'zeta-model' : 'alpha-model',
      }));
    } finally {
      send.mockRestore();
    }
  });

  it.each(['tools', 'fallback', 'retry', 'switch', 'model', 'key'])('stops a routine when its provider changes (%s)', async (scenario) => {
    const add = async (name: string) => (await api('POST', '/llm/providers', {
      name, baseUrl: fakeUrl, model: 'alpha-model', toolsMode: 'on', apiKey: 'fixture',
    })).json().id as string;
    const id = await add('Routine fixture');
    const other = await add('Other fixture');
    await api('POST', '/llm/providers/' + id + '/activate');
    const send = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      if (send.mock.calls.length > 1) throw new Error('unexpected second request');
      const edit = scenario === 'model' ? { model: 'zeta-model' } : scenario === 'key' ? { apiKey: 'replacement' } : null;
      const change = edit
        ? await api('PATCH', '/llm/providers/' + id, edit)
        : await api('POST', '/llm/providers/' + (scenario === 'switch' ? other + '/activate' : id + '/deactivate'));
      expect(change.statusCode).toBe(200);
      if (scenario === 'fallback') return new Response('unsupported tools', { status: 400 });
      if (scenario === 'retry') return new Response('unsupported stream_options', { status: 400 });
      const delta = scenario === 'switch' ? { content: 'Finished' }
        : { tool_calls: [{ index: 0, id: 'step', function: { name: 'list_goals', arguments: '{}' } }] };
      return new Response('data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n\ndata: [DONE]\n\n');
    });
    try {
      const result = await api('POST', '/routines/daily_plan/run');
      expect(result.statusCode).toBe(409);
      expect(result.json()).toEqual({ error: 'no_provider' });
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      send.mockRestore();
    }
    // A manual test uses a fixed probe, independent of Clarity's active provider.
    expect((await api('POST', '/llm/providers/' + id + '/test')).json().ok).toBe(true);
  });

  it('sends OpenRouter attribution headers only to OpenRouter', async () => {
    seenHeaders.length = 0;
    await runAsUser(1, 'admin', () =>
      chatOnce(
        { id: 'x', name: 'x', kind: 'openai-compat', baseUrl: fakeUrl, apiKey: 'sk-good', model: 'alpha-model', toolsMode: 'off', toolsDetected: null, contextLength: null },
        { messages: [{ role: 'user', content: 'hi' }], maxTokens: 5 },
      ),
    );
    expect(seenHeaders.length).toBeGreaterThan(0);
    expect(seenHeaders[0]!['http-referer']).toBeUndefined();
    expect(seenHeaders[0]!['x-title']).toBeUndefined();
  });
});

describe('my AI usage', () => {
  it('returns only the signed-in user’s usage, grouped by model', async () => {
    const now = Date.now();
    getControlDb()
      .insert(controlSchema.aiUsage)
      .values([
        { userId: 1, providerName: 'Fake', model: 'alpha-model', promptTokens: 100, completionTokens: 20, ts: now },
        { userId: 1, providerName: 'Fake', model: 'alpha-model', promptTokens: 50, completionTokens: 5, ts: now },
        { userId: 999, providerName: 'Other', model: 'secret-model', promptTokens: 1000, completionTokens: 1000, ts: now },
      ])
      .run();
    const usage = (await api('GET', '/llm/usage?days=7')).json() as {
      byModel: { model: string; promptTokens: number; completionTokens: number; calls: number }[];
      daily: unknown[];
    };
    const models = usage.byModel.map((m) => m.model);
    expect(models).not.toContain('secret-model');
    const alpha = usage.byModel.find((m) => m.model === 'alpha-model')!;
    expect(alpha.promptTokens).toBeGreaterThanOrEqual(150);
    expect(alpha.calls).toBeGreaterThanOrEqual(2);
    expect(usage.daily.length).toBeGreaterThan(0);
  });
});
