#!/usr/bin/env node
import './plugin-storage.mjs';
import { createInterface } from 'node:readline';
import { reviewTools } from '../lib/review-tools.mjs';

const server = reviewTools();
const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const input = createInterface({ input: process.stdin });
const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');

input.on('line', async (line) => {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    send({ id: null, error: { code: -32700, message: 'Invalid JSON' } });
    return;
  }
  if (!request || request.jsonrpc !== '2.0' || typeof request.method !== 'string') {
    send({ id: null, error: { code: -32600, message: 'Invalid request' } });
    return;
  }
  const { id, method, params } = request;
  if (id === undefined) return;
  if (method === 'initialize') {
    const protocolVersion = versions.includes(params?.protocolVersion) ? params.protocolVersion : versions[0];
    send({ id, result: { protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'agent-replay', version: '0.3.0' } } });
  } else if (method === 'ping') {
    send({ id, result: {} });
  } else if (method === 'tools/list') {
    send({ id, result: { tools: server.tools } });
  } else if (method === 'tools/call') {
    try {
      const result = await server.call(params?.name, params?.arguments);
      send({ id, result: { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] } });
    } catch (error) {
      send({ id, result: { isError: true, content: [{ type: 'text', text: error.message }] } });
    }
  } else {
    send({ id, error: { code: -32601, message: 'Unknown method' } });
  }
});
input.on('close', () => server.close());
