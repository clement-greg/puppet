// What people save and upload is kept in blob storage, and nowhere else. Run: node --test test/*.test.mjs
// Each test runs the real server from a copy of the app, against a stand-in for Azure (fake-azure.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fakeAzure } from './fake-azure.mjs';

const APP = path.join(import.meta.dirname, '..');
const KEPT = ['data', 'art', 'audio', 'fonts', '.tts-cache'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => r(port)); }); });

/** A copy of the app as a deploy lays it out, without anyone's files. */
function appCopy(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-test-app-')), skip = new Set(['.git', 'vendor', 'blender', 'node_modules', 'local-assets', '.env', 'backgrounds', '.claude', ...KEPT]);
  fs.cpSync(APP, dir, { recursive: true, filter: (f) => !skip.has(path.relative(APP, f).split(path.sep)[0]) });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const tree = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => { const f = path.join(e.parentPath, e.name), s = fs.statSync(f); return `${path.relative(dir, f)} ${s.size} ${s.mtimeMs}`; }).sort();

async function start(t, dir, az, extra = {}) {
  const port = await freePort(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-test-tmp-'));
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: tmp, PORT: String(port), LIVE_RELOAD: '0', PUPPET_RENDER: '0', ...az?.env, ...extra };
  const p = spawn(process.execPath, ['server.mjs'], { cwd: dir, env });
  let log = '';
  p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  const exited = new Promise((r) => p.on('exit', (code) => r(code)));
  const url = `http://127.0.0.1:${port}`;
  const s = {
    tmp, url, exited, log: () => log,
    stop: async (sig = 'SIGTERM') => { if (p.exitCode === null && p.signalCode === null) p.kill(sig); return exited; },
    async call(method, at, body, raw = false) {
      const r = await fetch(url + at, { method, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
      const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
      return { status: r.status, data };
    },
  };
  t.after(async () => { await s.stop('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); });
  for (let i = 0; i < 300; i++) {
    if (/PuppetMaster on/.test(log)) return s;
    if (p.exitCode !== null) break;
    await wait(50);
  }
  s.failed = true;
  return s;
}
async function azure(t, o) { const az = await fakeAzure(o); t.after(() => az.stop()); return az; }
const show = (id, name, texts = ['one', 'two']) => ({ id, name, scenes: texts.map((x, i) => ({ id: `s${i}`, name: x, art: [], cast: [] })), tracks: [] });
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(3000, 7)]);
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(500, 1)]), TTF = Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.alloc(300, 2)]);
const puppet = { manifest: { ...JSON.parse(fs.readFileSync(path.join(APP, 'puppets/ada/puppet.json'), 'utf8')), id: 'zed', name: 'Zed' }, svg: fs.readFileSync(path.join(APP, 'puppets/ada/puppet.svg'), 'utf8') };

