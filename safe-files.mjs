// Saving files so that a fault on the disk (a network share, in production) can't lose one, and earlier versions of each show.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); // (saves are synchronous, so nothing else writes in between)

/** Write buf into file itself, without a rename. If it doesn't read back as it should, what was there before is put back, and this throws. */
function writeInPlace(file, buf) {
  const put = (b) => {
    const fd = fs.openSync(file, fs.constants.O_RDWR | fs.constants.O_CREAT, 0o666); // (not emptied first: until the new bytes are in, the old ones are)
    try {
      for (let at = 0; at < b.length;) at += fs.writeSync(fd, b, at, b.length - at, at);
      fs.ftruncateSync(fd, b.length);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    if (!fs.readFileSync(file).equals(b)) throw new Error('it does not read back as it was written');
  };
  let old = null;
  try { old = fs.readFileSync(file); } catch (e) { if (e.code !== 'ENOENT') throw e; } // (there but unreadable: it couldn't be put back, so it is left alone)
  try { put(buf); } catch (e) {
    try { if (old) put(old); else fs.unlinkSync(file); } catch (e2) { if (old) console.error(`[save] ${path.basename(file)}: what was there could not be put back: ${e2.message}`); }
    throw e;
  }
}

/** Write text to file, whole or not at all. Its half-written file has a name of its own, so two servers saving at once (one starting as another stops)
 *  can't take each other's; and it is checked afterwards, and tried again if the disk failed. If the disk goes on refusing to put it in place (the network
 *  share in production has answered every rename of one show with ENOENT), it is written into the file itself. Throws if it can't be saved. */
export function writeSafe(file, text, { tries = 4, wait = 40 } = {}) {
  const buf = Buffer.from(text), name = path.basename(file);
  for (let n = 1; ; n++) {
    const tmp = `${file}.${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, file);
      if (fs.statSync(file).size !== buf.length) throw new Error('it is not the size it should be');
      return;
    } catch (e) {
      const there = (f) => (fs.existsSync(f) ? 'there' : 'not there'), seen = `new copy ${there(tmp)}, file ${there(file)}`; // (which of the two the disk lost)
      try { fs.unlinkSync(tmp); } catch { /* not there */ }
      if (n < tries) {
        console.warn(`[save] ${name}: ${e.message} (${seen}; trying again)`);
        pause(wait * 2 ** (n - 1));
        continue;
      }
      try { writeInPlace(file, buf); } catch (e2) {
        console.error(`[save] ${name}: not saved. ${e.message} (${seen}); written in place: ${e2.message}`);
        throw e;
      }
      console.warn(`[save] ${name}: ${e.message} (${seen}); saved by writing it in place`);
      return;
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
