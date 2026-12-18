#!/usr/bin/env node
// PuppetMaster's MCP server over stdio: lets Claude (or any MCP client) on your computer make puppets and write shows.
// It talks to a running PuppetMaster server. See docs/MCP.md. (The deployed server offers the same tools at /mcp: see mcp/http.mjs.)
//
//   claude mcp add puppetmaster -- node /path/to/puppet/mcp/server.mjs
//
// PUPPET_URL     where the server is (default http://localhost:8123)
// PUPPET_COOKIE  only when the server has Google sign-in on: the pm_session cookie of a signed-in browser ("pm_session=…")
// PUPPET_CHROME  the browser to draw puppets with, if it isn't in the usual place

import { serveStdio } from './protocol.mjs';
import { createApi } from './api.mjs';
import { createTools } from './tools.mjs';
import { canRender } from './render.mjs';

const cookie = (process.env.PUPPET_COOKIE || '').trim();
const api = createApi({
  base: process.env.PUPPET_URL || 'http://localhost:8123',
  headers: cookie ? { Cookie: cookie.includes('=') ? cookie : `pm_session=${cookie}` } : {},
});
serveStdio(createTools({ api, render: canRender() }));
