import { afterEach, describe, expect, it, vi } from 'vitest';
import { startStdio } from '@dreamward/mcp';

const { createServer } = vi.hoisted(() => ({
  createServer: vi.fn(() => ({ connect: vi.fn() })),
}));

vi.mock('../../mcp/src/server', () => ({ createDreamwardServer: createServer }));

const config = { baseUrl: 'https://test.invalid', apiKey: 'synthetic', requireRead: true };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  createServer.mockClear();
});

describe('MCP startup with a required read-only key', () => {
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
