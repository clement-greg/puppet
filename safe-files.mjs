// Saving files so that a fault on the disk (a network share, in production) can't lose one, and earlier versions of each show.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); // (saves are synchronous, so nothing else writes in between)

/** Write text to file, whole or not at all. Its half-written file has a name of its own, so two servers saving at once (one starting as another stops)
 *  can't take each other's; and it is checked afterwards, and tried again if the disk failed. Throws if it can't be saved. */
export function writeSafe(file, text, { tries = 4, wait = 40 } = {}) {
  const buf = Buffer.from(text);
  for (let n = 1; ; n++) {
    const tmp = `${file}.${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, file);
      if (fs.statSync(file).size !== buf.length) throw new Error('it is not the size it should be');
      return;
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch { /* not there */ }
      if (n >= tries) throw e;
      console.warn(`[save] ${path.basename(file)}: ${e.message} (trying again)`);
      pause(wait * 2 ** (n - 1));
    }
  }
}

/** Earlier versions of shows: dir/<show id>/<when it was saved>.json. One is kept at most every `gap` ms of saving; the last `recent` stay, and the last of each day for `days`. */
export function createVersions(dir, { gap = 10 * 60_000, recent = 20, days = 14 } = {}) {
  const idOk = (id) => /^[\w-]{1,80}$/.test(String(id ?? ''));
  const stamp = (ms) => new Date(ms).toISOString().replace(/[:.]/g, '-');
  const timeOf = (at) => Date.parse(at.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d\d\d)Z$/, 'T$1:$2:$3.$4Z'));
  /** Newest first: [{ at, time }]. */
  function list(id) {
    if (!idOk(id)) return [];
    let names = [];
    try { names = fs.readdirSync(path.join(dir, id)); } catch { return []; }
    return names.filter((n) => n.endsWith('.json')).map((n) => ({ at: n.slice(0, -5), time: timeOf(n.slice(0, -5)) })).filter((v) => v.time).sort((a, b) => b.time - a.time);
  }
  const fileOf = (id, at) => path.join(dir, id, at + '.json');
  return {
    list,
    /** A version's file, or null if there is none. */
    file: (id, at) => (list(id).some((v) => v.at === at) ? fileOf(id, at) : null),
    /** file is about to be saved over: keep it as it is, if the last kept is old enough. Returns the files { made, dropped }. */
    keep(id, file) {
      const made = [], dropped = [];
      if (!idOk(id)) return { made, dropped };
      const had = list(id), time = Math.floor(fs.statSync(file).mtimeMs);
      if (had.length && time - had[0].time < gap) return { made, dropped };
      const to = fileOf(id, stamp(time));
      writeSafe(to, fs.readFileSync(file));
      made.push(to);
      const seen = new Set();
      list(id).forEach((v, i) => {
        const day = v.at.slice(0, 10), first = !seen.has(day);
        seen.add(day);
        if (i < recent || (first && time - v.time < days * 86400_000)) return;
        try { fs.unlinkSync(fileOf(id, v.at)); dropped.push(fileOf(id, v.at)); } catch { /* already gone */ }
      });
      return { made, dropped };
    },
  };
}