test('everything saved is in the container when it is answered, none of it in the app folder, and a new server has it all', { concurrency: false }, async (t) => {
  const az = await azure(t, { pageSize: 7 }), dir = appCopy(t), before = tree(dir), a = await start(t, dir, az);
  assert.ok(!a.failed, a.log());
  const ok = async (...x) => { const r = await a.call(...x); assert.equal(r.status, 200, `${x[0]} ${x[1]}: ${JSON.stringify(r.data)}`); return r.data; };
  await ok('PUT', '/api/shows?path=Big%20%26%20small%2FNight%20one', show('show1', 'Night one'));
  assert.equal(az.json('data/shows/Big & small/Night one.json').id, 'show1');
  const art = await ok('POST', '/api/art?name=beach&show=show1', PNG, true);
  assert.deepEqual(az.blobs.get('art/beach.png').body, PNG);
  assert.deepEqual(az.json('data/assets.json').show1.art, ['beach.png']);
  assert.equal((await ok('POST', '/api/art?name=beach', PNG, true)).file, 'beach-2.png');
  await ok('POST', '/api/audio?name=tune&show=show1', MP3, true); assert.ok(az.blobs.has('audio/tune.mp3'));
  await ok('POST', '/api/fonts?name=Mine.ttf', TTF, true); assert.equal(az.json('fonts/fonts.json')[0].family, 'Mine'); assert.equal(az.names('fonts/').length, 2);
  await ok('PATCH', '/api/store/settings', { volume: 3 }); assert.equal(az.json('data/settings.json').volume, 3);
  await ok('POST', '/api/shows/folder', { path: 'Empty' }); assert.ok(az.blobs.has('data/shows/Empty/.keep'));
  await ok('POST', '/api/puppets', puppet); assert.deepEqual(az.names('puppets/zed/'), ['puppets/zed/puppet.json', 'puppets/zed/puppet.svg']);
  await ok('POST', '/api/shows/move', { items: [{ from: 'Big & small', to: 'Moved', folder: true }] });
  assert.deepEqual(az.names('data/shows/Big'), []); assert.ok(az.blobs.has('data/shows/Moved/Night one.json'));
  await ok('PUT', '/api/shows?path=Gone', show('show2', 'Gone'));
  await ok('DELETE', '/api/shows?path=Gone'); assert.ok(!az.blobs.has('data/shows/Gone.json')); assert.equal(az.names('data/shows/.trash/').length, 2);
  await ok('DELETE', '/api/art/beach-2.png'); assert.ok(!az.blobs.has('art/beach-2.png'));
  assert.deepEqual(tree(dir), before, 'the app folder changed');
  const got = await fetch(a.url + art.url); assert.deepEqual(Buffer.from(await got.arrayBuffer()), PNG); assert.match(got.headers.get('cache-control'), /immutable/);
  const listA = (await a.call('GET', '/api/shows')).data;
  assert.equal(await a.stop(), 0);
  assert.deepEqual(fs.readdirSync(a.tmp), [], 'the working copy was left behind');

  const dir2 = appCopy(t), b = await start(t, dir2, az), listB = (await b.call('GET', '/api/shows')).data; // (another machine, nothing in common)
  assert.deepEqual(listB, listA);
  assert.equal((await b.call('GET', '/api/art')).data[0].url, art.url);
  assert.equal((await b.call('GET', '/api/fonts')).data[0].family, 'Mine');
  assert.ok((await b.call('GET', '/api/puppets')).data.some((p) => p.id === 'zed'));
  assert.ok((await b.call('GET', '/api/puppets')).data.some((p) => p.id === 'ada'));
  assert.equal((await b.call('DELETE', '/api/puppets/zed')).status, 200); assert.deepEqual(az.names('puppets/'), []);
  assert.equal((await b.call('GET', '/data/shows/Moved/Night%20one.json')).status, 404);
});

test('a save the storage refuses is an error, and changes nothing', async (t) => {
  const az = await azure(t), s = await start(t, appCopy(t), az);
  await s.call('PUT', '/api/shows?path=Mine', show('show1', 'Mine')); await s.call('POST', '/api/fonts?name=Mine.ttf', TTF, true);
  const list = (await s.call('GET', '/api/shows')).data, names = az.names(), text = az.text('data/shows/Mine.json');
  az.fault = (m) => (m === 'PUT' ? 'forbidden' : null);
  const all = [['PUT', '/api/shows?path=Mine', show('show1', 'Mine', ['changed'])], ['PUT', '/api/shows?path=New', show('show9', 'New')], ['POST', '/api/art?name=x', PNG, true], ['POST', '/api/audio?name=x', MP3, true],
    ['POST', '/api/fonts?name=Other.ttf', TTF, true], ['PATCH', '/api/store/settings', { a: 1 }], ['DELETE', '/api/shows?path=Mine'], ['POST', '/api/shows/move', { items: [{ from: 'Mine', to: 'Else/Mine' }] }], ['POST', '/api/puppets', puppet], ['DELETE', '/api/fonts/Mine']];
  for (const c of all) { const r = await s.call(...c); assert.equal(r.status, 503, `${c[0]} ${c[1]} ${JSON.stringify(r.data)}`); assert.match(r.data.error, /not saved/); }
  assert.deepEqual((await s.call('GET', '/api/shows')).data, list);
  assert.equal((await s.call('GET', '/api/store')).data.settings, null);
  assert.deepEqual((await s.call('GET', '/api/art')).data, []); assert.equal((await s.call('GET', '/api/fonts')).data.length, 1);
  assert.ok(!(await s.call('GET', '/api/puppets')).data.some((p) => p.id === 'zed'));
  assert.deepEqual(az.names(), names); assert.equal(az.text('data/shows/Mine.json'), text);
  az.fault = null;
  for (const c of all.slice(0, 6)) assert.equal((await s.call(...c)).status, 200);
});

