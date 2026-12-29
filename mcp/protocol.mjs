// The Model Context Protocol: JSON-RPC 2.0 messages, for tools, resources and prompts. No dependencies.
//
//   createHandler({ name, version, instructions, tools, resources, prompts }) → handle(message) → a response, or null for a notification
//   serveStdio(server)   newline-delimited messages on stdin / stdout (mcp/server.mjs). stdout carries protocol messages only; logs go to stderr.
//   The Streamable HTTP transport (POST /mcp) is in mcp/http.mjs.
//
// A tool is { name, description, inputSchema, annotations?, run(args) }. run returns a string, { content: [...] } (MCP content blocks), or
// any value (sent as JSON text). A thrown error becomes an error result (isError: true) whose text is the message, so the model can read it
// and try again.

import readline from 'node:readline';

export const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']; // newest first

export const log = (...a) => console.error('[puppet-mcp]', ...a);

/** A client whose list of tools is older than the server (a session open since before a deploy) sends a setting it doesn't know as text:
 *  an object or list that came as JSON text, where the tool takes no text, is read as what it says. */
export function untext(args, schema) {
  const out = { ...args };
  for (const [k, v] of Object.entries(out)) {
    const types = [schema?.properties?.[k]?.type].flat();
    if (typeof v !== 'string' || types.includes('string')) continue;
    const want = (x) => (x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x);
    try { const x = JSON.parse(v); if (types.includes(want(x))) out[k] = x; } catch { /* not JSON: the tool says what is wrong */ }
  }
  return out;
}
/** A tool result's content from what a tool returned. */
function asContent(out) {
  if (out && typeof out === 'object' && Array.isArray(out.content)) return out;
  if (typeof out === 'string') return { content: [{ type: 'text', text: out }] };
  return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] };
}

export function createHandler({ name, version, instructions, tools = [], resources = [], prompts = [] }) {
  const byName = new Map(tools.map((t) => [t.name, t]));
  const methods = {
    initialize: (p) => ({
      protocolVersion: VERSIONS.includes(p?.protocolVersion) ? p.protocolVersion : VERSIONS[0],
      capabilities: { tools: {}, resources: {}, prompts: {} },
      serverInfo: { name, version },
      ...(instructions ? { instructions } : {}),
    }),
    ping: () => ({}),
    'tools/list': () => ({ tools: tools.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, ...(annotations ? { annotations } : {}) })) }),
    'tools/call': async (p) => {
      const tool = byName.get(p?.name);
      if (!tool) throw Object.assign(new Error(`Unknown tool: ${p?.name}`), { code: -32602 });
      try {
        return asContent(await tool.run(untext(p.arguments || {}, tool.inputSchema)));
      } catch (e) {
        log(`${p.name} failed:`, e.message);
        return { content: [{ type: 'text', text: e.message }], isError: true };
      }
    },
    'resources/list': () => ({ resources: resources.map(({ uri, name, title, description, mimeType }) => ({ uri, name, title, description, mimeType })) }),
    'resources/templates/list': () => ({ resourceTemplates: [] }),
    'resources/read': async (p) => {
      const r = resources.find((x) => x.uri === p?.uri);
      if (!r) throw Object.assign(new Error(`Unknown resource: ${p?.uri}`), { code: -32002 });
      return { contents: [{ uri: r.uri, mimeType: r.mimeType, text: await r.read() }] };
    },
    'prompts/list': () => ({ prompts: prompts.map(({ name, title, description, arguments: args }) => ({ name, title, description, arguments: args })) }),
    'prompts/get': async (p) => {
      const pr = prompts.find((x) => x.name === p?.name);
      if (!pr) throw Object.assign(new Error(`Unknown prompt: ${p?.name}`), { code: -32602 });
      return { description: pr.description, messages: await pr.get(p.arguments || {}) };
    },
  };

  /** One incoming message → its response (null for a notification, or a response to something we never send). */
  return async function handle(msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
    const { id, method, params } = msg;
    if (id === undefined || !method) return null;
    const fn = methods[method];
    if (!fn) return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
    try { return { jsonrpc: '2.0', id, result: await fn(params) }; } catch (e) { return { jsonrpc: '2.0', id, error: { code: e.code || -32603, message: e.message } }; }
  };
}

export function serveStdio(server) {
  const handle = createHandler(server);
  const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', async (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
    const out = await handle(msg);
    if (out) send(out);
  });
  rl.on('close', () => process.exit(0));
}
