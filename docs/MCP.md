# Making puppets and shows with Claude (the MCP server)

`mcp/server.mjs` is a [Model Context Protocol](https://modelcontextprotocol.io) server. With it, Claude (in Claude Code, Claude Desktop or any MCP client) can make new puppets and write shows in your theatre: it reads the rig guide, draws and checks a puppet, **looks at pictures of it** to see what's wrong, installs it, and writes shows scene by scene, with every `[action]` checked.

It runs on your computer and talks to a running PuppetMaster server, so start that first (`node server.mjs`). Like the rest of the project it needs no `npm install` (Node 22 or later, for its built-in WebSocket). Pictures of puppets need Chrome, Edge or Chromium installed; it runs one headless, out of sight.

## Setting it up

**Claude Code, in this folder:** nothing to do. `.mcp.json` names the server, and Claude Code asks once whether to use it. From anywhere else:

```bash
claude mcp add puppetmaster -- node /full/path/to/puppet/mcp/server.mjs
```

**Claude Desktop:** Settings → Developer → Edit Config, and add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "puppetmaster": { "command": "node", "args": ["/full/path/to/puppet/mcp/server.mjs"] }
  }
}
```

Then restart Claude Desktop.

**Settings** (environment variables, all optional):

| | |
|---|---|
| `PUPPET_URL` | Where the PuppetMaster server is. Default `http://localhost:8123`. |
| `PUPPET_COOKIE` | Only if the server has Google sign-in on (`GOOGLE_CLIENT_ID`): the `pm_session` cookie of a browser signed in to it. |
| `PUPPET_CHROME` | The browser to draw puppets with, if it isn't in the usual place. |

In `.mcp.json` or the Desktop config they go in `"env": { "PUPPET_URL": "…" }` next to `args`.

## Using it

Just ask: *"Make a puppet of a grumpy lighthouse keeper with a yellow raincoat"*, *"Write a three-scene show where Mochi and Ember bake a cake and it goes wrong"*, *"In My first show, make Edgar wave at the start of every scene"*. There are also two prompts, **make_puppet** and **write_show** (in Claude Code: `/mcp__puppetmaster__make_puppet`), that walk Claude through the whole job.

What you'll see in PuppetMaster: a new puppet appears in **+ Add puppet**. A show it wrote is in **▾ → Open…**. If you have the show open while Claude changes it, the editor takes the new version when you click back into its window (and asks, if you changed it too).

## The tools

| Tool | |
|---|---|
| `get_guide` | The rig guide (`puppet-rig`, this folder's PUPPET_PACKAGE.md), the starter puppet Pip (`starter-puppet`) and how shows work (`shows`). |
| `get_catalog` | Every `[action]`, spot, transition and trigger. Gesture, pose and expression names are read from `puppet.js`, so they're always the real ones. |
| `list_library` | Installed puppets, art and sounds. |
| `list_voices` | The ElevenLabs voices on the server's account. |
| `get_puppet` | An installed puppet's manifest, and its drawing. |
| `check_puppet` | The server's own package check (`/api/puppets/check`), without installing. |
| `render_puppet` | A picture: an installed puppet or a drawing not installed yet, as a grid of poses, faces, mouth frames, gestures, or cells of your own. A drawing not installed is checked too, and refused if it has scripts or event handlers. |
| `install_puppet` | Install a checked puppet (`replace` to update one). |
| `list_shows`, `get_show` | The shows, and one show's cast, scenes, puppets' places, clips (with ids) and art. |
| `create_show`, `add_cast_member` | A new show with its cast; more cast later. |
| `add_scene`, `update_scene`, `delete_scene` | Scenes: name, run time, trigger, transition, order. |
| `place_puppet`, `remove_puppet_from_scene` | When and where a puppet is in a scene, its size, how it comes in and goes. |
| `add_clips`, `edit_clips` | Lines and actions. Every `[action]` is checked first, and nothing is saved if any is wrong. Warns when lines cut each other off or talk over each other. |
| `add_art`, `remove_art` | A picture, video or text in a scene; a backdrop at the back. |
| `validate_show` | The whole show checked. |

Everything goes through the server's HTTP API, never its files, so its checks, storage sync and the open editor pages all stay in step. A show is saved with the time it was read: if it changed in the editor meanwhile, the tool reads it again and redoes its change, rather than overwriting yours.

## How it is built

- `mcp/protocol.mjs`: MCP over stdio (newline-delimited JSON-RPC): tools, resources, prompts.
- `mcp/server.mjs`: the tools, resources (the guides and catalog) and prompts.
- `mcp/shows.mjs`: reading, changing and checking shows (the format is app.js's).
- `mcp/catalog.mjs`: the action names and the `[action]` checker. Spots, stage verbs and transitions are copied from app.js: keep them in step.
- `mcp/render.mjs` + `render.html` / `render.js`: a headless browser opens `/render.html`, which poses copies of the puppet with the real `puppet.js` and freezes them, and takes a PNG.

`render.html` also works by hand: `/render.html?puppet=mochi&view=face` (views: `poses`, `face`, `mouths`, `gestures`).
