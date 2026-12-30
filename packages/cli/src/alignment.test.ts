import { afterEach, describe, expect, it, vi } from 'vitest';
import { DreamwardClient } from '@dreamward/client';
import { createDreamwardServer, startStdio, toolAccess } from '@dreamward/mcp';
import { requireConfig } from './config';

const key = 'dwa_synthetic';
const url = 'https://test.invalid';
const mode = { alignmentOnly: true };
const config = { baseUrl: url, apiKey: key };
const me = { user: null, key: { name: null, scope: 'alignment' }, server: { version: '0.9.1', schema: 8 } };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('selected access', () => {
  it('excludes saved credentials, mixed modes, account keys and alternate scopes', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.stubEnv('DREAMWARD_API_KEY', key);
    vi.stubEnv('DREAMWARD_URL', undefined);
    await expect(startStdio(mode)).rejects.toThrow();
    vi.stubEnv('DREAMWARD_URL', url);
    expect(() => requireConfig()).toThrow('--alignment-only');
    for (const options of [{}, { ...mode, ...config }, { ...mode, checkOnly: true }, { ...mode, requireRead: true },
      { ...mode, proposalsOnly: true }]) await expect(startStdio(options)).rejects.toThrow();
    for (const other of ['lbk_synthetic', 'dwp_synthetic']) {
      vi.stubEnv('DREAMWARD_API_KEY', other);
      await expect(startStdio(mode)).rejects.toThrow();
    }
    expect(fetch).not.toHaveBeenCalled();
    for (const name of ['get_alignment', 'get_selected_board']) expect(toolAccess(name)).toBe('read');
  });

  it.each([null, { ...me, user: { id: 1 } }, { ...me, key: { scope: 'read' } },
    { ...me, key: { scope: 'write' } }, { ...me, key: { ...me.key, name: 'private' } },
    { ...me, server: { version: 'private', schema: 8 } },
  ])('fails closed on unexpected metadata (%#)', async (body) => {
    vi.stubEnv('DREAMWARD_URL', url);
    vi.stubEnv('DREAMWARD_API_KEY', key);
    vi.stubGlobal('fetch', async () => Response.json(body));
    await expect(startStdio(mode)).rejects.toThrow(/^MCP stopped. A verified selection key/);
  });

  it('does not follow redirects, replay old content or echo upstream errors', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ source: 'selected_records' }))
      .mockResolvedValueOnce(new Response('private', { status: 401 }));
    vi.stubGlobal('fetch', fetch);
    const client = new DreamwardClient(config);
    expect(() => new DreamwardClient({ ...config, baseUrl: 'http://example.test' })).toThrow();
    expect(() => createDreamwardServer({ client, scope: 'read', version: 'test' })).toThrow();
    await expect(client.get('/overview')).rejects.toThrow();
    await expect(client.get('/alignment?full=1')).rejects.toThrow();
    await expect(client.post('/drafts', {})).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
    expect(await client.get('/alignment')).toEqual({ source: 'selected_records' });
    await expect(client.get('/alignment')).rejects.toMatchObject({ status: 401, body: '' });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledWith(url + '/api/v1/alignment', expect.objectContaining({ redirect: 'error', cache: 'no-store' }));
  });
});
