// The Model Context Protocol over stdio: newline-delimited JSON-RPC 2.0 on stdin / stdout. No dependencies.
// Only what this server needs: tools, resources and prompts. stdout carries protocol messages only; logs go to stderr.
//
//   serve({ name, version, instructions, tools: [{ name, description, inputSchema, run(args) }], resources, prompts })
// A tool's run returns a string, { content: [...] } (MCP content blocks), or any value (sent as JSON text). A thrown error becomes an
// error result (isError: true) whose text is the message, so the model can read it and try again.

import readline from 'node:readline';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']; // newest first

export const log = (...a) => console.error('[puppet-mcp]', ...a);

/** A tool result's content from what a tool returned. */
function asContent(out) {
  if (out && typeof out === 'object' && Array.isArray(out.content)) return out;
  if (typeof out === 'string') return { content: [{ type: 'text', text: out }] };
  return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] };
}

export function serve({ name, version, instructions, tools = [], resources = [], prompts = [] }) {
  const byName = new Map(tools.map((t) => [t.name, t]));
  const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
  const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
  const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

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
        return asContent(await tool.run(p.arguments || {}));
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

  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', async (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return fail(null, -32700, 'Parse error'); }
    const { id, method, params } = msg;
    if (id === undefined) return; // a notification (initialized, cancelled…): nothing to answer
    if (!method) return; // a response to something we never send
    const fn = methods[method];
    if (!fn) return fail(id, -32601, `Method not found: ${method}`);
    try { reply(id, await fn(params)); } catch (e) { fail(id, e.code || -32603, e.message); }
  });
  rl.on('close', () => process.exit(0));
}
