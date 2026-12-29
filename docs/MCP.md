# Making puppets and shows with Claude (the MCP server)

PuppetMaster is a [Model Context Protocol](https://modelcontextprotocol.io) server. With it, Claude (claude.ai, Claude Desktop, Claude Code or any MCP client) can make new puppets and write shows in your theatre: it reads the rig guide, draws and checks a puppet, **looks at pictures of it** to see what's wrong, installs it, and writes shows scene by scene, with every `[action]` checked. Give Claude a picture of a character and it will redraw it as a puppet.

There are two ways in, with the same tools:

- **The deployed site** (`https://<your site>/mcp`): add it to Claude as a connector; you sign in with your Google account, as for the site. Nothing to install. See *Connecting to the site*.
- **On your computer** (`mcp/server.mjs`, over stdio): for Claude Code or Claude Desktop with a PuppetMaster server running locally. See *Running it on your computer*.

Like the rest of the project it needs no `npm install` (Node 22 or later, for its built-in WebSocket). Pictures of puppets need Chrome, Edge or Chromium on the machine the server runs on; it runs one headless, out of sight. Without one, `render_puppet` and `render_scene` are left out and everything else works.

## Connecting to the site

**claude.ai** (and Claude Desktop, which shares its connectors): **Settings → Connectors → Add custom connector**, name it PuppetMaster and give the URL `https://<your site>/mcp`. Claude opens a window: sign in with Google if you aren't already, and **Allow**. Then turn the connector on in a chat (the tools menu in the message box).

**Claude Code:**

```bash
claude mcp add --transport http puppetmaster https://<your site>/mcp
```

then `/mcp` in Claude Code to sign in.

Anyone who may sign in to the site (`ALLOWED_EMAILS`) may connect, and can do through Claude what they can do in the site. Taking someone off `ALLOWED_EMAILS` shuts them out at once.

**What the server needs** (the site's settings; see `.env.example`):

| | |
|---|---|
| `GOOGLE_CLIENT_ID` | Sign-in on. Then `/mcp` needs OAuth. Without it `/mcp` is open, like the rest of the site. |
| `SESSION_SECRET` | **Required for connectors.** It signs the OAuth client ids and tokens (nothing else is stored). Unset, everyone has to reconnect after each restart, and with more than one instance, tokens from one are refused by the others. Changing it disconnects everyone. |
| `PUBLIC_URL` | Only if the site is reached by an address other than its Host header (a proxy): `https://puppets.example.com`. |
| `PUPPET_CHROME` | The browser to draw puppets with, if there is one and it isn't in the usual place. `PUPPET_RENDER=0` turns pictures off. |

**Pictures on Azure App Service (Linux):** the Node image has no browser, and its `chromium` package is only a stub for the snap (which can't run in a container). So the first time the server starts it fetches Chrome for Testing's headless shell into `/home/.puppet-chrome`, and downloads the packages of the libraries it needs and *unpacks* them (not installs them: the container is rebuilt from the image on every restart) into `/home/.puppet-chrome-libs/<os>-<release>`. Both are kept across restarts, so later starts only check that the browser runs, with `LD_LIBRARY_PATH` pointing at the kept libraries: seconds, not the 3–7 minutes apt-getting them on every start used to take. If the kept libraries stop working (a new OS image), they are unpacked again, once. While the browser isn't ready, `render_puppet` waits up to 45 s for it, then answers that it is still being installed; if the install fails, it says why, as does the log (`[render] installing a browser failed: …`). Once it works the log says `[render] the browser is ready (… s)`. The browser stops after 5 idle minutes to give its memory back. Use at least the Basic (B1) plan: on Free, the app sleeps, and drawing counts against the daily CPU limit.

How it works: `/mcp` speaks the Streamable HTTP transport (one JSON-RPC message per POST, answered with JSON; no sessions). Without a token it answers 401 with `WWW-Authenticate: Bearer resource_metadata=…`, which tells Claude where to sign in. `oauth.mjs` is the authorization server: metadata (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`), dynamic client registration (`/oauth/register`, public clients with PKCE S256), `/oauth/authorize` (the site's login page, then an Allow page) and `/oauth/token` (authorization code and refresh token). Access tokens last an hour, refresh tokens 30 days. The tools then call the site's own API on a loopback listener, as the person who signed in, with a key that never leaves the server.

## Running it on your computer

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
| `get_guide` | The rig guide (`puppet-rig`, this folder's PUPPET_PACKAGE.md), the starter puppet Pip (`starter-puppet`) how shows work (`shows`) and how to write effects of your own (`effects`). |
| `get_catalog` | Every `[action]`, spot, transition and trigger, and the looks: effects and their settings, blend modes, stage looks, keyframable properties, shapes and fonts. Names are read from `puppet.js` and `app.js`, so they're always the real ones. |
| `list_library` | Installed puppets (with a 3D puppet's own `[actions]`), art, sounds and added fonts. Art and sounds belong to shows: with `show` only that show's, else all of them with the shows each is in. |
| `list_voices` | The ElevenLabs voices on the server's account. |
| `search_voice_library`, `add_voice` | Search ElevenLabs' shared voice library, and add a voice from it to the account (it takes a voice slot). |
| `get_puppet` | An installed puppet's manifest, and its drawing (a 3D puppet has none). |
| `check_puppet` | The server's own package check (`/api/puppets/check`), without installing. |
| `render_puppet` | A picture: an installed puppet or a drawing not installed yet, as a grid of poses, faces, mouth frames, gestures, its profiles (view `profiles`: each side, and four moments of each of its own actions), or cells of your own. A drawing not installed is checked too, and refused if it has scripts or event handlers. |
| `render_scene` | Pictures of a show's scene at the times you give (seconds into it), drawn by the editor itself as File › Export frame makes them: backdrops, art, puppets' places and properties, layer effects, custom timed effects and their art, transitions, stage looks and events. The editor is opened read-only in the headless browser (every request but a GET is refused). Puppets stand at rest: clips' gestures and mouths play only live. |
| `install_puppet` | Install a checked puppet (`replace` to update one; its other profiles stay). A new one needs `chosen`: the profiles and actions the user asked for, so Claude asks before it draws, and the package is checked against it. |
| `set_puppet_profile` | Change an installed puppet later: add or replace a profile (left, right, back…) or mirror one, add or take away its actions, or remove it. |
| `uninstall_puppet` | Uninstall one; refused while a show's cast uses it. |
| `list_shows`, `get_show` | The shows, and one show's cast, scenes, puppets' places, clips (with ids) and art. |
| `create_show`, `add_cast_member` | A new show with its cast; more cast later. |
| `move_show`, `duplicate_show`, `delete_show`, `create_folder` | Rename or move a show (same show, new path), copy it, delete it (to `data/shows/.trash`), make folders. |
| `update_cast_member`, `remove_cast_member` | A cast member's name (its `[after]` / `[as]` follow), puppet, colour, voice and model, home spot, size and starting off stage; or take it out of the show. |
| `add_scene`, `update_scene`, `delete_scene`, `duplicate_scene` | Scenes: name, run time, trigger, transition (or the same for every scene), stage looks (film, old TV, light rays, weather, fog, underwater, time of day, letterbox, bokeh, lens flare, dream, fireflies, embers, dust motes, stage spotlight, starry sky, disco lights, searchlights, northern lights, clouds, security camera, camcorder, binoculars, telescope, keyhole, heat haze, sandstorm, hail, raindrops on the lens, police lights, candlelight, spooky, night vision, heat camera, hyperspace, code rain, magic sparkles, fireworks) when each starts and stops (`from`, `until`, `fade_in`, `fade_out`), and keyframes for any of their settings (a list of `{ t, v, ease }` for the setting), stage events (shake, lightning, flash, zoom punch, iris out, blackout, glitch, dizzy, heartbeat, impact frame, flashback, barrel roll, spotlight, Dutch angle, psychedelic, explosion, confetti cannon, fireworks burst, hearts burst, sparkle burst, freeze frame, slow motion, VHS rewind, time card, whip pan, rack focus, speed lines, push in, screen crack, ink splat, fade to white, paparazzi, earthquake, ground pound, shockwave, comic burst, money rain, balloons, shooting star, rainbow, gust of wind, red alert, countdown, TV switch-off, colour drain, glory rays, location caption, censored at a time), click stops, hidden (skipped when presenting), order; copy one. |
| `place_puppet`, `remove_puppet_from_scene` | When and where a puppet is in a scene, its size, which side of it we see (`profile`), how it comes in and goes. |
| `add_clips`, `edit_clips` | Lines and actions. Every `[action]` is checked first, and nothing is saved if any is wrong. Warns when lines cut each other off or talk over each other. |
| `upload_asset` | A file of your own into a show (`show`; a font is for every show), through the same checks as the editor's upload: art (a picture or video), a sound, or a font (a file, or a Google Fonts family). A file on disk goes through an **upload link**: with only `kind` and `name` it answers with a single-use link (15 minutes) and a `curl -T` command to send the file to it, so the file never passes through the tool call. A small file or an SVG can also be given inline, as base64 or SVG text. |
| `import_assets` | Another show's art and sounds (all, or the `files` you name) into this show too. The files are shared, not copied. |
| `add_art`, `remove_art` | A picture, video, text, shape, drawn line (points, curves, dashes, arrows, drawing itself on) or chart (bar, stacked, line, pie, doughnut, or a gauge with a needle; flat or 3D, growing in as it comes on, one data point called out if you like) in a scene; a backdrop at the back; any layer setting too. |
| `update_layer` | Change a puppet or piece of art already in a scene: place, size, rotation, opacity, Scale Y, flip, in / out, transitions, blend mode, mask (clipped to another layer), effects (shadow, glow, blur, toon, silhouette, RGB split, reflection, echo, thermal vision, CRT screen, blueprint, night vision, liquid glass, on fire, electric, metallic, frozen, X-ray… 56 of them), switched off, starts hidden, locked, its place in the stack, a puppet's habits (blink, idle, follow), and art's own look (a text's words and style, a shape, a line, a chart's data, a picture's file). |
| `set_keyframes` | Animate any property over a scene: place, scale, rotation, opacity, any effect setting, and art's look (text colour and reveal, shape fill, line trim, chart grow and call-out…), each key with its easing. |
| `copy_art` | Put a piece of art in other scenes too, as the same piece (the editor's Copy to all scenes). |
| `add_track`, `update_track`, `remove_track` | Music or a sound from the library under a run of scenes: volume, loop, fades, quieter under dialogue. |
| `delete_asset`, `search_google_fonts` | Delete art, a sound or an added font: with `show` from that show only (the file goes when no other show has it), else everywhere; find a Google Fonts family to add. |
| `validate_show` | The whole show checked. |
| `list_effects`, `get_effect` | The custom effects in the library (layer effects, layer transitions, stage looks, stage events, scene transitions), and one effect's whole definition. |
| `create_effect`, `delete_effect` | Save a custom effect to the library (`overwrite` to replace one): a recipe of the built-in pieces, and for layer effects and looks an SVG filter of its own, checked first. It is marked ★ in the editor, where the Effect explorer can also edit, duplicate and delete it (and make new ones by hand), and can be used in any show. Shows keep a copy of the effects they use, so deleting one from the library does not break them. |

Everything goes through the server's HTTP API, never its files, so its checks, storage sync and the open editor pages all stay in step. A tool sends only the items it changed (scenes, cast members, tracks), and the server puts them into the show as it is at that moment (`PATCH /api/shows`, `shared/show-merge.mjs`). So several AI sessions and the editor can work on different scenes of one show at the same time. If two change the same scene, the tool reads it again and redoes its change on the new version; the editor asks which version of that scene to keep. Name scenes by id when others are editing: numbers shift.

## How it is built

- `mcp/protocol.mjs`: MCP messages (tools, resources, prompts), and the stdio transport.
- `mcp/tools.mjs`: the tools, resources (the guides and catalog) and prompts, for both ways in.
- `mcp/server.mjs`: the stdio server. `mcp/http.mjs`: the `/mcp` endpoint in `server.mjs`. `oauth.mjs`: OAuth for it.
- `mcp/api.mjs`: the tools' way to the server's HTTP API.
- `upload-links.mjs`: upload links (`POST /api/upload-links` makes one for a signed-in caller; `PUT /api/upload/<token>` takes the file without a sign-in, once, within 15 minutes, and passes it to `/api/art`, `/api/audio` or `/api/fonts`). Signed with `SESSION_SECRET`.
- `mcp/shows.mjs`: reading, changing and checking shows (the format is app.js's).
- `shared/catalog.mjs`: the tables the editor and the MCP tools share (`XPROPS`, `SPROPS`, `STAGE_EVENTS`, `EVENT_TAGS`, `BLENDS`, `SHAPES`, `FONTS`, `TRANS_DUR`, `TRANSITIONS`, `SCENE_TRANS`, `SCENE_DIRS`, `STAGE_SPOTS`, `LIMITS`, `EASES`). app.js imports them and so does the MCP server, so the two never drift. Plain data only: no DOM, no editor state.
- `mcp/catalog.mjs`: the action names and the `[action]` checker. Spots, transitions and stage events come from `shared/catalog.mjs`; the stage verbs are copied from app.js: keep them in step.
- `mcp/looks.mjs`: effects, keyframable properties, blend modes, stage looks, shapes, fonts and limits, from `shared/catalog.mjs` with the labels and help stripped.
- `mcp/render.mjs` + `render.html` / `render.js`: a headless browser opens `/render.html`, which poses copies of the puppet with the real `puppet.js` and freezes them, and takes a PNG.

`render.html` also works by hand: `/render.html?puppet=mochi&view=face` (views: `poses`, `face`, `mouths`, `gestures`).
