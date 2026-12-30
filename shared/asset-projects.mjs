// Which show (project) each art and sound file belongs to. The files themselves stay together in art/ and audio/, each with a name of its
// own, so a file can be in several shows without a copy of it, and what a show says about its art never has to change.
//
//   data/assets.json = { "<show id>": { art: ['beach.png', …], audio: ['tune.mp3', …] } }
//
// A file joins a show when it is uploaded to it, imported from another show, or used in it (seen when the show is saved). It stays until it
// is deleted from that show, even when no scene uses it any more.
//
//   createAssetProjects({ read, write })   read() → the object above or null; write(object) saves it

export const ASSET_KINDS = ['art', 'audio'];
const okId = (id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);

/** The library files a show uses: { art: [file…], audio: [file…] }. */
export function filesUsed(comp) {
  const names = (list) => [...new Set(list.map((x) => x?.file).filter((f) => f && typeof f === 'string'))];
  return { art: names((comp?.scenes || []).flatMap((s) => s?.art || [])), audio: names(comp?.tracks || []) };
}

export function createAssetProjects({ read, write }) {
  const shows = new Map(); // show id → { art: Set, audio: Set }
  function load() {
    shows.clear();
    for (const [id, v] of Object.entries(read() || {})) if (okId(id)) shows.set(id, { art: new Set(v?.art || []), audio: new Set(v?.audio || []) });
  }
  load();
  const save = () => write(Object.fromEntries([...shows].map(([id, v]) => [id, { art: [...v.art], audio: [...v.audio] }])));

  /** Put files in a show. files: { art: […], audio: […] } */
  function add(id, files) {
    if (!okId(id)) return;
    let changed = !shows.has(id);
    if (changed) shows.set(id, { art: new Set(), audio: new Set() });
    const s = shows.get(id);
    for (const kind of ASSET_KINDS) for (const f of files?.[kind] || []) if (!s[kind].has(f)) { s[kind].add(f); changed = true; }
    if (changed) save();
  }
  return {
    okId, add,
    /** What is saved was changed elsewhere (or a save of it failed): read it again. */
    reload: load,
    has: (id) => shows.has(id),
    /** A show was saved: the files it uses are its own. */
    note: (comp) => add(comp?.id, filesUsed(comp)),
    /** A show's files: { art, audio } */
    filesOf: (id) => ({ art: [...(shows.get(id)?.art || [])], audio: [...(shows.get(id)?.audio || [])] }),
    /** The ids of the shows a file is in. */
    showsOf: (kind, file) => [...shows].filter(([, v]) => v[kind].has(file)).map(([id]) => id),
    /** Take a file out of one show, or (no id: the file is gone) out of all of them. */
    remove(kind, file, id = null) {
      let changed = false;
      for (const [k, v] of shows) if (id === null || k === id) changed = v[kind].delete(file) || changed;
      if (changed) save();
    },
  };
}