test('half a change is taken back: a move whose delete fails', async (t) => {
  const az = await azure(t), s = await start(t, appCopy(t), az);
  await s.call('PUT', '/api/shows?path=A', show('show1', 'A'));
  az.fault = (m, n) => (m === 'DELETE' && n === 'data/shows/A.json' ? 'forbidden' : null);
  const r = await s.call('PUT', '/api/shows?path=B', show('show1', 'B'));
  assert.equal(r.status, 503);
  assert.deepEqual(az.names('data/shows/').filter((n) => !n.includes('/.')), ['data/shows/A.json']);
  assert.equal(az.json('data/shows/A.json').name, 'A');
  az.fault = null;
  assert.equal((await s.call('PUT', '/api/shows?path=B', show('show1', 'B'))).status, 200);
  assert.deepEqual(az.names('data/shows/').filter((n) => !n.includes('/.')), ['data/shows/B.json']);
});

test('a short outage, and an answer that is lost, are got over', async (t) => {
  const az = await azure(t), s = await start(t, appCopy(t), az);
  let n = 0;
  az.fault = (m, name) => (m === 'PUT' && name === 'data/shows/A.json' ? (++n === 1 ? 'down' : n === 2 ? 'lost' : null) : null);
  assert.equal((await s.call('PUT', '/api/shows?path=A', show('show1', 'A'))).status, 200);
  assert.equal(n, 3);
  assert.equal((await s.call('PATCH', '/api/shows', { id: 'show1', patch: { set: {} } })).status < 500, true);
  assert.equal(az.json('data/shows/A.json').id, 'show1');
});

test('two servers at once, as in a deploy: no save is lost', async (t) => {
  const az = await azure(t), dir = appCopy(t), [a, b] = await Promise.all([start(t, dir, az), start(t, dir, az)]);
  az.fault = () => Math.floor(Math.random() * 15);
  const keys = [];
  await Promise.all([a, b].flatMap((s, i) => Array.from({ length: 5 }, async (_, w) => {
    for (let k = 0; k < 8; k++) { const key = `k${i}_${w}_${k}`; const r = await s.call('PATCH', '/api/store/settings', { [key]: 1 }); if (r.status === 200) keys.push(key); else assert.equal(r.status, 503); }
  })));
  const uploads = (await Promise.all([a, b, a, b].map((s, i) => s.call('POST', `/api/art?name=same&show=sh${i}`, Buffer.concat([PNG, Buffer.from([i])]), true)))).map((r) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data.file; });
  az.fault = null;
  const saved = az.json('data/settings.json');
  assert.deepEqual(keys.filter((k) => !saved[k]), []);
  assert.ok(keys.length > 60, `only ${keys.length} of 80 saved`);
  assert.equal(new Set(uploads).size, 4); assert.equal(az.names('art/').length, 4);
  uploads.forEach((f, i) => assert.equal(az.blobs.get('art/' + f).body.at(-1), i, 'two uploads got each other\'s contents'));
  assert.deepEqual(Object.keys(az.json('data/assets.json')).sort(), ['sh0', 'sh1', 'sh2', 'sh3']);
  // what one saves, the other has soon after; an outdated page is told so, whichever server it asks
  const first = (await a.call('PUT', '/api/shows?path=S', show('show1', 'S'))).data;
  await wait(4000);
  assert.equal((await b.call('GET', '/api/shows')).data.shows[0].modified, first.modified);
  const second = await a.call('PUT', `/api/shows?path=S&base=${first.modified}`, show('show1', 'S', ['newer']));
  assert.equal(second.status, 200);
  const late = await b.call('PUT', `/api/shows?path=S&base=${first.modified}`, show('show1', 'S', ['older page']));
  assert.equal(late.status, 409, JSON.stringify(late.data)); assert.equal(az.json('data/shows/S.json').scenes[0].name, 'newer');
});

test('a server that can\'t load everything, or can\'t write, does not start', async (t) => {
  const az = await azure(t), dir = appCopy(t);
  az.set('data/settings.json', '{"a":1}'); az.set('art/x.png', PNG);
  const names = az.names();
  const tries = await Promise.all([
    (async () => { const z = await azure(t); z.set('art/x.png', PNG); z.fault = (m, n) => (m === 'GET' && n === 'art/x.png' ? 'forbidden' : null); return start(t, dir, z); })(),
    (async () => { const z = await azure(t); z.fault = (m) => (m === 'PUT' ? 'forbidden' : null); return start(t, dir, z); })(),
    start(t, dir, null, { WEBSITE_SITE_NAME: 'x' }),
    start(t, dir, az, { STORAGE_ACCOUNT_KEY: Buffer.from('wrong').toString('base64') }),
  ]);
  for (const s of tries) { assert.ok(s.failed); assert.equal(await s.exited, 1); assert.match(s.log(), /\[blob\] not starting/); assert.deepEqual(fs.readdirSync(s.tmp), []); }
  assert.deepEqual(az.names(), names);
});

