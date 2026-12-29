import { expect, it, vi } from 'vitest';
import { createDreamwardServer } from '@dreamward/mcp';
import { DreamwardClient } from '@dreamward/client';

it('check-only exposes just metadata and checks access again on each call', async () => {
  const client = new DreamwardClient({ baseUrl: 'https://test.invalid', apiKey: 'synthetic' });
  const get = vi.spyOn(client, 'get').mockResolvedValueOnce({
    user: { email: 'hidden@example.test' },
    key: { name: 'hidden', scope: 'read' },
    server: { version: '0.9.1', schema: 8 },
  }).mockRejectedValueOnce(new Error('hidden upstream response'));
  const server = createDreamwardServer({ client, version: 'test', scope: 'read', checkOnly: true });
  const send = vi.fn(async (_response: unknown) => {});
  const transport: Parameters<typeof server.connect>[0] = { start: async () => {}, close: async () => {}, send };
  await server.connect(transport);
  let id = 0;
  async function rpc(method: string, params = {}) {
    transport.onmessage!({ jsonrpc: '2.0', id: ++id, method, params });
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(id));
    return send.mock.calls[id - 1]![0] as { result: { tools: { name: string }[] }; error?: unknown };
  }
  try {
    const list = await rpc('tools/list');
    expect(list.result.tools.map(t => t.name)).toEqual(['get_access_status']);
    for (const method of ['resources/list', 'resources/templates/list', 'prompts/list']) {
      expect((await rpc(method)).error).toBeDefined();
    }
    const params = { name: 'get_access_status', arguments: {} };
    const first = await rpc('tools/call', params);
    expect(first.result).toEqual({ content: [{ type: 'text', text: JSON.stringify({ scope: 'read', version: '0.9.1', schema: 8 }) }] });
    const revoked = await rpc('tools/call', params);
    expect(revoked.result).toMatchObject({ isError: true });
    expect(JSON.stringify(revoked)).not.toContain('hidden');
    expect(get.mock.calls).toEqual([['/whoami'], ['/whoami']]);
  } finally {
    await server.close();
  }
});
