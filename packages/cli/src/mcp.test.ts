import { afterEach, describe, expect, it, vi } from 'vitest';
import { startStdio } from '@dreamward/mcp';
import { requireConfig } from './config';

const { createServer } = vi.hoisted(() => ({
  createServer: vi.fn(() => ({ connect: vi.fn() })),
}));

vi.mock('../../mcp/src/server', async (original) => ({
  ...await original<typeof import('../../mcp/src/server')>(),
  createDreamwardServer: createServer,
}));

const config = { baseUrl: 'https://test.invalid', apiKey: 'synthetic', requireRead: true };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  createServer.mockClear();
});

describe('MCP startup with a required read-only key', () => {
  it.each([
    [config.baseUrl, undefined],
    [undefined, config.apiKey],
    [undefined, undefined],
  ])('requires both environment values without a saved login fallback', (url, key) => {
    vi.stubEnv('DREAMWARD_URL', url);
    vi.stubEnv('DREAMWARD_API_KEY', key);
    expect(() => requireConfig({ envOnly: true })).toThrow('Set both DREAMWARD_URL and DREAMWARD_API_KEY');
  });

  it('uses the dedicated credentials as a pair', () => {
    vi.stubEnv('DREAMWARD_URL', config.baseUrl);
    vi.stubEnv('DREAMWARD_API_KEY', config.apiKey);
    expect(requireConfig({ envOnly: true })).toEqual({ url: config.baseUrl, apiKey: config.apiKey });
  });

  it('check-only requires read scope even without the require-read flag', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ key: { scope: 'write' } }));
    await expect(startStdio({ ...config, requireRead: false, checkOnly: true })).rejects.toThrow(/^MCP stopped/);
    expect(createServer).not.toHaveBeenCalled();
  });

  it.each([
    [200, { key: { scope: 'write' } }],
    [200, { key: { scope: 'unknown' } }],
    [200, { key: {} }],
    [200, null],
    [401, {}],
    [404, {}],
    [503, { error: 'private upstream detail' }],
  ] as const)('stops before registration on HTTP %i, %j', async (status, body) => {
    vi.stubGlobal('fetch', async () => Response.json(body, { status }));
    await expect(startStdio(config)).rejects.toThrow(/^MCP stopped\. A verified read-only key/);
    expect(createServer).not.toHaveBeenCalled();
  });

  it('stops on a network failure without logging the response', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('private upstream detail')));
    await expect(startStdio(config)).rejects.toThrow(/^MCP stopped\. A verified read-only key/);
    expect(log).not.toHaveBeenCalled();
    expect(createServer).not.toHaveBeenCalled();
  });

  it.each([
    [true, 200, 'read'],
    [false, 200, 'write'],
    [false, 404, 'write'],
  ] as const)('requireRead=%s HTTP %i starts with %s discovery', async (requireRead, status, scope) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetch = vi.fn(async () => Response.json({ key: { scope } }, { status }));
    vi.stubGlobal('fetch', fetch);
    await startStdio({ ...config, requireRead });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(config.baseUrl + '/api/v1/whoami', expect.anything());
    expect(createServer).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ scope }));
  });
});

describe('proposal-only MCP startup', () => {
  const key = 'dwp_synthetic';
  const me = { user: null, key: { name: 'private', scope: 'propose' }, server: { version: '0.9.1', schema: 8 } };
  const mode = { proposalsOnly: true };

  it('uses the environment pair without redirects and registers the verified scope', async () => {
    vi.stubEnv('DREAMWARD_URL', config.baseUrl);
    vi.stubEnv('DREAMWARD_API_KEY', key);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetch = vi.fn(async () => Response.json(me));
    vi.stubGlobal('fetch', fetch);
    await startStdio(mode);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(config.baseUrl + '/api/v1/whoami', expect.objectContaining({
      redirect: 'error', headers: { Authorization: 'Bearer ' + key },
    }));
    expect(createServer).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ scope: 'propose' }));
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|synthetic|test.invalid/);
  });

  it.each([
    [undefined, key, mode],
    [config.baseUrl, undefined, mode],
    [config.baseUrl, key, { ...mode, requireRead: true }],
    [config.baseUrl, key, { ...mode, checkOnly: true }],
    [config.baseUrl, key, { ...mode, baseUrl: config.baseUrl, apiKey: key }],
    [config.baseUrl, 'lbk_synthetic', mode],
    [config.baseUrl, key, {}],
    [config.baseUrl, '  ' + key, { checkOnly: true }],
  ] as const)('refuses missing or mixed credentials and incompatible modes (%#)', async (url, apiKey, options) => {
    vi.stubEnv('DREAMWARD_URL', url);
    vi.stubEnv('DREAMWARD_API_KEY', apiKey);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(startStdio(options)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
    expect(createServer).not.toHaveBeenCalled();
  });

  it.each([
    [200, { ...me, user: { email: 'private@example.test' } }],
    [200, { ...me, key: { scope: 'read' } }],
    [200, { ...me, key: { scope: 'write' } }],
    [200, { ...me, server: { version: 'private', schema: 8 } }],
    [200, { key: { scope: 'propose' } }],
    [401, {}], [404, {}], [503, { error: 'private' }],
  ])('stops before registration when verification fails (%#)', async (status, body) => {
    vi.stubEnv('DREAMWARD_URL', config.baseUrl);
    vi.stubEnv('DREAMWARD_API_KEY', key);
    vi.stubGlobal('fetch', async () => Response.json(body, { status }));
    await expect(startStdio(mode)).rejects.toThrow(/^MCP stopped\. A verified proposal key/);
    expect(createServer).not.toHaveBeenCalled();
  });

  it('never falls back to account discovery after a failed request or unexpected proposal scope', async () => {
    vi.stubEnv('DREAMWARD_URL', config.baseUrl);
    vi.stubEnv('DREAMWARD_API_KEY', key);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('private')).mockResolvedValueOnce(Response.json(me)));
    await expect(startStdio(mode)).rejects.toThrow(/^MCP stopped\. A verified proposal key/);
    await expect(startStdio({ ...config, requireRead: false })).rejects.toThrow(/^MCP stopped\. A verified proposal key/);
    expect(createServer).not.toHaveBeenCalled();
  });
});