test('what an earlier version kept in the app folder is moved to the container, once', async (t) => {
  const az = await azure(t), dir = appCopy(t), hour = 3600_000, now = Date.now();
  const file = (n, body, time) => { const f = path.join(dir, n); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); fs.utimesSync(f, time / 1000, time / 1000); };
  file('data/shows/Only here.json', JSON.stringify(show('h', 'Only here')), now - hour);
  file('data/shows/Newer here.json', JSON.stringify(show('n', 'Newer here', ['new'])), now - hour); az.set('data/shows/Newer here.json', JSON.stringify(show('n', 'Newer here', ['old'])), { modified: now - 2 * hour });
  file('data/shows/Older here.json', JSON.stringify(show('o', 'Older here', ['old'])), now - 2 * hour); az.set('data/shows/Older here.json', JSON.stringify(show('o', 'Older here', ['new'])), { modified: now - hour });
  file('art/same.png', PNG, now); const etag = az.set('art/same.png', PNG, { modified: now - hour }); az.set('art/lost here.png', PNG);
  file('art/half.png.12.dl.tmp', 'x', now);
  let s = await start(t, dir, az);
  assert.ok(!s.failed, s.log());
  const first = Object.fromEntries((await s.call('GET', '/api/shows')).data.shows.map((x) => [x.path, x.comp.scenes[0].name]));
  assert.deepEqual(first, { 'Newer here': 'new', 'Older here': 'new', 'Only here': 'one' });
  assert.equal(az.blobs.get('art/same.png').etag, etag); assert.equal((await s.call('GET', '/api/art')).data.length, 2);
  assert.ok(!az.names().some((n) => /tmp/.test(n)));
  await s.call('DELETE', '/api/art/same.png'); await s.stop();
  s = await start(t, dir, az); // (still in the app folder, but it was deleted: it must not come back)
  assert.deepEqual((await s.call('GET', '/api/art')).data.map((x) => x.file), ['lost here.png']); assert.ok(!az.blobs.has('art/same.png'));
});

test('a puppet in the app that is newer than its stored copy is used; otherwise the stored one is', async (t) => {
  const az = await azure(t), dir = appCopy(t), m = JSON.parse(fs.readFileSync(path.join(dir, 'puppets/ada/puppet.json'), 'utf8'));
  const store = (v, name) => { az.set('puppets/ada/puppet.json', JSON.stringify({ ...m, version: v, name })); az.set('puppets/ada/puppet.svg', puppet.svg); };
  store('0.0.1', 'Old Ada');
  let s = await start(t, dir, az);
  assert.equal((await s.call('GET', '/api/puppets')).data.find((p) => p.id === 'ada').name, m.name);
  const mine = { manifest: { ...m, name: 'My Ada', version: '9.0.0' }, svg: puppet.svg };
  assert.equal((await s.call('POST', '/api/puppets?replace=1', mine)).status, 200);
  await s.stop(); s = await start(t, dir, az);
  assert.equal((await s.call('GET', '/api/puppets')).data.find((p) => p.id === 'ada').name, 'My Ada');
});

test('without storage settings, on a developer\'s machine, files are kept beside the app as before', async (t) => {
  const dir = appCopy(t), s = await start(t, dir, null);
  assert.equal((await s.call('PUT', '/api/shows?path=Local', show('l', 'Local'))).status, 200);
  assert.equal((await s.call('POST', '/api/art?name=p', PNG, true)).status, 200); assert.equal((await s.call('POST', '/api/art?name=p', PNG, true)).data.file, 'p-2.png');
  assert.equal((await s.call('PATCH', '/api/store/settings', { a: 1 })).status, 200);
  assert.ok(fs.existsSync(path.join(dir, 'data/shows/Local.json'))); assert.ok(fs.existsSync(path.join(dir, 'art/p.png')));
});
