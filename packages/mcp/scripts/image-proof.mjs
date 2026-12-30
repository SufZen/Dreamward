// Standalone SDK fixture. No Dreamward server, credentials, media or network.
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

const tool = 'test_image_delivery';
const identity = { name: 'synthetic-image', version: '1' };
const signature = Buffer.from('89504e470d0a1a0a', 'hex');
const colors = { red: 'ff0000', green: '00ff00', blue: '0000ff' };
const u32 = (n) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(n);
  return bytes;
};
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), body, u32(crc32(body))]);
}

function stripes() {
  const palette = Object.keys(colors);
  const order = [];
  while (palette.length) order.push(...palette.splice(randomInt(palette.length), 1));
  // The operator compares this local answer with the client's visual report.
  console.error('Expected left to right:', order.join(' '));
  const row = Buffer.from('00' + order.map((name) => colors[name].repeat(64)).join(''), 'hex');
  return Buffer.concat([
    signature,
    chunk('IHDR', Buffer.concat([u32(192), u32(96), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(Buffer.concat(Array(96).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

if (process.argv[2] === '--stdio') {
  const server = new McpServer(identity);
  server.registerTool(tool, { annotations: { readOnlyHint: true, openWorldHint: false } }, () => ({
    content: [{ type: 'image', mimeType: 'image/png', data: stripes().toString('base64') }],
  }));
  await server.connect(new StdioServerTransport());
} else {
  const client = new Client(identity);
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [fileURLToPath(import.meta.url), '--stdio'],
    }));
    assert.deepEqual((await client.listTools()).tools.map((t) => t.name), [tool]);
    const { content } = await client.callTool({ name: tool });
    assert.equal(content.length, 1);
    assert.equal(content[0].type, 'image');
    assert.equal(content[0].mimeType, 'image/png');
    const png = Buffer.from(content[0].data, 'base64');
    assert.deepEqual(png.subarray(0, 8), signature);
    const pixels = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
    assert.equal(pixels.length, 96 * (1 + 192 * 3));
    const bars = [1, 193, 385].map((i) => pixels.toString('hex', i, i + 3));
    assert.deepEqual(bars.toSorted(), Object.values(colors).sort());
    console.log('Local MCP stdio passed: image/png, 192 x 96, RGB bars', bars.join(' '));
  } finally {
    await client.close();
  }
}
