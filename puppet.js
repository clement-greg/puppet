/*!
 * EdgarPuppet – programmable SVG puppet with lip-sync, blinking, gaze and expressions.
 *
 * The mouth works like a classic replacement-mouth puppet: a set of drawn mouth
 * frames (#mouth-rest, #mouth-AH, …) of which exactly one is shown at a time.
 * Speech sounds map to frames, and frames snap (no morphing), with a short
 * minimum hold so the mouth never flickers.
 *
 *   const edgar = new EdgarPuppet(document.getElementById('edgar'));
 *   await edgar.speak('Hello world!', { voice: '<ElevenLabs voice id>' });   // or edgar.mime(text): silent
 *   edgar.setExpression('happy');
 *   edgar.blink();  edgar.setEyes('closed');  edgar.lookAt(0.5, -0.2);
 *   edgar.setMouth('OH');                 // hold a mouth frame (null to release)
 *   edgar.playVisemes([{ viseme: 'MBP', duration: 90 }, { viseme: 'AI', duration: 160 }]);
 *   edgar.playMouthTrack('0R 190C 270A 688R', audioElement);   // ms + sound-code track
 *   edgar.playMouthCues(rhubarbJson.mouthCues, audioElement);   // Rhubarb Lip Sync output
 *   edgar.speakAudio(audioElementOrUrl);  // lip sync estimated from the audio signal
 *   edgar.listen();                       // lip sync from the microphone
 */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Mouth frames (each is a <g id="mouth-NAME"> layer in the SVG)
  // ---------------------------------------------------------------------------
  const FRAMES = ['rest', 'small', 'AH', 'OH', 'OO', 'EE', 'FV', 'laugh', 'frown', 'pout', 'grimace', 'grin'];
  // how open each frame is (drives head bob / brow lift)
  const OPENNESS = { rest: 0, small: 0.3, AH: 1, OH: 0.75, OO: 0.35, EE: 0.6, FV: 0.2, laugh: 1, frown: 0, pout: 0.2, grimace: 0.4, grin: 0.8 };
  // Mouths that stay on during speech pauses when the expression uses them
  const HOLD_IN_PAUSES = ['frown', 'pout', 'grimace'];
  const MIN_HOLD = 0.045; // seconds a frame stays up before the next one may replace it

  // Sound (viseme) codes produced by the text rules -> frames
  const VISEME_FRAME = {
    rest: 'rest', MBP: 'rest', AI: 'AH', E: 'EE', S: 'EE', O: 'OH', R: 'OH', U: 'OO',
    FV: 'FV', L: 'AH', TH: 'small', CH: 'small', etc: 'small',
  };
  // Compact track codes: R rest, M lips closed, A AH, E EH, I EE, r ER, O OH, U OO,
  // F FV, L L, S S, X SH, T TH, C other consonants
  const TRACK_FRAME = { R: 'rest', M: 'rest', A: 'AH', E: 'EE', I: 'EE', r: 'OH', O: 'OH', U: 'OO', F: 'FV', L: 'AH', S: 'EE', X: 'small', T: 'small', C: 'small' };
  // Rhubarb Lip Sync mouth codes -> frames
  const RHUBARB = { A: 'rest', B: 'small', C: 'EE', D: 'AH', E: 'OH', F: 'OO', G: 'FV', H: 'AH', X: 'rest' };

  // Expressions: resting mouth, brows, eyes.
  const EXPRESSIONS = {
    neutral:   { mouth: 'rest',    browY: 0,   browRot: 0,   eyeOpen: 1,    pupil: 1 },
    happy:     { mouth: 'laugh',   browY: -5,  browRot: -4,  eyeOpen: 0.88, pupil: 1.05 },
    grin:      { mouth: 'grin',    browY: -6,  browRot: -4,  eyeOpen: 0.85, pupil: 1 },
    proud:     { mouth: 'EE',      browY: -4,  browRot: 0,   eyeOpen: 0.85, pupil: 1 },
    surprised: { mouth: 'OH',      browY: -15, browRot: 0,   eyeOpen: 1.15, pupil: 0.7 },
    curious:   { mouth: 'small',   browY: -8,  browRot: 6,   eyeOpen: 1,    pupil: 1 },
    angry:     { mouth: 'grimace', browY: 7,   browRot: 15,  eyeOpen: 0.78, pupil: 0.9 },
    sad:       { mouth: 'frown',   browY: -3,  browRot: -14, eyeOpen: 0.75, pupil: 1.05 },
    worried:   { mouth: 'pout',    browY: -6,  browRot: -12, eyeOpen: 0.95, pupil: 0.95 },
    sleepy:    { mouth: 'small',   browY: 3,   browRot: -3,  eyeOpen: 0.42, pupil: 1 },
  };

  // ---------------------------------------------------------------------------
  // Limb rig. Every limb is a rubber-hose line root → joint → end (a curve that
  // passes through the joint), with a hand/foot layer that follows the end and
  // turns with the forearm/shin. L/R = viewer's left/right.
  //   pose for a limb: { e:[x,y] joint (elbow/knee), w:[x,y] end (wrist/ankle), rot: extra hand/foot turn° }
  // ---------------------------------------------------------------------------
  const LIMBS = {
    armL: { line: 'left-arm',  end: 'right-hand', s: [81.05, 207.85],  e: [40, 245],  w: [66.79, 286.58] },
    armR: { line: 'right-arm', end: 'left-hand',  s: [288.52, 203.58], e: [330, 240], w: [319.52, 284.58] },
    legL: { line: 'left-leg',  end: 'left-foot',  s: [126, 318], e: [131, 372], w: [119, 414] },
    legR: { line: 'right-leg', end: 'right-foot', s: [266, 318], e: [272, 368], w: [260, 411] },
  };
  const LIMB_NAMES = Object.keys(LIMBS);

  const wave = (t, hz) => Math.sin((t / 1000) * Math.PI * 2 * hz);
  const pos = (v) => Math.max(0, v);
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

  /** Middle-finger pose for one arm ('R' = viewer's right): raise, jab twice, hold, lower. */
  function flipOffPose(t, d, side) {
    const up = Math.max(0, Math.min(1, t / 220, (d - t) / 280));
    const jab = (t > 220 && t < 520 ? Math.sin(((t - 220) / 300) * Math.PI) : 0) + (t > 620 && t < 900 ? 0.6 * Math.sin(((t - 620) / 280) * Math.PI) : 0);
    const R = side === 'R';
    const name = R ? 'armR' : 'armL';
    const rest = LIMBS[name];
    const e = mix(rest.e, R ? [370, 226] : [6, 230], up);
    const w = mix(rest.w, R ? [354, 156] : [22, 160], up);
    return {
      [name]: { e, w: [w[0], w[1] - 10 * jab], rot: (R ? 10 : -10) * up },
      hand: { [name]: up > 0.2 ? 'bird' : 'open' },
      root: { rot: (R ? -1 : 1) * 2 * up, y: -2 * jab },
      face: { browY: 6 * up, browRot: 13 * up }, // mouth left to the script
    };
  }

  /** Finger-wag pose for one arm ('R' = viewer's right): raise, wag ~3 Hz, lower. */
  function fingerWagPose(t, d, side) {
    const up = Math.max(0, Math.min(1, t / 240, (d - t) / 280));
    const k = Math.max(0, Math.min(1, (t - 200) / 120)) * Math.max(0, Math.min(1, (d - t) / 280));
    const s = Math.sin(((t - 200) / 1000) * Math.PI * 2 * 3) * k;   // wag
    const R = side === 'R';
    const name = R ? 'armR' : 'armL';
    const rest = LIMBS[name];
    const e = mix(rest.e, R ? [372, 224] : [4, 228], up);
    const w = mix(rest.w, R ? [358, 152] : [18, 156], up);
    return {
      [name]: { e, w: [w[0] + 4 * s, w[1] + Math.abs(s) * 2], rot: (R ? 10 : -10) * up + 20 * s },
      hand: { [name]: up > 0.15 ? 'point' : 'open' },
      root: { rot: -1.2 * s },
      face: { browY: 5 * up, browRot: 9 * up }, // mouth left to the script
    };
  }

  /** A pointing pose with a little forward jab just after the arm arrives. */
  function pointPose(t, d, pose, arm, dir) {
    const jab = t > 160 && t < 460 ? Math.sin(((t - 160) / 300) * Math.PI) : 0;
    const p = pose[arm];
    return {
      ...pose,
      [arm]: { ...p, e: [p.e[0] + dir[0] * 4 * jab, p.e[1] + dir[1] * 4 * jab], w: [p.w[0] + dir[0] * 12 * jab, p.w[1] + dir[1] * 12 * jab] },
      root: { rot: -dir[0] * 1.5 * jab },
    };
  }

  /** Fist-shake pose for one arm ('R' = viewer's right). Ramps up, shakes ~7 Hz, ramps down. */
  function fistShakePose(t, d, side) {
    const up = Math.max(0, Math.min(1, t / 220, (d - t) / 260));                       // raise / lower
    const k = Math.max(0, Math.min(1, (t - 180) / 120)) * Math.max(0, Math.min(1, (d - t) / 260)); // shake once raised
    const sx = wave(t, 7) * k, sy = wave(t + 35, 7) * k;
    const R = side === 'R';
    const rest = R ? LIMBS.armR : LIMBS.armL;
    const e = mix(rest.e, R ? [366, 204] : [8, 208], up);
    const w = mix(rest.w, R ? [356, 128] : [18, 132], up);
    const name = R ? 'armR' : 'armL';
    return {
      [name]: { e: [e[0] + (R ? 3 : -3) * sx, e[1] + 2 * sy], w: [w[0] + (R ? 7 : -7) * sx, w[1] + 6 * sy], rot: (R ? 1 : -1) * (14 * sx - 6 * up) },
      fist: { [name]: up > 0.15 },
      root: { rot: (R ? -1.5 : 1.5) * up + 0.8 * sx, y: 1.5 * Math.abs(sy) },
      face: { browY: 8 * up, browRot: 16 * up }, // the mouth is left to the script: [fistShake + mouthGrimace] for an angry one
    };
  }

  // Held poses (edgar.hold('handsUp')) – also usable as building blocks.
  const POSES = {
    handsUp:  { armL: { e: [26, 150], w: [44, 62] },    armR: { e: [350, 146], w: [332, 58] } },
    hips:     { armL: { e: [26, 236], w: [72, 262] },   armR: { e: [352, 232], w: [306, 258] } },
    tada:     { armL: { e: [18, 190], w: [-14, 138] },  armR: { e: [358, 186], w: [392, 134] } },
    shrug:    { armL: { e: [34, 238], w: [12, 204] },   armR: { e: [344, 234], w: [366, 198] } },
    pointR:   { armR: { e: [340, 195], w: [388, 186] }, hand: { armR: 'point' } },
    pointL:   { armL: { e: [52, 209], w: [14, 204] }, hand: { armL: 'point' } },
    pointUp:  { armR: { e: [368, 214], w: [358, 132] }, hand: { armR: 'point' } },
    stance:   { legL: { e: [112, 372], w: [92, 414] },  legR: { e: [290, 368], w: [288, 411] } },
  };

  // Gestures: pose(t, dur) is called every frame with elapsed ms. Anything not
  // returned eases back to rest. root = whole body {x, y, rot}; face = {browY}.
  const GESTURES = {
    wave: { dur: 2200, pose: (t) => ({ armR: { e: [352, 182], w: [374 + 8 * wave(t, 2), 104], rot: 25 * wave(t, 2) }, face: { browY: -4 } }) },
    waveLeft: { dur: 2200, pose: (t) => ({ armL: { e: [20, 186], w: [0 - 8 * wave(t, 2), 108], rot: -25 * wave(t, 2) }, face: { browY: -4 } }) },
    raiseHands: { dur: 1800, pose: () => ({ ...POSES.handsUp, face: { browY: -8 } }) },
    cheer: {
      dur: 2200,
      pose: (t) => {
        const b = Math.abs(wave(t, 1.6));
        return { armL: { e: [24, 150 - 8 * b], w: [40, 58 - 14 * b] }, armR: { e: [352, 146 - 8 * b], w: [336, 54 - 14 * b] }, root: { y: -16 * b }, face: { browY: -10 } };
      },
    },
    shrug: { dur: 1600, pose: () => ({ ...POSES.shrug, root: { y: -3 }, face: { browY: -12 } }) },
    // finger point: arm swings out, a quick jab toward the target, then holds
    point: { dur: 1800, pose: (t, d) => pointPose(t, d, POSES.pointR, 'armR', [1, -0.2]) },
    pointLeft: { dur: 1800, pose: (t, d) => pointPose(t, d, POSES.pointL, 'armL', [-1, -0.2]) },
    // flipping the bird: arm up in front, middle finger raised, a little jab, smug scowl
    flipOff: { dur: 2000, pose: (t, d) => flipOffPose(t, d, 'R') },
    flipOffLeft: { dur: 2000, pose: (t, d) => flipOffPose(t, d, 'L') },
    // head shake ("no") and nod ("yes"): the face slides as if the head turns, the A rocks a little
    headShake: {
      dur: 1600,
      pose: (t, d) => {
        const env = Math.max(0, Math.min(1, t / 150, (d - t) / 250));
        const s = Math.sin((t / 1000) * Math.PI * 2 * 2.6) * env;
        return { head: { x: 11 * s, rot: 2.5 * s }, face: { browY: 3 * env } };
      },
    },
    headNod: {
      dur: 1300,
      pose: (t, d) => {
        const env = Math.max(0, Math.min(1, t / 120, (d - t) / 220));
        const s = pos(Math.sin((t / 1000) * Math.PI * 2 * 2.2)) * env;
        return { head: { y: 9 * s }, root: { y: 2 * s }, face: { browY: -3 * env } };
      },
    },
    // "no, no, no": index finger up beside the face, wagging at the wrist
    fingerWag: { dur: 2000, pose: (t, d) => fingerWagPose(t, d, 'R') },
    fingerWagLeft: { dur: 2000, pose: (t, d) => fingerWagPose(t, d, 'L') },
    pointUp: { dur: 1800, pose: (t, d) => ({ ...pointPose(t, d, POSES.pointUp, 'armR', [0.1, -1]), face: { browY: -8 } }) },
    tada: { dur: 1800, pose: () => ({ ...POSES.tada, face: { browY: -8 } }) },
    hips: { dur: 1800, pose: () => ({ ...POSES.hips }) },
    clap: {
      dur: 2200,
      pose: (t) => {
        const c = (1 - Math.cos((t / 1000) * Math.PI * 2 * 2.2)) / 2; // 0 apart → 1 together
        return { armL: { e: [64, 258], w: [mix([118, 0], [168, 0], c)[0], 236] }, armR: { e: [316, 254], w: [mix([262, 0], [210, 0], c)[0], 234] } };
      },
    },
    // angry fist shake: arm cocked up beside the head, fist clenched, rapid small shakes
    fistShake: { dur: 2000, pose: (t, d) => fistShakePose(t, d, 'R') },
    fistShakeLeft: { dur: 2000, pose: (t, d) => fistShakePose(t, d, 'L') },
    fistShakeBoth: {
      dur: 2000,
      pose: (t, d) => {
        const r = fistShakePose(t, d, 'R'), l = fistShakePose(t + 70, d, 'L');
        return { ...r, ...l, fist: { ...r.fist, ...l.fist }, root: { y: 2 * Math.abs(wave(t, 7)) } };
      },
    },
    kick: { dur: 1000, pose: (t, d) => { const a = Math.sin(Math.PI * t / d); return { legR: { e: [272 + 50 * a, 368 - 30 * a], w: [260 + 112 * a, 411 - 78 * a], rot: -30 * a }, root: { rot: -3 * a } }; } },
    kickLeft: { dur: 1000, pose: (t, d) => { const a = Math.sin(Math.PI * t / d); return { legL: { e: [131 - 50 * a, 372 - 30 * a], w: [119 - 112 * a, 414 - 78 * a], rot: 30 * a }, root: { rot: 3 * a } }; } },
    tapFoot: { dur: 2000, pose: (t) => ({ legR: { rot: -16 * pos(wave(t, 3)) } }) },
    march: {
      dur: 2600,
      pose: (t) => {
        const s = wave(t, 1.1), a = pos(s), b = pos(-s);
        return {
          legL: { e: [131 - 6 * a, 372 - 34 * a], w: [119 - 2 * a, 414 - 40 * a] },
          legR: { e: [272 + 6 * b, 368 - 34 * b], w: [260 + 2 * b, 411 - 40 * b] },
          armL: { e: [40 + 4 * s, 245 - 8 * b], w: [66 + 14 * b, 287 - 26 * b] },
          armR: { e: [330 - 4 * s, 240 - 8 * a], w: [319 - 14 * a, 285 - 26 * a] },
          root: { y: -3 * Math.abs(s) },
        };
      },
    },
    jump: {
      dur: 1200,
      pose: (t) => {
        // crouch → air → land → recover. Crouching lowers the body but keeps feet planted.
        let y = 0, crouch = 0, up = 0;
        if (t < 260) crouch = Math.sin((t / 260) * Math.PI / 2);
        else if (t < 760) { const p = (t - 260) / 500; y = -70 * Math.sin(Math.PI * p); up = Math.sin(Math.PI * p); crouch = pos(1 - p * 4); }
        else crouch = Math.sin(((t - 760) / 440) * Math.PI);
        const dy = 12 * crouch;
        return {
          root: { y: y + dy },
          legL: { e: [131 - 16 * crouch - 6 * up, 372 - dy / 2 - 10 * up], w: [119 - 4 * up, 414 - dy - 16 * up], rot: 8 * up },
          legR: { e: [272 + 16 * crouch + 6 * up, 368 - dy / 2 - 10 * up], w: [260 + 4 * up, 411 - dy - 16 * up], rot: -8 * up },
          armL: { e: mix([40, 245], [26, 150], up), w: mix([66.8, 286.6], [44, 62], up) },
          armR: { e: mix([330, 240], [350, 146], up), w: mix([319.5, 284.6], [332, 58], up) },
          face: { browY: -10 * up },
        };
      },
    },
    dance: {
      dur: 3600,
      pose: (t) => {
        const s = wave(t, 1), a = pos(s), b = pos(-s), q = Math.abs(wave(t, 2));
        return {
          root: { x: 10 * s, y: -5 * q, rot: 4 * s },
          armL: { e: mix([40, 245], [22, 160], a), w: mix([66.8, 286.6], [30, 80], a), rot: -20 * a },
          armR: { e: mix([330, 240], [354, 156], b), w: mix([319.5, 284.6], [346, 76], b), rot: 20 * b },
          legL: { e: [131 - 14 * a, 372 - 16 * a], w: [119 - 4 * a, 414 - 18 * a] },
          legR: { e: [272 + 14 * b, 368 - 16 * b], w: [260 + 4 * b, 411 - 18 * b] },
          face: { browY: -5 * q },
        };
      },
    },
  };
  GESTURES.hello = GESTURES.wave;

  // ---------------------------------------------------------------------------
  // Text -> sound codes (lightweight English spelling rules; no dictionary needed)
  // ---------------------------------------------------------------------------
  const RULES = [
    ['tion', ['CH', 'AI', 'etc']], ['sion', ['CH', 'AI', 'etc']], ['ough', ['O']], ['eigh', ['E']],
    ['igh', ['AI', 'E']], ['th', ['TH']], ['sh', ['CH']], ['ch', ['CH']], ['ph', ['FV']], ['wh', ['U']],
    ['ck', ['etc']], ['ng', ['etc']], ['qu', ['etc', 'U']], ['oo', ['U']], ['ee', ['E']], ['ea', ['E']],
    ['ai', ['AI', 'E']], ['ay', ['AI', 'E']], ['oa', ['O']], ['ou', ['AI', 'U']], ['ow', ['O', 'U']],
    ['oi', ['O', 'E']], ['oy', ['O', 'E']], ['au', ['O']], ['aw', ['O']], ['ew', ['E', 'U']],
    ['ie', ['E']], ['ei', ['E']], ['er', ['R']], ['ir', ['R']], ['ur', ['R']], ['or', ['O', 'R']], ['ar', ['AI', 'R']],
    ['ce', ['S', 'E']], ['ci', ['S', 'E']], ['cy', ['S', 'E']],
  ].sort((a, b) => b[0].length - a[0].length);
  const SINGLE = {
    a: 'AI', b: 'MBP', c: 'etc', d: 'etc', e: 'E', f: 'FV', g: 'etc', h: null, i: 'E', j: 'CH', k: 'etc',
    l: 'L', m: 'MBP', n: 'etc', o: 'O', p: 'MBP', q: 'etc', r: 'R', s: 'S', t: 'etc', u: 'U', v: 'FV',
    w: 'U', x: 'S', y: 'E', z: 'S',
  };
  const LONG_VOWEL = { a: ['AI', 'E'], i: ['AI', 'E'], o: ['O', 'U'], u: ['U'], e: ['E'] };
  const isVowel = (c) => /[aeiouy]/.test(c || '');
  const WEIGHT = { AI: 1.4, E: 1.2, O: 1.4, U: 1.3, MBP: 1.0, FV: 1.0, L: 0.9, TH: 0.9, CH: 1.0, R: 0.9, S: 0.9, etc: 0.75, rest: 1 };
  const MS_PER_UNIT = 88; // at rate 1.0; adapted at runtime from real speech timing

  function wordToVisemes(raw) {
    let w = String(raw).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!w) return [];
    if (/^\d+$/.test(w)) return w.split('').flatMap(() => ['etc', 'AI', 'etc']);
    if (w === 'i') return ['AI', 'E'];
    if (w === 'a') return ['AI'];
    if (w === 'you') return ['E', 'U'];

    let longIdx = -1;
    if (w.length > 3 && w.endsWith('e') && !isVowel(w[w.length - 2]) && isVowel(w[w.length - 3])) {
      longIdx = w.length - 3; // magic "e": make → m-AY-k
      w = w.slice(0, -1);
    }

    const out = [];
    let i = 0;
    while (i < w.length) {
      if (i === longIdx && LONG_VOWEL[w[i]]) { out.push(...LONG_VOWEL[w[i]]); i++; continue; }
      const rule = RULES.find(([g]) => w.startsWith(g, i));
      if (rule) { out.push(...rule[1]); i += rule[0].length; continue; }
      const c = w[i];
      if (!isVowel(c) && c === w[i - 1]) { i++; continue; } // doubled consonant
      let v = SINGLE[c];
      if (c === 'u' && w[i + 1] && !isVowel(w[i + 1]) && (!w[i + 2] || !isVowel(w[i + 2]))) v = 'AI'; // "but"
      if (v) out.push(v);
      i++;
    }
    return out.filter((v, k) => v !== out[k - 1]);
  }

  /** Timed sound codes for text: [{viseme, duration}] (used when the TTS gives no word timing). */
  function textToTimeline(text, rate = 1, scale = 1) {
    const unit = (MS_PER_UNIT * scale) / rate;
    const items = [];
    const tokens = String(text).match(/[A-Za-z0-9']+|[,;:]|[.!?]+|—|\s+/g) || [];
    for (const tok of tokens) {
      if (/^[,;:—]$/.test(tok)) items.push({ viseme: 'rest', duration: 200 / rate });
      else if (/^[.!?]+$/.test(tok)) items.push({ viseme: 'rest', duration: 420 / rate });
      else if (/^\s+$/.test(tok)) continue;
      else for (const v of wordToVisemes(tok)) items.push({ viseme: v, duration: WEIGHT[v] * unit });
    }
    return items;
  }

  function splitSentences(text) {
    const parts = String(text).match(/[^.!?]+[.!?]*["')\]]*\s*/g) || [String(text)];
    const out = [];
    for (const p of parts) {
      if (out.length && (out[out.length - 1].length + p.length) < 180) out[out.length - 1] += p;
      else out.push(p);
    }
    return out.map((s) => s.trim()).filter(Boolean);
  }

  const toFrame = (v) => (FRAMES.includes(v) ? v : VISEME_FRAME[v] || 'rest');

  /**
   * ElevenLabs character alignment → mouth cues [{t, frame}] (seconds).
   * Each word's real time span is split across its sounds by weight; gaps
   * between words longer than 70 ms close the mouth.
   */
  function alignmentToCues(al, lead = 0.04) {
    const ch = al.characters, st = al.character_start_times_seconds, en = al.character_end_times_seconds;
    const cues = [];
    const isW = (c) => /[A-Za-z0-9']/.test(c);
    let i = 0, lastEnd = 0;
    while (i < ch.length) {
      if (ch[i] === '<') { while (i < ch.length && ch[i] !== '>') i++; i++; continue; } // <break …/> markup
      if (!isW(ch[i])) { i++; continue; }
      let j = i, word = '';
      while (j < ch.length && isW(ch[j])) word += ch[j++];
      const ws = st[i], we = en[j - 1];
      if (cues.length && ws - lastEnd > 0.07) cues.push({ t: lastEnd, frame: 'rest' });
      const vs = wordToVisemes(word);
      const total = vs.reduce((a, v) => a + WEIGHT[v], 0) || 1;
      let t = ws;
      for (const v of vs) { cues.push({ t, frame: toFrame(v) }); t += ((we - ws) * WEIGHT[v]) / total; }
      lastEnd = we;
      i = j;
    }
    cues.push({ t: lastEnd, frame: 'rest' });
    return cues.map((c) => ({ t: Math.max(0, c.t - lead), frame: c.frame }));
  }

  /** Split text into chunks of at most `max` characters at sentence ends (keeps [tags] with their sentence). */
  function chunkText(text, max) {
    const parts = String(text).match(/[^.!?]+[.!?]*["')\]]*\s*/g) || [String(text)];
    const out = [];
    for (const p of parts) {
      if (out.length && out[out.length - 1].length + p.length <= max) out[out.length - 1] += p;
      else out.push(p);
    }
    return out.filter((s) => s.trim());
  }

  const SPEECH_CHUNK = 900; // characters sent to ElevenLabs at a time

  // ---- speech fetched ahead (EdgarPuppet.prepareSpeech): request body → Promise<its answer>, until forgetSpeech ----
  const speechAhead = new Map();
  async function fetchSpeech(endpoint, body) {
    const r = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || `TTS failed (${r.status})`), { status: r.status });
    return data;
  }
  /** One piece of speech from the server, or the one fetched ahead (if that failed, it is asked for again). */
  async function requestSpeech(endpoint, req) {
    const body = JSON.stringify(req), ahead = speechAhead.get(endpoint + body);
    if (ahead) { try { return await ahead; } catch { /* ask again */ } }
    return fetchSpeech(endpoint, body);
  }
  /** Fetch what speakElevenLabs(text, opts) will need, so it starts at once. */
  async function prepareSpeech(text, { voice, model, endpoint = '/api/tts' } = {}) {
    for (const chunk of chunkText(text, SPEECH_CHUNK)) {
      const { clean } = parseTags(chunk, { breaks: true });
      if (!clean.replace(/<[^>]*>/g, '').trim()) continue; // only a pause
      const body = JSON.stringify({ text: clean, voice, model }), key = endpoint + body;
      if (!speechAhead.has(key)) {
        const p = fetchSpeech(endpoint, body);
        speechAhead.set(key, p);
        p.catch(() => { if (speechAhead.get(key) === p) speechAhead.delete(key); });
      }
      await speechAhead.get(key);
    }
  }

  // ---------------------------------------------------------------------------
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => t * t * (3 - 2 * t);
  const rand = (a, b) => a + Math.random() * (b - a);

  // control point of the quadratic that passes through the joint at its midpoint
  const limbCtrl = (s, e, w) => [2 * e[0] - (s[0] + w[0]) / 2, 2 * e[1] - (s[1] + w[1]) / 2];
  // direction (degrees) the limb arrives at its end point
  const limbAngle = (s, e, w) => { const c = limbCtrl(s, e, w); return (Math.atan2(w[1] - c[1], w[0] - c[0]) * 180) / Math.PI; };

  /** Split "[wave] Hi there!" into clean text and tags placed at character offsets. */
  //   [pause] = 0.5 s, [pause 2] / [pause:1.5s] = that many seconds (max 10)
  const PAUSE_RE = /\[pause(?:[ :]+(\d+(?:\.\d+)?)\s*s?)?\]\s*/gi;
  const pauseSeconds = (arg) => clamp(arg == null || arg === '' ? 0.5 : parseFloat(arg), 0.1, 10);

  /** ElevenLabs break markup for a pause (each <break> may be at most 3 s). */
  function breakMarkup(sec) {
    const out = [];
    for (let left = sec; left > 0.001; left -= 3) out.push(`<break time="${Math.min(3, left).toFixed(1)}s" />`);
    return out.join(' ') + ' ';
  }

  /**
   * Split "[wave] Hi there!" into clean text and tags placed at character offsets.
   * With { breaks: true } (ElevenLabs), [pause N] becomes <break> markup in the text.
   */
  function parseTags(text, { breaks = false } = {}) {
    text = String(text);
    const tags = [];
    const map = []; // map[i]: where clean character i came from in text (break markup → its [pause])
    let clean = '';
    let last = 0;
    const add = (s, src, fixed) => { for (let i = 0; i < s.length; i++) map.push(fixed ? src : src + i); clean += s; };
    // [name], [name arg] ([pause 2], [bg beach]), or a group done together: [wave + kick]
    text.replace(/\[([A-Za-z]+)(?:[ :]+([\w.-]+))?((?:\s*\+\s*[A-Za-z]+(?:[ :]+[\w.-]+)?)*)\s*\]\s*/g, (m, name, arg, more, at) => {
      add(text.slice(last, at), last);
      last = at + m.length;
      if (more) { name = m.trim().slice(1, -1).trim(); arg = ''; } // the group as one tag; _runTag splits it
      if (!more && name.toLowerCase() === 'pause') {
        if (breaks) add((clean && !/\s$/.test(clean) ? ' ' : '') + breakMarkup(pauseSeconds(arg)), at, true);
        else tags.push({ index: clean.length, name: 'pause', seconds: pauseSeconds(arg), src: at });
      } else tags.push({ index: clean.length, name, arg, src: at }); // arg stays text; numeric tags parse it
      return m;
    });
    add(text.slice(last), last);
    map.push(text.length);
    return { clean, tags, map };
  }

  /** "wave + move left" → [{ name: 'wave', arg: '' }, { name: 'move', arg: 'left' }]; a plain name → one part. */
  function groupParts(name) {
    return String(name).split('+').map((p) => /^\s*([A-Za-z]+)(?:[ :]+([\w.-]+))?\s*$/.exec(p)).filter(Boolean).map((m) => ({ name: m[1], arg: m[2] || '' }));
  }

  /** Where each of parts (pieces of text, in order) starts in text, plus base. */
  function locate(parts, text, base = 0) {
    let cur = 0;
    return parts.map((p) => { const i = text.indexOf(p, cur); const at = i < 0 ? cur : i; cur = at + p.length; return base + at; });
  }

  /** Text split at [pause] tags: [{text}, {pause: seconds}, {text}, …] */
  function splitPauses(text) {
    const out = [];
    let last = 0;
    String(text).replace(PAUSE_RE, (m, arg, at) => {
      out.push({ text: text.slice(last, at), start: last });
      out.push({ pause: pauseSeconds(arg), at });
      last = at + m.length;
      return m;
    });
    out.push({ text: String(text).slice(last), start: last });
    return out;
  }

  // [open] [half] [closed] eye states, and [look…] gaze (viewer's left/right) for spoken text
  const EYE_TAGS = { open: 'auto', half: 'half', closed: 'closed', close: 'closed' };
  const LOOK_TAGS = { lookleft: [-0.8, 0], lookright: [0.8, 0], lookup: [0, -0.8], lookdown: [0, 0.8], lookcenter: null };

  /** Characters of s before `end` that are not inside <…> markup. */
  function visibleCount(s, end) {
    let n = 0, inTag = false;
    for (let i = 0; i < end && i < s.length; i++) {
      const c = s[i];
      if (c === '<') inTag = true;
      else if (c === '>') inTag = false;
      else if (!inTag) n++;
    }
    return n;
  }

  // [turn left] [turn back] [turn front]: which side of it we see
  const TURN_TAGS = ['turn', 'profile'];
  /** How a profile is rigged: 'side' (seen edge-on: near and far limbs, angles measured forward), 'back' (no face) or 'front'. */
  const profileView = (name) => (name === 'left' || name === 'right' ? 'side' : /^back/.test(name) ? 'back' : 'front');

  // ---------------------------------------------------------------------------
  // A puppet's own actions, written in its manifest (profiles.<name>.actions), for the profile they are drawn for:
  //   { dur: ms (one cycle, if it loops), loop: true, times: 2 (cycles when it is not told how long), stride: 0.6 (a walk: how far a cycle goes, in figure heights),
  //     frames: [{ at: 0..1, armNear: { a, b, h }, legNear: { turn, knee, foot, lift }, …, root: { x, y, rot }, head: { x, y, rot }, face: { browY, browRot }, hand: { armNear: 'fist' } }] }
  // Each number moves smoothly through the frames that give it. (front and back: armL, armR, legL, legR; the sides: armNear, armFar, legNear, legFar.)
  // ---------------------------------------------------------------------------
  const LIMB_KEYS = { armFar: 'armL', armNear: 'armR', legFar: 'legL', legNear: 'legR' };
  function compileAction(a) {
    const dur = a.dur || 1000, chans = {}, hands = [];
    for (const f of [...a.frames].sort((x, y) => x.at - y.at)) {
      for (const [part, v] of Object.entries(f)) {
        if (part === 'at') continue;
        if (part === 'hand') { hands.push([f.at, Object.fromEntries(Object.entries(v).map(([k, s]) => [LIMB_KEYS[k] || k, s]))]); continue; }
        const key = LIMB_KEYS[part] || part;
        for (const [n, x] of Object.entries(v)) ((chans[key] ||= {})[n] ||= []).push([f.at, x]);
      }
    }
    /** A channel at u (0..1): a smooth curve through its points, round the loop. */
    const at = (pts, u) => {
      const n = pts.length;
      if (n === 1) return pts[0][1];
      if (!a.loop) { if (u <= pts[0][0]) return pts[0][1]; if (u >= pts[n - 1][0]) return pts[n - 1][1]; }
      const p = (i) => { const k = ((i % n) + n) % n, turn = Math.floor(i / n); return a.loop ? [pts[k][0] + turn, pts[k][1]] : pts[clamp(i, 0, n - 1)]; };
      let i = pts.length - 1;
      while (i >= 0 && pts[i][0] > u) i--;
      const [t0, v0] = p(i), [t1, v1] = p(i + 1), span = t1 - t0 || 1, k = (u - t0) / span;
      const [tm, vm] = p(i - 1), [t2, v2] = p(i + 2);
      const m0 = (t1 - tm ? (v1 - vm) / (t1 - tm) : 0) * span, m1 = (t2 - t0 ? (v2 - v0) / (t2 - t0) : 0) * span, k2 = k * k, k3 = k2 * k;
      return (2 * k3 - 3 * k2 + 1) * v0 + (k3 - 2 * k2 + k) * m0 + (3 * k2 - 2 * k3) * v1 + (k3 - k2) * m1;
    };
    return {
      dur: a.loop ? dur * (a.times || 2) : dur, cycle: dur, stride: a.loop ? a.stride || 0 : 0,
      pose: (t) => {
        const u = a.loop ? (((t / dur) % 1) + 1) % 1 : clamp(t / dur, 0, 1), out = {};
        for (const [part, c] of Object.entries(chans)) { out[part] = {}; for (const n in c) out[part][n] = at(c[n], u); }
        if (hands.length) out.hand = (hands.filter(([x]) => x <= u).pop() || hands[a.loop ? hands.length - 1 : 0])[1];
        return out;
      },
    };
  }

  // ---------------------------------------------------------------------------
  class EdgarPuppet {
    constructor(svg, options = {}) {
      this.svg = svg;
      const prefix = options.idPrefix || ''; // several puppets on one page: each copy's ids carry its own prefix
      this._bindProfiles(svg, prefix, options.profiles || {});

      this._root = { x: 0, y: 0, rot: 0 };
      this._gesture = null;
      this._held = null;
      this._handles = null;

      this.opts = { autoBlink: true, idle: true, ...options };
      this.expressionName = 'neutral';
      this.expression = EXPRESSIONS.neutral;
      this.face = { browY: 0, browRot: 0, eyeOpen: 1, pupil: 1, energy: 0 };

      this._frame = 'rest';
      this._frameAt = 0;
      this._queue = null;          // [{frame, t0, t1}]
      this._manual = null;
      this._track = null;          // {cues:[{t, frame}], audio, t0}
      this._audio = null;          // analyser state
      this._timeScale = 1;
      this._eyeOverride = [null, null];
      this._blink = null;
      this._nextBlink = performance.now() + rand(1500, 4000);
      this._look = { x: 0, y: 0, tx: 0, ty: 0, manual: false, nextSaccade: 0 };
      this._head = { tilt: 0, bob: 0, fx: 0, fy: 0 };
      this._listeners = {};

      this._onPointer = (e) => this._pointerLook(e);
      this._last = performance.now();
      this._tick = this._tick.bind(this);
      requestAnimationFrame(this._tick);
    }

    /**
     * A puppet can be drawn from several sides (its profiles: front, left, right, back… see EdgarPuppet.composeProfiles): each is a drawing of its own,
     * with its own parts, in a <g data-profile> of the one svg. All of them are found once; setProfile shows one and makes it the one that is moved.
     */
    _bindProfiles(svg, prefix, manifest) {
      const groups = [...svg.children].filter((g) => g.hasAttribute('data-profile'));
      this._views = {};
      for (const root of groups.length ? groups : [svg]) {
        const name = root === svg ? 'front' : root.getAttribute('data-profile'), pre = prefix + (name === 'front' ? '' : name + '-');
        const $ = (id) => svg.querySelector('#' + pre + id);
        this.view = profileView(name);
        this.mirrored = root.hasAttribute('data-mirrored');
        this._bind($, root);
        this.frames = {};
        for (const f of FRAMES) {
          const g = $('mouth-' + f);
          if (g) this.frames[f] = g;
        }
        this.frames.rest?.removeAttribute('display');
        const def = manifest[name] || {}, acts = def.actions ?? (def.mirror ? manifest[def.mirror]?.actions : undefined);
        // what it can do seen from this side (see compileAction). The front without a list: everything built in; another side without one: nothing yet
        this.actions = acts ? Object.fromEntries(Object.entries(acts).filter(([, a]) => a).map(([k, a]) => [k, typeof a === 'object' ? compileAction(a) : true])) : name === 'front' ? null : {};
        this._views[name] = { root, ...Object.fromEntries(['view', 'mirrored', 'el', 'limbs', 'frames', 'unit', 'faceUnit', 'actions'].map((k) => [k, this[k]])) };
      }
      this.profile = Object.keys(this._views)[0];
      Object.assign(this, this._views[this.profile]);
    }
    /** The sides this puppet is drawn from: ['front', 'left', …]. */
    get profiles() { return Object.keys(this._views); }

    /** Turn to another profile ('left', 'right', 'back', 'front'…). What it is saying goes on; an action goes on as that side does it, or ends if it can't. False if it has no such drawing. */
    setProfile(name) {
      const key = this.profiles.find((p) => p.toLowerCase() === String(name || 'front').toLowerCase());
      if (!key) { console.warn(`[EdgarPuppet] this puppet has no "${name}" profile (it has: ${this.profiles.join(', ')})`); return false; }
      if (key === this.profile) return true;
      this._views[this.profile].root.style.display = 'none';
      this._views[key].root.style.display = '';
      this.profile = key;
      Object.assign(this, this._views[key]);
      for (const [k, g] of Object.entries(this.frames)) if (k === (this.frames[this._frame] ? this._frame : 'rest')) g.removeAttribute('display'); else g.setAttribute('display', 'none');
      const g = this._gesture;
      if (g && (g.name || g.def.names)) {
        const def = g.name ? this._gestureDef(g.name) : this.combineGestures(g.def.names);
        if (def) g.def = def; else { this._gesture = null; g.resolve(true); }
      }
      if (this._heldName) this._held = this._poseDef(this._heldName) || null;
      this._emit('profile', key);
      return true;
    }

    /** Find the drawing's parts (Edgar's rig: bendable limbs). Other rigs override this and the _render* hooks. */
    _bind($) {
      this.el = {
        upperBack: $('upper-back'), upperFront: $('upper-front'), face: $('face'),
        browL: $('left-eye-brow'), browR: $('right-eye-brow'),
        eyes: [
          { open: $('left-eye-open'), closed: $('left-eye-closed'), pupil: $('left-eye-pupil'), cx: 142.39, cy: 124.72 },
          { open: $('right-eye-open'), closed: $('right-eye-closed'), pupil: $('right-eye-pupil'), cx: 240.39, cy: 118.72 },
        ],
      };
      // ---- limbs ----
      this.el.rig = $('rig');
      this.el.shadow = $('shadow');
      this.limbs = {};
      for (const [name, d] of Object.entries(LIMBS)) {
        const rest = { e: [...d.e], w: [...d.w], rot: 0 };
        this.limbs[name] = {
          name, s: d.s, rest,
          line: $(d.line).querySelector('path'),
          end: $(d.end),
          shapes: d.end.endsWith('hand') ? {
            open: $(d.end).querySelector('.hand-open'),
            fist: $(d.end).querySelector('.hand-fist'),
            point: $(d.end).querySelector('.hand-point'),
            bird: $(d.end).querySelector('.hand-bird'),
          } : null,
          shape: 'open',
          group: $(d.line).parentNode,
          restAngle: limbAngle(d.s, d.e, d.w),
          cur: { e: [...d.e], w: [...d.w], rot: 0 },
          override: null,
        };
      }
    }

    // ============================== PUBLIC API ===============================

    /** Speak text (ElevenLabs, see speakElevenLabs). opts.silent: act it out without sound. Resolves when done. */
    speak(text, opts = {}) {
      return opts.silent ? this.mime(text, opts) : this.speakElevenLabs(text, opts);
    }

    /**
     * Speak with ElevenLabs through the local server (server.mjs) with frame-accurate
     * lip sync from character timestamps. [tags] fire on their word.
     * opts: { voice, model, endpoint='/api/tts', fallback=true (act it out silently on failure), rate (for the silent fallback) }
     */
    async speakElevenLabs(text, opts = {}) {
      this.stop({ keepActions: opts.keepActions });
      const token = (this._speechToken = {});
      const endpoint = opts.endpoint || this.opts.ttsEndpoint || '/api/tts';
      const fetchChunk = async (raw, base) => {
        const { clean, tags, map } = parseTags(raw, { breaks: true });
        if (!clean.replace(/<[^>]*>/g, '').trim()) {
          const wait = [...clean.matchAll(/time="([\d.]+)s"/g)].reduce((a, m) => a + +m[1], 0);
          const brk = clean.indexOf('<');
          return { clean, tags, map, base, empty: true, wait, pausePos: brk < 0 ? null : base + map[brk] };
        }
        const data = await requestSpeech(endpoint, { text: clean, voice: opts.voice, model: opts.model });
        return { ...data, clean, tags, map, base };
      };

      const chunks = chunkText(text, SPEECH_CHUNK);
      const bases = locate(chunks, text);
      try {
        let pending = fetchChunk(chunks[0], bases[0]);
        for (let i = 0; i < chunks.length; i++) {
          const data = await pending;
          if (token !== this._speechToken) return false;
          pending = i + 1 < chunks.length ? fetchChunk(chunks[i + 1], bases[i + 1]) : null; // prefetch while this one plays
          pending?.catch(() => {});
          if (!data.empty) this._emit('tts', { cached: !!data.cached, chars: data.clean.length, index: i, count: chunks.length });
          if (data.empty) {
            data.tags.forEach((tg) => this._fireTag(data.base + tg.src, tg.name, tg.arg));
            if (data.pausePos != null) this._cue(data.pausePos, 'tag', data.wait);
            if (data.wait) await new Promise((r) => setTimeout(r, data.wait * 1000)); // a chunk that is only a pause
            continue;
          }
          await this._unheld();
          if (token !== this._speechToken) return false;
          await this._playAligned(data, token);
          if (token !== this._speechToken) return false;
        }
      } catch (err) {
        if (token !== this._speechToken) return false;
        this._emit('error', err);
        if (opts.fallback === false) throw err;
        console.warn('[EdgarPuppet] ElevenLabs unavailable, acting the line out silently:', err.message);
        return this.mime(text, opts);
      }
      if (token === this._speechToken) { this._speaking = false; this._track = null; this._emit('end'); }
      return true;
    }

    _playAligned(data, token) {
      const al = data.alignment || data.normalized_alignment;
      const audio = new Audio('data:audio/mpeg;base64,' + data.audio_base64);
      const st = al?.character_start_times_seconds || [];
      const ch = al?.characters || [];
      const endT = (al?.character_end_times_seconds || []).slice(-1)[0] || 0;
      // map a tag's position in our text to the spoken character, ignoring <break> markup on both sides
      // A tag just before a <break> fires where the previous word ends, i.e. before the silence: in ElevenLabs'
      // alignment the pause sits ahead of the break markup, so the next spoken character comes after it.
      const en = al?.character_end_times_seconds || [];
      const timeAt = (idx) => {
        const k = visibleCount(data.clean, idx);
        const beforeBreak = /^\s*</.test(data.clean.slice(idx)); // [tag] [pause]: fire before the silence, not after it
        let n = 0, inTag = false, prevEnd = 0;
        for (let i = 0; i < ch.length; i++) {
          const c = ch[i];
          if (c === '<') { inTag = true; continue; }
          if (c === '>') { inTag = false; continue; }
          if (inTag) continue;
          if (n === k) return beforeBreak ? prevEnd : st[i];
          if (c.trim()) prevEnd = en[i] ?? st[i];
          n++;
        }
        return beforeBreak ? prevEnd : endT;
      };
      // when each word (and each pause) of the text comes up, for 'cue' events
      const marks = [];
      for (const m of data.clean.matchAll(/<[^>]*>|[A-Za-z0-9']+/g)) {
        const isBreak = m[0][0] === '<';
        if (isBreak && !/^<break/.test(m[0])) continue;
        marks.push({ t: timeAt(m.index), pos: data.base + data.map[m.index], kind: isBreak ? 'tag' : 'word', dur: isBreak ? +(m[0].match(/time="([\d.]+)s"/) || [0, 0])[1] : 0 });
      }
      return new Promise((resolve) => {
        if (token !== this._speechToken) return resolve();
        this._track = {
          cues: al ? alignmentToCues(al) : [],
          tags: data.tags.map((tg) => ({ name: tg.name, arg: tg.arg, t: timeAt(tg.index), pos: data.base + tg.src })),
          marks,
          audio,
          t0: performance.now(),
          onStop: resolve,
        };
        this._speaking = true;
        this._emit('start', data.clean);
        const done = () => {
          const tr = this._track;
          if (tr?.audio === audio) {
            tr.onStop = null;
            // tags at the very end of the text (e.g. "...question [neutral]") are due exactly when
            // the audio ends — fire them now, before the track is torn down
            for (const tg of tr.tags) if (!tg.done) { tg.done = true; this._fireTag(tg.pos, tg.name, tg.arg); }
          }
          resolve();
        };
        audio.addEventListener('ended', done, { once: true });
        // the line goes on silently either way, so say why (the app logs these as [voice] warnings), once: a clip that can't be
        // decoded fails both ways
        let told = false;
        const fail = (msg) => { if (!told) { told = true; this._emit('error', new Error(`${msg}: acted out silently`)); } done(); };
        audio.addEventListener('error', () => {
          const m = audio.error;
          fail(`the line's audio could not be played${m ? ` (${m.message || `media error ${m.code}`})` : ''}`);
        }, { once: true });
        audio.play().catch((e) => fail(e?.name === 'NotAllowedError'
          ? 'the browser blocked the sound (it plays sound only after a click or key press on the page)'
          : `the line's audio did not start (${e?.name || 'Error'}: ${e?.message || e})`));
      });
    }

    /** Animate speech for text without audio (or with your own separately-timed audio). */
    mime(text, opts = {}) {
      this.stop({ keepActions: opts.keepActions });
      const rate = opts.rate ?? 1;
      const dur = (tl) => tl.reduce((a, it) => a + it.duration, 0);
      const items = [], timers = [];
      let t = 0, token = null;
      const later = (fn, at) => timers.push(setTimeout(() => { if (token === this._speechToken) fn(); }, at)); // not after a stop
      for (const seg of splitPauses(text)) {
        if (seg.pause) {
          const at = t;
          later(() => this._cue(seg.at, 'tag', seg.pause), at);
          items.push({ viseme: 'rest', duration: seg.pause * 1000 }); t += seg.pause * 1000; continue;
        }
        const { clean, tags, map } = parseTags(seg.text);
        for (const tg of tags) {
          const at = t + dur(textToTimeline(clean.slice(0, tg.index), rate));
          later(() => this._fireTag(seg.start + tg.src, tg.name, tg.arg), at);
        }
        for (const m of clean.matchAll(/[A-Za-z0-9']+/g)) {
          const at = t + dur(textToTimeline(clean.slice(0, m.index), rate));
          later(() => this._cue(seg.start + map[m.index], 'word'), at);
        }
        const tl = textToTimeline(clean, rate);
        items.push(...tl);
        t += dur(tl);
      }
      const p = this.playVisemes(items);
      token = this._speechToken;
      p.then(() => { if (token !== this._speechToken) timers.forEach(clearTimeout); });
      return p;
    }

    /**
     * Hold a mouth frame from a [mouthXX] tag over lip sync. seconds → release after that long.
     * Cleared by [mouthAuto], or when the next speech starts.
     */
    holdMouth(frame, seconds) {
      clearTimeout(this._tagMouthTimer);
      this._tagMouth = frame && this.frames[frame] ? frame : null;
      if (this._tagMouth && seconds > 0) this._tagMouthTimer = setTimeout(() => (this._tagMouth = null), seconds * 1000);
    }

    /** A [tag] in spoken text: a gesture, pose, expression, eyes, gaze, mouth frame, or blink/wink. */
    _runTag(name, arg) {
      if (name.includes('+')) return this._runGroup(groupParts(name));
      const n = name.toLowerCase();
      if (n.startsWith('mouth')) {
        const want = n.slice(5);
        if (want === 'auto' || want === '') this.holdMouth(null);
        else {
          const frame = FRAMES.find((f) => f.toLowerCase() === want);
          if (frame) this.holdMouth(frame, parseFloat(arg));
        }
        this._emit('tag', name, arg);
        return;
      }
      const find = (obj) => Object.keys(obj).find((k) => k.toLowerCase() === n);
      let k;
      if ((k = this._tagGestureKey(n, arg))) this.gesture(k, n === 'walk' && arg ? { duration: clamp(parseFloat(arg), 0.2, 60) * 1000 } : {}); // ([walk 4]: on the spot, 4 s)
      else if (TURN_TAGS.includes(n)) this.setProfile(arg || 'front');
      else if ((k = find(EXPRESSIONS))) this.setExpression(k);
      else if ((k = find(POSES))) { if (this._poseDef(k)) this.hold(k); } // (not one it does in this profile: nothing)
      else if (n === 'rest' || n === 'release') this.hold(null);
      else if (n === 'pause') { /* handled by the speech paths */ }
      else if (EYE_TAGS[n] !== undefined) this.setEyes(EYE_TAGS[n]);
      else if (LOOK_TAGS[n] !== undefined) LOOK_TAGS[n] ? this.lookAt(...LOOK_TAGS[n]) : this.lookAt(null);
      else if (n === 'blink') this.blink();
      else if (n === 'wink') this.wink();
      this._emit('tag', name, arg); // the page handles tags the puppet doesn't know, like [bg beach]
    }

    /** [wave + kick]: everything in the group at once; its gestures become one gesture that moves both. */
    _runGroup(parts) {
      const keys = [];
      for (const { name, arg } of parts) {
        const k = this._tagGestureKey(name, arg);
        if (k) { keys.push(k); this._emit('tag', name, arg); } else this._runTag(name, arg);
      }
      if (keys.length === 1) this.gesture(keys[0]);
      else if (keys.length) this.gesture(this.combineGestures(keys));
    }

    /**
     * Several gestures as one (each keeps its own length): a limb goes to the first gesture that moves it,
     * face settings likewise; whole-body and head movements add up.
     */
    combineGestures(names) {
      const defs = names.map((n) => (typeof n === 'string' ? this._gestureDef(n) : n)).filter(Boolean);
      if (!defs.length) return null;
      return {
        names,
        dur: Math.max(...defs.map((d) => d.dur)),
        own: defs.some((d) => d.own),
        pose: (t) => {
          const out = {};
          for (const d of defs) {
            if (t > d.dur) continue;
            for (const [k, v] of Object.entries(d.pose(t, d.dur) || {})) {
              if (!v) continue;
              if (k === 'root' || k === 'head') { const o = (out[k] ||= {}); for (const [a, b] of Object.entries(v)) o[a] = (o[a] || 0) + b; }
              else if (k === 'face' || k === 'hand' || k === 'fist') out[k] = { ...v, ...out[k] };
              else if (!(k in out)) out[k] = v;
            }
          }
          return out;
        },
      };
    }

    /** Play a timed sequence: [{viseme:'AI'|frame, duration:ms}, ...]. Resolves when finished. */
    playVisemes(items) {
      const token = (this._speechToken = {});
      this._speaking = true;
      const total = this._playItems(items);
      return new Promise((resolve) => {
        const t = setTimeout(() => {
          if (this._visemeStop === stopNow) this._visemeStop = null;
          if (token === this._speechToken) { this._speaking = false; this._emit('end'); }
          resolve(token === this._speechToken);
        }, total + 60);
        const stopNow = () => { clearTimeout(t); resolve(false); }; // stop() ends it at once
        this._visemeStop = stopNow;
      });
    }

    /**
     * Play a compact mouth track, synchronised to an <audio> element (or the clock):
     * "0R 190C 270A 688R …" — start time in ms followed by a sound code
     * (R rest, M closed, A, E, I, r, O, U, F, L, S, X sh, T th, C other).
     */
    playMouthTrack(track, audio) {
      const cues = String(track).trim().split(/\s+/).map((s) => {
        const m = s.match(/^(\d+)(\w+)$/);
        return m ? { t: +m[1] / 1000, frame: TRACK_FRAME[m[2]] || toFrame(m[2]) } : null;
      }).filter(Boolean);
      this._startTrack(cues, audio);
    }

    /** Rhubarb Lip Sync cues ([{start, end, value}], seconds), synchronised to an <audio> element. */
    playMouthCues(cues, audio) {
      const list = [];
      for (const c of cues) {
        list.push({ t: c.start, frame: RHUBARB[c.value] || toFrame(c.value) });
        if (c.end != null) list.push({ t: c.end, frame: 'rest' });
      }
      list.sort((a, b) => a.t - b.t);
      this._startTrack(list, audio);
    }

    /** Lip sync estimated from an audio signal (an <audio> element or URL). */
    async speakAudio(source) {
      this.stop();
      const audio = typeof source === 'string' ? Object.assign(new Audio(), { src: source, crossOrigin: 'anonymous' }) : source;
      const ctx = this._ctx || (this._ctx = new (global.AudioContext || global.webkitAudioContext)());
      await ctx.resume();
      if (!audio._edgarNode) audio._edgarNode = ctx.createMediaElementSource(audio);
      const analyser = this._makeAnalyser(ctx);
      audio._edgarNode.connect(analyser);
      analyser.connect(ctx.destination);
      this._audio.cleanup = () => { try { audio._edgarNode.disconnect(); analyser.disconnect(); } catch (_) {} audio.pause(); };
      this._speaking = true;
      await audio.play();
      return new Promise((resolve) => audio.addEventListener('ended', () => { this.stop(); resolve(true); }, { once: true }));
    }

    /** Lip sync from the microphone (or any MediaStream). Call stop() to end. */
    async listen(stream) {
      this.stop();
      const ctx = this._ctx || (this._ctx = new (global.AudioContext || global.webkitAudioContext)());
      await ctx.resume();
      const ms = stream || (await navigator.mediaDevices.getUserMedia({ audio: true }));
      const src = ctx.createMediaStreamSource(ms);
      const analyser = this._makeAnalyser(ctx);
      src.connect(analyser); // not routed to speakers (avoids feedback)
      this._audio.cleanup = () => { src.disconnect(); if (!stream) ms.getTracks().forEach((t) => t.stop()); };
      this._speaking = true;
    }

    /** Stop any speech / lip sync and return to the expression's resting mouth. */
    /**
     * Pause speech until a promise settles (e.g. while a stage effect runs). ElevenLabs/audio tracks freeze where
     * they are, mouth at rest, and carry on.
     */
    holdSpeechUntil(p) {
      this._holds = (this._holds || 0) + 1;
      const tr = this._track;
      if (tr?.audio && !tr.audio.paused) { tr.audio.pause(); tr.held = true; }
      const release = () => {
        this._holds = Math.max(0, this._holds - 1);
        if (this._holds) return;
        const t = this._track;
        if (t && t === tr && t.held) { t.held = false; t.audio.play().catch(() => {}); }
        const waiting = this._holdWaiters || [];
        this._holdWaiters = [];
        waiting.forEach((f) => f());
      };
      Promise.resolve(p).then(release, release);
    }

    /** Resolves once no hold is active. */
    _unheld() {
      return this._holds ? new Promise((r) => (this._holdWaiters = [...(this._holdWaiters || []), r])) : Promise.resolve();
    }

    /** Stop speaking and the actions its [tags] started. opts.keepActions: only the speech (actions started by act() carry on). */
    stop(opts = {}) {
      this._speechToken = null;
      const v = this._visemeStop; this._visemeStop = null; v?.();
      this.holdMouth(null); // a [mouthXX] hold ends with the speech
      this._queue = null;
      if (!opts.keepActions) { this._tagQueue = []; this._tagGesture = null; this._wordSince = false; this._actToken = null; }
      if (this._track?.audio) this._track.audio.pause();
      this._track?.onStop?.();
      this._track = null;
      if (this._audio) { this._audio.cleanup?.(); this._audio = null; }
      this._speaking = false;
    }

    // ------------------------------ body rig -------------------------------

    /** Play a gesture by name (see EdgarPuppet.GESTURES) or a custom {dur, pose(t,dur)}. Resolves when done.
     *  opts.clock: a function giving how far in it is (ms), instead of the time since it began: steps that keep up with a walk across the stage. */
    gesture(g, opts = {}) {
      let def = typeof g === 'string' ? this._gestureDef(g) : g;
      if (def && opts.reverse) { const fwd = def; def = { ...fwd, pose: (t, d) => fwd.pose(-t, d) }; } // (a walk backwards)
      if (!def) return Promise.reject(new Error('Unknown gesture: ' + g));
      this._gesture?.resolve(false);
      return new Promise((resolve) => {
        this._gesture = { def, name: typeof g === 'string' ? g : null, t0: performance.now(), dur: opts.duration ?? def.dur, clock: opts.clock, resolve };
        this._emit('gesture', typeof g === 'string' ? g : 'custom');
      });
    }

    /** The gesture called name (a puppet with its own way of doing it can override this). 'walk' is the walk across the stage, or on the spot: a march unless it has its own. */
    _gestureDef(name) { return GESTURES[name === 'walk' ? 'march' : name]; }
    _poseDef(name) { return POSES[name]; }

    /** Hold a pose until released: a name from EdgarPuppet.POSES or {armL:{e,w,rot}, legR:{…}, root:{x,y,rot}}. null releases. */
    hold(pose) {
      this._heldName = typeof pose === 'string' ? pose : null;
      this._held = pose == null ? null : typeof pose === 'string' ? this._poseDef(pose) : pose;
      if (pose != null && !this._held) throw new Error('Unknown pose: ' + pose);
    }

    /**
     * Pose one limb directly ('armL' | 'armR' | 'legL' | 'legR'): { e:[x,y], w:[x,y], rot }.
     * Missing fields keep their current value. Stays until resetRig()/setLimb(name, null).
     */
    setLimb(name, pose) {
      const L = this.limbs[name];
      if (!L) throw new Error('Unknown limb: ' + name);
      if (pose == null) { L.override = null; return; }
      const base = L.override || L.cur;
      L.override = { e: pose.e ? [...pose.e] : [...base.e], w: pose.w ? [...pose.w] : [...base.w], rot: pose.rot ?? base.rot ?? 0 };
    }

    /** Current pose of every limb (handy for saving a pose you dragged into place). */
    getPose() {
      const r = (p) => ({ e: p.e.map((v) => +v.toFixed(1)), w: p.w.map((v) => +v.toFixed(1)), rot: +(p.rot || 0).toFixed(1) });
      return Object.fromEntries(LIMB_NAMES.map((n) => [n, r(this.limbs[n].cur)]));
    }

    /** Release all limb overrides, held poses and gestures. */
    resetRig() {
      for (const L of Object.values(this.limbs)) L.override = null;
      this._held = this._heldName = null;
      this._gesture?.resolve(false);
      this._gesture = null;
    }

    /** Show draggable joint handles (blue = elbow/knee, pink = wrist/ankle). Double-click a handle to release that limb. */
    showHandles(on = true) {
      if (!on) { this._handles?.forEach((h) => h.el.remove()); this._handles = null; return; }
      if (this._handles) return;
      this._handles = [];
      for (const L of Object.values(this.limbs)) {
        for (const part of ['e', 'w']) {
          const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          c.setAttribute('r', part === 'e' ? 8 : 9);
          c.setAttribute('class', 'rig-handle' + (part === 'w' ? ' end' : ''));
          L.group.appendChild(c);
          const h = { el: c, limb: L, part };
          c.addEventListener('pointerdown', (ev) => {
            ev.preventDefault();
            c.setPointerCapture(ev.pointerId);
            const move = (e2) => {
              const m = L.group.getScreenCTM().inverse();
              const p = new DOMPoint(e2.clientX, e2.clientY).matrixTransform(m);
              if (!L.override) L.override = { e: [...L.cur.e], w: [...L.cur.w], rot: L.cur.rot };
              L.override[part] = [p.x, p.y];
              L.cur[part] = [p.x, p.y];
            };
            const up = () => { c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); this._emit('pose', this.getPose()); };
            c.addEventListener('pointermove', move);
            c.addEventListener('pointerup', up);
          });
          c.addEventListener('dblclick', () => { L.override = null; this._emit('pose', this.getPose()); });
          this._handles.push(h);
        }
      }
    }

    /** Hold a mouth frame (or sound code, e.g. 'MBP'); null releases. */
    setMouth(name) { this._manual = name ? toFrame(name) : null; }
    setViseme(name) { this.setMouth(name); } // alias

    setExpression(name) {
      if (!EXPRESSIONS[name]) throw new Error('Unknown expression: ' + name);
      this.expressionName = name;
      this.expression = EXPRESSIONS[name];
      this._emit('expression', name);
    }

    blink(eye = 'both') { this._blink = { t0: performance.now(), dur: 150, eye }; }
    wink(eye = 'left') { this._blink = { t0: performance.now(), dur: 420, eye }; }

    /** 'open' | 'closed' | 'half' | 'auto' | number 0..1.2 ; optional eye: 'left'|'right'|'both' */
    setEyes(state, eye = 'both') {
      const val = state === 'closed' ? 0 : state === 'half' ? 0.45 : state === 'open' ? 1 : (state === 'auto' || state == null) ? null : Number(state);
      if (eye !== 'right') this._eyeOverride[0] = val;
      if (eye !== 'left') this._eyeOverride[1] = val;
    }

    /** Look direction, x/y in -1..1 (right / down positive). Pass null to resume idle gaze. */
    lookAt(x, y) {
      if (x == null) { this._look.manual = false; return; }
      this._look.manual = true;
      this._look.tx = clamp(x, -1, 1);
      this._look.ty = clamp(y ?? 0, -1, 1);
    }

    followPointer(on = true) {
      global[on ? 'addEventListener' : 'removeEventListener']('pointermove', this._onPointer);
      if (!on) this._look.manual = false;
    }

    set autoBlink(v) { this.opts.autoBlink = !!v; }
    get autoBlink() { return this.opts.autoBlink; }
    set idle(v) { this.opts.idle = !!v; }
    get idle() { return this.opts.idle; }
    get speaking() { return !!this._speaking; }
    get mouth() { return this._frame; }

    on(evt, fn) { (this._listeners[evt] ||= []).push(fn); return () => this.off(evt, fn); }
    off(evt, fn) { this._listeners[evt] = (this._listeners[evt] || []).filter((f) => f !== fn); }

    // ============================== INTERNALS ================================

    /** Where the performance is in the text it was given: pos = character offset, kind 'word' or 'tag'. */
    _cue(pos, kind, seconds = 0) {
      if (kind === 'word') this._wordSince = true;
      if (pos != null && !Number.isNaN(pos)) this._emit('cue', { pos, kind, seconds });
    }

    /**
     * A [tag] reached in the text. Actions written back to back ("[wave] [shrug] [grimace]", no words between)
     * happen one after another: each waits for the gesture before it to finish. To make them happen at the
     * same time, group them: "[wave + grimace]". An action after some words still starts on its word
     * (unless earlier ones are still waiting).
     */
    _fireTag(pos, name, arg) {
      const q = (this._tagQueue ||= []);
      if (q.length || (this._tagGesture && !this._wordSince)) { q.push([pos, name, arg]); return; }
      this._startTag(pos, name, arg);
    }
    _gestureKey(name) { const n = String(name).toLowerCase(); return n === 'walk' ? n : Object.keys(GESTURES).find((k) => k.toLowerCase() === n); }
    /** The gesture an [action] starts: [walk] and [walk 4] walk on the spot, but [walk left] goes there (the stage does that). */
    _tagGestureKey(name, arg) { return String(name).toLowerCase() === 'walk' && arg && !(parseFloat(arg) > 0) ? null : this._gestureKey(name); }
    _startTag(pos, name, arg) {
      this._cue(pos, 'tag');
      this._runTag(name, arg);
      if (!(name.includes('+') ? groupParts(name) : [{ name, arg }]).some((m) => this._tagGestureKey(m.name, m.arg)) || !this._gesture) return;
      const g = (this._tagGesture = this._gesture);
      this._wordSince = false;
      new Promise((r) => { const res = g.resolve; g.resolve = (v) => { res(v); r(); }; }).then(() => {
        if (this._tagGesture !== g) return; // replaced, or stopped
        this._tagGesture = null;
        // the next ones in line: everything up to and including the next gesture
        const q = this._tagQueue || [];
        while (q.length) { const [p, n, a] = q.shift(); this._startTag(p, n, a); if (this._tagGesture) break; }
      });
    }
    /**
     * Do the [actions] in text (it has no words) without stopping what the puppet is saying: it starts now (cutting off
     * an action still running), actions back to back play one after another as in speech, [pause n] waits.
     * Resolves true when they are done, false when stop() or another act() came first.
     */
    async act(text) {
      const tok = (this._actToken = {});
      this._tagQueue = []; this._tagGesture = null; this._wordSince = true; // (the first one starts now)
      for (const seg of splitPauses(String(text))) {
        if (this._actToken !== tok) return false;
        if (seg.pause) { await this.actionsDone(); await new Promise((r) => setTimeout(r, seg.pause * 1000)); this._wordSince = true; continue; }
        for (const tg of parseTags(seg.text).tags) this._fireTag(null, tg.name, tg.arg);
      }
      await this.actionsDone();
      return this._actToken === tok;
    }
    /** Resolves when the gestures started by tags (and any waiting their turn) have finished, or on stop(). */
    actionsDone() {
      return new Promise((resolve) => {
        const check = () => (this._tagGesture || this._tagQueue?.length ? setTimeout(check, 50) : resolve());
        check();
      });
    }
    _emit(evt, ...data) { (this._listeners[evt] || []).forEach((fn) => fn(...data)); }

    _playItems(items) {
      let t = performance.now();
      const q = [];
      for (const it of items) {
        const frame = toFrame(it.viseme ?? it.frame);
        const last = q[q.length - 1];
        if (last && last.frame === frame) last.t1 += it.duration; // merge repeats
        else q.push({ frame, t0: t, t1: t + it.duration });
        t += it.duration;
      }
      this._queue = q;
      return t - performance.now();
    }

    _startTrack(cues, audio) {
      this.stop();
      this._track = { cues, audio, t0: performance.now() };
      this._speaking = true;
      if (audio) {
        audio.addEventListener('ended', () => this.stop(), { once: true });
        if (audio.paused) audio.play();
      }
    }

    _trackFrame(now) {
      const { cues, audio, t0 } = this._track;
      if (this._track.held) return 'rest';
      const t = audio ? audio.currentTime : (now - t0) / 1000;
      for (const mk of this._track.marks || []) if (!mk.done && t >= mk.t) { mk.done = true; this._cue(mk.pos, mk.kind, mk.dur); }
      for (const tg of this._track.tags || []) if (!tg.done && t >= tg.t) { tg.done = true; this._fireTag(tg.pos, tg.name, tg.arg); }
      if (!cues.length || t < cues[0].t) return 'rest';
      let lo = 0, hi = cues.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cues[mid].t <= t) lo = mid; else hi = mid - 1; }
      if (!audio && lo === cues.length - 1 && t > cues[lo].t + 0.3) this.stop();
      return cues[lo].frame;
    }

    _queueFrame(now) {
      const q = this._queue;
      if (!q || !q.length) return null;
      const t = now + 40; // anticipate: lips move slightly before the sound
      if (now >= q[q.length - 1].t1) { this._queue = null; return null; }
      for (const it of q) if (t >= it.t0 && t < it.t1) return it.frame;
      return 'rest';
    }

    _makeAnalyser(ctx) {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.5;
      this._audio = {
        analyser, ctx, peak: 0.05, level: 0,
        time: new Float32Array(analyser.fftSize),
        freq: new Uint8Array(analyser.frequencyBinCount),
      };
      return analyser;
    }

    /** Pick a mouth frame from the live audio signal. */
    _audioFrame() {
      const a = this._audio;
      a.analyser.getFloatTimeDomainData(a.time);
      a.analyser.getByteFrequencyData(a.freq);
      let sum = 0;
      for (let i = 0; i < a.time.length; i++) sum += a.time[i] * a.time[i];
      const rms = Math.sqrt(sum / a.time.length);
      a.peak = Math.max(rms, a.peak * 0.997, 0.03);
      const gate = 0.008;
      a.level = lerp(a.level, clamp((rms - gate) / (a.peak - gate), 0, 1), 0.5);
      const L = a.level;
      if (L < 0.07) return 'rest';

      const hz = a.ctx.sampleRate / a.analyser.fftSize;
      const band = (lo, hi) => {
        let s = 0, n = 0;
        for (let i = Math.floor(lo / hz); i <= Math.ceil(hi / hz) && i < a.freq.length; i++) { s += a.freq[i]; n++; }
        return n ? s / n : 0;
      };
      const low = band(150, 900), mid = band(900, 2500), high = band(2500, 8000);
      const tot = low + mid + high + 1e-6;
      const lo = low / tot, hi = high / tot;
      if (hi > 0.42) return L < 0.35 ? 'small' : 'EE';   // hiss / bright vowels
      if (lo > 0.55 && hi < 0.15) return L < 0.4 ? 'OO' : 'OH'; // dark, rounded vowels
      if (L < 0.28) return 'small';
      return 'AH';
    }

    _showFrame(name) {
      if (!this.frames[name]) name = 'rest';
      if (name === this._frame) return;
      this.frames[this._frame]?.setAttribute('display', 'none');
      this.frames[name]?.removeAttribute('display'); // (seen from behind there is no mouth)
      this._frame = name;
      this._emit('mouth', name);
    }

    _pointerLook(e) {
      // face centre (191, 121) in drawing units, whatever margin the viewBox adds
      const r = this.svg.getBoundingClientRect();
      const vb = this.svg.viewBox.baseVal;
      const k = r.width / vb.width;
      const cx = r.left + (191 - vb.x) * k;
      const cy = r.top + (121 - vb.y) * k;
      this._look.manual = true;
      this._look.tx = clamp((e.clientX - cx) / (436.72 * k * 0.6), -1, 1);
      this._look.ty = clamp((e.clientY - cy) / (482.97 * k * 0.6), -1, 1);
    }

    /** Stop for good: no more frames (a puppet that is thrown away, like the puppet editor's test copy). */
    destroy() {
      this._dead = true;
      this.stop();
      clearTimeout(this._thaw);
      this.followPointer(false);
    }

    _tick(now) {
      if (this._dead) return;
      // skip drawing while asked to (e.g. while the pop-out controls window is being resized: it shares this thread)
      // …and don't even ask for frames: the page goes fully idle and checks back when the freeze ends
      if (now < (this.freezeUntil || 0)) {
        this._last = now;
        if (!this._thaw) this._thaw = setTimeout(() => { this._thaw = null; requestAnimationFrame(this._tick); }, this.freezeUntil - now + 5);
        return;
      }
      // time scale (a stage event's slow motion, or 0 to freeze): its own clock runs slower, and the clocks of a gesture, a blink and the eyes'
      // next glance are pushed back by the time it lost, so they slow too. The mouth keeps to the real clock (speech plays at its own speed).
      const raw = Math.max(0, now - this._last), ts = Math.max(0, this._timeScale ?? 1);
      if (ts !== 1) {
        const lag = raw * (1 - ts);
        if (this._gesture) this._gesture.t0 += lag;
        if (this._blink) this._blink.t0 += lag;
        this._nextBlink += lag; this._look.nextSaccade += lag;
      }
      this._vt = (this._vt ?? now) + raw * ts;
      const dt = Math.min(0.05, raw / 1000) * ts;
      this._last = now;
      const ex = this.expression;

      // ---------- gesture pose for this frame ----------
      let gp = {};
      const g = this._gesture;
      if (g) {
        const t = g.clock ? g.clock() : now - g.t0;
        if (t >= g.dur) { this._gesture = null; g.resolve(true); this._emit('gestureend'); }
        else gp = g.def.pose(t, g.dur) || {};
      }

      // ---------- mouth: choose a frame, then snap to it ----------
      let frame;
      if (this._manual) frame = this._manual;
      else if (this._tagMouth) frame = this._tagMouth;
      else if (this._track) frame = this._trackFrame(now);
      else if (this._audio) frame = this._audioFrame();
      else frame = this._queueFrame(now);

      const talking = this._speaking || !!this._manual;
      if (frame == null) frame = gp.face?.mouth || ex.mouth;                 // idle: gesture's or expression's mouth
      else if (frame === 'rest' && !this._manual && HOLD_IN_PAUSES.includes(ex.mouth)) frame = ex.mouth;

      const sec = now / 1000;
      if (frame !== this._frame && (sec - this._frameAt > MIN_HOLD || frame === 'rest' || frame === ex.mouth || this._manual)) {
        this._showFrame(frame);
        this._frameAt = sec;
      }

      // ---------- face (brows / expression eye openness) ----------
      const kf = 1 - Math.exp(-dt * 8);
      const openTarget = talking ? OPENNESS[this._frame] || 0 : 0;
      this.face.energy = lerp(this.face.energy, openTarget, 1 - Math.exp(-dt * 14));
      const energy = this.face.energy;
      this.face.browY = lerp(this.face.browY, ex.browY - energy * 3 + (gp.face?.browY || 0), kf);
      this.face.browRot = lerp(this.face.browRot, ex.browRot + (gp.face?.browRot || 0), kf);
      this.face.eyeOpen = lerp(this.face.eyeOpen, ex.eyeOpen, kf);
      this.face.pupil = lerp(this.face.pupil, ex.pupil, kf);
      this._renderBrows();

      // ---------- blinking ----------
      if (this.opts.autoBlink && !this._blink && now >= this._nextBlink) {
        this.blink();
        this._nextBlink = now + (Math.random() < 0.15 ? 240 : rand(2400, 5500));
      }
      const blinkF = [1, 1];
      if (this._blink) {
        const p = (now - this._blink.t0) / this._blink.dur;
        if (p >= 1) this._blink = null;
        else {
          const f = p < 0.35 ? 1 - ease(p / 0.35) : p < 0.5 ? 0 : ease((p - 0.5) / 0.5);
          if (this._blink.eye !== 'right') blinkF[0] = f;
          if (this._blink.eye !== 'left') blinkF[1] = f;
        }
      }

      // ---------- gaze ----------
      const L = this._look;
      if (!L.manual && this.opts.idle && now >= L.nextSaccade) {
        const range = talking ? 0.25 : 0.55;
        L.tx = rand(-range, range);
        L.ty = rand(-range * 0.6, range * 0.6);
        L.nextSaccade = now + rand(900, 3200);
      } else if (!L.manual && !this.opts.idle) { L.tx = 0; L.ty = 0; }
      const kl = 1 - Math.exp(-dt * (L.manual ? 14 : 22));
      L.x = lerp(L.x, L.tx, kl);
      L.y = lerp(L.y, L.ty, kl);

      this._renderEyes(blinkF, L);

      // ---------- head / body motion ----------
      const h = this._head;
      const idleTilt = this.opts.idle ? Math.sin((this._vt / 1000) * 0.7) * 0.8 + Math.sin((this._vt / 1000) * 1.9) * 0.3 : 0;
      const talkTilt = talking ? Math.sin(sec * 1.8) * 0.6 + Math.sin(sec * 5.3) * 0.8 * energy : 0;
      const gh = gp.head || {};                     // gesture head motion: rot (deg), x/y (face slide, as if turning)
      const kHead = 1 - Math.exp(-dt * (gp.head ? 22 : 6));
      h.tilt = lerp(h.tilt, idleTilt + talkTilt + L.x * 1.5 + (gh.rot || 0), kHead);
      h.bob = lerp(h.bob, (this.opts.idle ? Math.sin((this._vt / 1000) * 1.6) * 1.2 : 0) - energy * 2.5, 1 - Math.exp(-dt * 10));
      h.fx = lerp(h.fx, gh.x || 0, 1 - Math.exp(-dt * 24));
      h.fy = lerp(h.fy, gh.y || 0, 1 - Math.exp(-dt * 24));
      this._renderHead(h);
      // ---------- limbs ----------
      const held = this._held || {};
      const kLimb = 1 - Math.exp(-dt * 16);
      for (const L of Object.values(this.limbs)) {
        // a gesture moving this limb wins; otherwise a dragged joint, then a held pose, then rest
        const tgt = gp[L.name] ? { ...L.rest, ...(L.override || held[L.name]), ...gp[L.name] }
          : L.override || { ...L.rest, ...held[L.name] };
        // hand shape: open | fist | point | bird | palm | clap  (pose.hand = { armR: 'point' }; pose.fist = { armR: true } still works)
        if (L.shapes) {
          const pick = (p) => p?.hand?.[L.name] || (p?.fist?.[L.name] ? 'fist' : null);
          let want = (L.override && L.override.hand) || pick(gp) || pick(held) || 'open';
          if (!L.shapes[want] && want === 'bird') want = 'point';
          // the palm-out hand only shows while the arm is up: it turns over on the way up and back on the way down
          const raised = L.ang?.a > 150;
          if (want === 'palm' && !raised) want = 'open';
          else if (want === 'open' && L.shape === 'palm' && raised) want = 'palm';
          if (!L.shapes[want] && (want === 'palm' || want === 'clap')) want = 'open';
          if (want !== L.shape && L.shapes[want]) {
            L.shape = want;
            for (const [k, el] of Object.entries(L.shapes)) if (el) el.style.display = k === want ? '' : 'none';
          }
        }
        this._stepLimb(L, tgt, L.override ? 1 : kLimb, gp[L.name] || L.override || held[L.name]);
      }
      this._handles?.forEach((hd) => {
        const p = hd.limb.cur[hd.part];
        hd.el.setAttribute('cx', p[0].toFixed(1));
        hd.el.setAttribute('cy', p[1].toFixed(1));
        hd.el.classList.toggle('held', !!hd.limb.override);
      });

      // ---------- whole body (hop / sway) ----------
      const rt = { x: 0, y: 0, rot: 0, ...held.root, ...gp.root };
      const kr = 1 - Math.exp(-dt * 18);
      const R = this._root;
      R.x = lerp(R.x, rt.x, kr); R.y = lerp(R.y, rt.y, kr); R.rot = lerp(R.rot, rt.rot, kr);
      this._renderRoot(R);

      requestAnimationFrame(this._tick);
    }

    // ---- drawing hooks (Edgar's rig) ----
    _renderBrows() {
      this.el.browL.setAttribute('transform', `translate(0 ${this.face.browY.toFixed(2)}) rotate(${this.face.browRot.toFixed(2)} 142 72)`);
      this.el.browR.setAttribute('transform', `translate(0 ${this.face.browY.toFixed(2)}) rotate(${(-this.face.browRot).toFixed(2)} 240 72)`);
    }
    _renderEyes(blinkF, L) {
      this.el.eyes.forEach((eye, i) => {
        const base = this._eyeOverride[i] ?? this.face.eyeOpen;
        const open = base * blinkF[i];
        const closed = open < 0.12;
        eye.open.style.display = closed ? 'none' : '';
        eye.closed.style.display = closed ? 'inline' : 'none';
        if (!closed) {
          eye.open.setAttribute('transform', `translate(0 ${(eye.cy * (1 - open)).toFixed(2)}) scale(1 ${open.toFixed(3)})`);
          const s = this.face.pupil;
          eye.pupil.setAttribute('transform',
            `translate(${(L.x * 14 + eye.cx * (1 - s)).toFixed(2)} ${(L.y * 10 + eye.cy * (1 - s)).toFixed(2)}) scale(${s.toFixed(3)})`);
        }
      });
    }
    _renderHead(h) {
      const head = `translate(0 ${h.bob.toFixed(2)}) rotate(${h.tilt.toFixed(2)} 190 300)`;
      this.el.upperBack.setAttribute('transform', head);
      this.el.upperFront.setAttribute('transform', head);
      this.el.face?.setAttribute('transform', `translate(${h.fx.toFixed(2)} ${h.fy.toFixed(2)})`);
    }
    _renderRoot(R) {
      this.el.rig.setAttribute('transform', `translate(${R.x.toFixed(2)} ${R.y.toFixed(2)}) rotate(${R.rot.toFixed(2)} 190 425)`);
      const air = clamp(-R.y / 120, 0, 0.6); // shadow shrinks while airborne
      this.el.shadow.setAttribute('transform',
        `translate(${(218 + R.x * 0.6).toFixed(2)} 440) scale(${(1 - air * 0.5).toFixed(3)} ${(1 - air * 0.3).toFixed(3)}) translate(-218 -440)`);
      this.el.shadow.style.opacity = (1 - air).toFixed(3);
    }

    /** Ease one limb toward its target and draw it. top = the pose that decided it (gesture, dragged joint or held pose). */
    _stepLimb(L, tgt, k) {
      const c = L.cur;
      c.e = mix(c.e, tgt.e || L.rest.e, k);
      c.w = mix(c.w, tgt.w || L.rest.w, k);
      c.rot = lerp(c.rot || 0, tgt.rot || 0, k);
      this._renderLimb(L);
    }

    _renderLimb(L) {
      const { s } = L;
      const { e, w, rot } = L.cur;
      const c = limbCtrl(s, e, w);
      const f = (n) => n.toFixed(2);
      L.line.setAttribute('d', `M${f(s[0])},${f(s[1])} Q${f(c[0])},${f(c[1])} ${f(w[0])},${f(w[1])}`);
      const turn = limbAngle(s, e, w) - L.restAngle + (rot || 0);
      const w0 = L.rest.w;
      L.end.setAttribute('transform', `translate(${f(w[0])} ${f(w[1])}) rotate(${f(turn)}) translate(${f(-w0[0])} ${f(-w0[1])})`);
    }
  }

  /**
   * A cut-out puppet (puppets/bill/puppet.svg, docs/puppet-starter/puppet.svg): rigid parts that turn about pivots, instead of Edgar's bendable limbs.
   * It reuses everything else: speech, lip sync, tags, gestures, poses. Gestures are written for Edgar, so each
   * limb's pose (Edgar's elbow and wrist) becomes the angle of the whole arm or leg here.
   * The SVG needs: #rig, #shadow, #head (data-pivot), #eye-l/#eye-r (data-center) with #eye-l-closed/#eye-r-closed,
   * #brow-l/#brow-r (data-center), #mouth-rest and other #mouth-NAME frames, #arm-l/#arm-r (data-pivot, data-elbow,
   * data-wrist), #leg-l/#leg-r (data-pivot). The whole contract, checked on import, is docs/PUPPET_PACKAGE.md. l/r are the viewer's left and right. data-unit on the <svg>: its units per Edgar unit.
   * Optional on an arm: data-rest="a b" (its resting pose, when it isn't the one drawn), data-behind-below="a" (its
   * #arm-?-front part goes behind #torso while the arm hangs) and data-trim-below="a" (its .rest-trim parts only then).
   */
  // ---------------------------------------------------------------------------
  // Cut-out puppets (Bill): their own way of doing the gestures that need elbows.
  // Arms are joint angles measured outward from the body, the same for both sides:
  //   a = upper arm (90 hangs down, 180 straight out sideways, 270 straight up),
  //   b = elbow bend added to that for the forearm (negative folds it in across the body),
  //   h = hand turn at the wrist.   Legs: turn° about the hip, lift (knee up, in Edgar units: times data-unit in the drawing), foot° (+ lifts the toe).
  // Each takes Edgar's pose for the same moment (p) and keeps its face, body and timing.
  // ---------------------------------------------------------------------------
  const arm = (a, b = 0, h = 0) => ({ a, b, h });
  const CUT_POSES = {
    handsUp: { armL: arm(248, 12), armR: arm(248, 12), hand: { armL: 'palm', armR: 'palm' } },
    hips:    { armL: arm(142, -72, -45), armR: arm(138, -68, -45) },
    tada:    { armL: arm(212, 18, 15), armR: arm(212, 18, 15), hand: { armL: 'palm', armR: 'palm' } },
    shrug:   { armL: arm(104, 104, 40), armR: arm(104, 104, 40) },
    pointR:  { armR: arm(178, 2), hand: { armR: 'point' } },
    pointL:  { armL: arm(178, 2), hand: { armL: 'point' } },
    pointUp: { armR: arm(196, 74), hand: { armR: 'point' } },
  };
  const jabAt = (t) => (t > 160 && t < 460 ? Math.sin(((t - 160) / 300) * Math.PI) : 0);
  const fistShakeCut = (t, d, p, side) => {
    const k = clamp(Math.min((t - 180) / 120, (d - t) / 260), 0, 1), sx = wave(t, 7) * k, sy = wave(t + 35, 7) * k;
    return { [side]: arm(196 + 4 * sx, 72 + 10 * sy, 10 * sx) };
  };
  const CUT_GESTURES = {
    wave: (t, d, p) => ({ ...p, armR: arm(200, 84 + 16 * wave(t, 2), 14 * wave(t, 2)), hand: { armR: 'palm' } }),
    waveLeft: (t, d, p) => ({ ...p, armL: arm(200, 84 + 16 * wave(t, 2), 14 * wave(t, 2)), hand: { armL: 'palm' } }),
    hello: (t, d, p) => CUT_GESTURES.wave(t, d, p),
    raiseHands: (t, d, p) => ({ ...p, ...CUT_POSES.handsUp }), // (palms out: CUT_POSES)
    cheer: (t, d, p) => { const b = Math.abs(wave(t, 1.6)); return { ...p, armL: arm(238 + 14 * b, 14 + 8 * b), armR: arm(238 + 14 * b, 14 + 8 * b), hand: { armL: 'palm', armR: 'palm' } }; },
    shrug: (t, d, p) => ({ ...p, ...CUT_POSES.shrug, head: { y: 4 } }),
    point: (t, d, p) => ({ ...p, armR: arm(178 + 4 * jabAt(t), 2 - 4 * jabAt(t)) }),
    pointLeft: (t, d, p) => ({ ...p, armL: arm(178 + 4 * jabAt(t), 2 - 4 * jabAt(t)) }),
    pointUp: (t, d, p) => ({ ...p, armR: arm(196, 74 + 6 * jabAt(t)) }),
    tada: (t, d, p) => ({ ...p, ...CUT_POSES.tada }),
    hips: (t, d, p) => ({ ...p, ...CUT_POSES.hips }),
    clap: (t, d, p) => {
      const c = (1 - Math.cos((t / 1000) * Math.PI * 2 * 2.2)) / 2; // 0 apart → 1 together
      const L = arm(126 - 10 * c, -100 - 8 * c, -10 - 12 * c);
      // meet: a puppet with clapping hands (#hand-?-clap) brings its palms together instead (see _meetAim)
      return { ...p, armL: { ...L, meet: c }, armR: { ...L, meet: c }, hand: { armL: 'clap', armR: 'clap' } };
    },
    fistShake: (t, d, p) => ({ ...p, ...fistShakeCut(t, d, p, 'armR') }),
    fistShakeLeft: (t, d, p) => ({ ...p, ...fistShakeCut(t, d, p, 'armL') }),
    fistShakeBoth: (t, d, p) => ({ ...p, ...fistShakeCut(t, d, p, 'armR'), ...fistShakeCut(t + 70, d, p, 'armL') }),
    fingerWag: (t, d, p) => {
      const k = clamp(Math.min((t - 200) / 120, (d - t) / 280), 0, 1), s = Math.sin(((t - 200) / 1000) * Math.PI * 2 * 3) * k;
      return { ...p, armR: arm(150, 112, 22 * s) };
    },
    fingerWagLeft: (t, d, p) => {
      const k = clamp(Math.min((t - 200) / 120, (d - t) / 280), 0, 1), s = Math.sin(((t - 200) / 1000) * Math.PI * 2 * 3) * k;
      return { ...p, armL: arm(150, 112, 22 * s) };
    },
    flipOff: (t, d, p) => ({ ...p, armR: arm(152, 108 + 8 * (p.root?.y ? -p.root.y / 2 : 0)) }),
    flipOffLeft: (t, d, p) => ({ ...p, armL: arm(152, 108 + 8 * (p.root?.y ? -p.root.y / 2 : 0)) }),
    march: (t, d, p) => {
      const s = wave(t, 1.1), a = pos(s), b = pos(-s);
      return {
        ...p,
        legL: { lift: 26 * a, foot: 6 * a }, legR: { lift: 26 * b, foot: 6 * b },
        armL: arm(122 - 14 * s, 18 + 22 * b), armR: arm(122 + 14 * s, 4 + 22 * a),
      };
    },
    tapFoot: (t, d, p) => ({ ...p, legR: { foot: 18 * pos(wave(t, 3)) } }),
    dance: (t, d, p) => {
      const s = wave(t, 1), a = pos(s), b = pos(-s);
      return { ...p, armL: arm(132 + 96 * a, 14 + 56 * a, 20 * a), armR: arm(128 + 96 * b, 4 + 56 * b, 20 * b) };
    },
    // a kick swings the leg out with the knee up a little (all the way to level shows the top of the trouser leg)
    kick: (t, d, p) => { const a = Math.sin(Math.PI * t / d); return { ...p, legR: { turn: -62 * a, lift: 12 * a, foot: 15 * a }, armR: arm(150 * a + 128 * (1 - a), 4), armL: arm(150 * a + 132 * (1 - a), 14) }; },
    kickLeft: (t, d, p) => { const a = Math.sin(Math.PI * t / d); return { ...p, legL: { turn: 62 * a, lift: 12 * a, foot: -10 * a }, armR: arm(150 * a + 128 * (1 - a), 4), armL: arm(150 * a + 132 * (1 - a), 14) }; },
  };

  class CutoutPuppet extends EdgarPuppet {
    _bind($, root) {
      const pt = (el, a) => (el?.getAttribute(a) || '0 0').trim().split(/[\s,]+/).map(Number);
      this.unit = parseFloat(root.getAttribute('data-unit')) || 1;
      this.faceUnit = parseFloat(root.getAttribute('data-face-unit')) || this.unit / 2.3;
      // seen from the side: l is the far limb and r the near one, and every angle is measured forward (a: 90 hangs down, 180 straight ahead) for both
      const side = this.view === 'side', facesRight = side && this._drawnFacing(root) === 'right';
      const [l, r] = side ? ['far', 'near'] : ['l', 'r'];
      const rig = $('rig'), head = $('head');
      this.el = {
        rig, rigPivot: pt(rig, 'data-pivot'), shadow: $('shadow'), head, headPivot: pt(head, 'data-pivot'),
        brows: [l, r].map((k) => ({ g: $('brow-' + k), c: pt($('brow-' + k), 'data-center') })),
        eyes: [l, r].map((k) => ({ g: $('eye-' + k), closed: $('eye-' + k + '-closed'), c: pt($('eye-' + k), 'data-center') })),
      };
      const sh = this.el.shadow;
      if (sh) {
        this.el.shadowC = [parseFloat(sh.getAttribute('cx')) || 0, parseFloat(sh.getAttribute('cy')) || 0];
        const o = parseFloat(sh.getAttribute('opacity')); // (the style set while hopping replaces the attribute, so it carries it)
        this.el.shadowO = o >= 0 && o <= 1 ? o : 1;
      }
      // Gestures speak Edgar's pose numbers ({e, w, rot}); this puppet turns them into joint angles.
      // A cut-out gesture can also give angles directly: arms {a, b, h}, legs {turn, lift, foot} (see CUT_GESTURES).
      this.limbs = {};
      const parts = { armL: l, armR: r, legL: l, legR: r };
      const deg = (p, q) => Math.atan2(q[1] - p[1], q[0] - p[0]) * 180 / Math.PI;
      const dist = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
      for (const [name, d] of Object.entries(LIMBS)) {
        const k = parts[name], arm = name.startsWith('arm');
        const g = $((arm ? 'arm-' : 'leg-') + k);
        if (!g) continue;
        const edgarRight = name.endsWith('R'), right = side ? facesRight : edgarRight; // (which way is outward: his arm's, for his numbers, and this one's)
        const piv = pt(g, 'data-pivot');
        const L = {
          name, s: d.s, rest: { e: [...d.e], w: [...d.w], rot: 0 }, cur: { e: [...d.e], w: [...d.w], rot: 0 },
          shapes: null, shape: 'open', override: null, group: g, g, piv, right, edgarRight, arm,
          edgarRest: deg(d.s, d.w), edgarLen: dist(d.s, d.w),
        };
        if (arm) {
          const elbow = pt(g, 'data-elbow'), wrist = pt(g, 'data-wrist');
          const out = (p, q) => CutoutPuppet._out(deg(p, q), right);
          Object.assign(L, {
            front: $('arm-' + k + '-front'), fore: $('forearm-' + k), hand: $('hand-' + k), elbow, wrist,
            upRest: out(piv, elbow), b0: out(elbow, wrist) - out(piv, elbow),
          });
          // the resting pose: as drawn, or data-rest="a b" on the arm (upper arm and elbow bend, as in CUT_POSES)
          // (no attribute: NaN for both, so the drawn pose wins; Number('') would be 0, an arm straight up)
          const [ra, rb] = (g.getAttribute('data-rest') || '').trim().split(/[\s,]+/).filter(Boolean).map(Number);
          L.restA = Number.isFinite(ra) ? ra : L.upRest;
          L.restB = Number.isFinite(rb) ? rb : L.b0;
          const l1 = dist(piv, elbow), l2 = dist(elbow, wrist), rad = Math.PI / 180;
          const hand = [l1 * Math.cos(L.restA * rad) + l2 * Math.cos((L.restA + L.restB) * rad), l1 * Math.sin(L.restA * rad) + l2 * Math.sin((L.restA + L.restB) * rad)];
          L.outRest = [CutoutPuppet._out(L.edgarRest, edgarRight), CutoutPuppet._out(Math.atan2(hand[1], hand[0]) / rad, false)]; // Edgar's rest, and where this hand rests
          L.ang = { a: L.restA, b: L.restB, h: 0 };
          // data-behind-below="a" (with a #arm-?-front part): while the upper arm hangs lower than that, the forearm and hand
          // go behind the torso (a body turned a little away); raised, they come back in front of it for the gestures
          const behind = parseFloat(g.getAttribute('data-behind-below'));
          // data-trim-below="a": the .rest-trim parts of the arm (a clip and the outline along it, for the way it hangs) only while the upper arm is lower than that
          const trim = parseFloat(g.getAttribute('data-trim-below'));
          if (Number.isFinite(trim)) L.trim = { below: trim, on: null, els: [...g.querySelectorAll('.rest-trim')].map((el) => ({ el, clip: el.getAttribute('clip-path') })) };
          if (L.front && $('torso') && Number.isFinite(behind)) Object.assign(L, { behindBelow: behind, torso: $('torso'), frontParent: L.front.parentNode, frontNext: L.front.nextSibling, isBack: false });
          // extra hand shapes, if the art has them (hand-l-fist, hand-l-point, hand-l-bird: the middle finger, hand-l-palm: open, palm out,
          // hand-l-clap: seen edge-on, its data-palm the middle of the palm)
          const shapes = { open: $(`hand-${k}-open`), fist: $(`hand-${k}-fist`), point: $(`hand-${k}-point`), bird: $(`hand-${k}-bird`), palm: $(`hand-${k}-palm`), clap: $(`hand-${k}-clap`) };
          if (shapes.clap?.hasAttribute('data-palm')) L.palm = pt(shapes.clap, 'data-palm');
          if (Object.values(shapes).some((el, i) => i && el)) L.shapes = shapes; // no 'bird' drawn: it shows 'point'
        } else {
          const foot = $('foot-' + k);
          // #shin-? (optional; data-knee on the leg) bends at the knee, with the foot in it. From the side + swings forward, + bends the knee, + lifts the toe
          Object.assign(L, { foot, heel: pt(foot, 'data-pivot'), shin: $('shin-' + k), sole: $('sole-' + k), knee: pt(g, 'data-knee'), sg: right && side ? -1 : 1 });
          L.ang = { turn: 0, knee: 0, lift: 0, foot: 0 };
        }
        this.limbs[name] = L;
      }
    }
    /** An angle measured outward from the body (down 90, sideways 180, up 270), the same for both sides. */
    static _out(a, right) {
      let o = right ? 180 - a : a;
      o = ((o % 360) + 360) % 360;
      if (o >= 330) o -= 360; // just past straight up counts as up, not as across the body
      if (o < -90) o += 360;
      return o;
    }
    /** Which way a side view is drawn: its own name, or the one it mirrors. */
    _drawnFacing(root) { return root.getAttribute('data-mirrored') || root.getAttribute('data-profile'); }
    showHandles() { /* joint handles are Edgar-only */ }
    _pointerLook(e) {
      const r = this.svg.getBoundingClientRect();
      const vb = this.svg.viewBox.baseVal;
      const k = r.width / vb.width;
      const [fx, fy] = this.view === 'front' && this.el.eyes[0].g ? this.el.eyes[0].c : [this.el.headPivot[0] - 70, this.el.headPivot[1] - 90];
      const cx = r.left + (fx + 70 - vb.x) * k, cy = r.top + (fy - vb.y) * k;
      this._look.manual = true;
      this._look.tx = clamp((e.clientX - cx) / (100 * this.unit * k), -1, 1);
      this._look.ty = clamp((e.clientY - cy) / (100 * this.unit * k), -1, 1);
    }
    _renderBrows() {
      const f = this.faceUnit;
      this.el.brows.forEach((b, i) => {
        if (!b.g) return;
        const rot = i ? -this.face.browRot : this.face.browRot;
        b.g.setAttribute('transform', `translate(0 ${(this.face.browY * f).toFixed(2)}) rotate(${rot.toFixed(2)} ${b.c[0]} ${b.c[1]})`);
      });
    }
    _renderEyes(blinkF, L) {
      const f = this.faceUnit;
      this.el.eyes.forEach((eye, i) => {
        if (!eye.g) return;
        // (from the side there is one eye to see: a wink of either is a wink)
        const open = (this._eyeOverride[i] ?? this.face.eyeOpen) * (this.view === 'side' ? Math.min(...blinkF) : blinkF[i]);
        const closed = open < 0.15;
        eye.g.style.display = closed ? 'none' : '';
        if (eye.closed) eye.closed.style.display = closed ? 'inline' : 'none';
        if (closed) return;
        const [cx, cy] = eye.c, s = this.face.pupil;
        const x = L.x * 4.5 * f * (this.mirrored ? -1 : 1), y = L.y * 2 * f;
        eye.g.setAttribute('transform',
          `translate(${(x + cx).toFixed(2)} ${(y + cy).toFixed(2)}) scale(${s.toFixed(3)} ${(s * Math.min(1, open)).toFixed(3)}) translate(${-cx} ${-cy})`);
      });
    }
    _renderHead(h) {
      const [px, py] = this.el.headPivot, u = this.unit;
      this.el.head?.setAttribute('transform',
        `translate(${(h.fx * u * 0.35).toFixed(2)} ${(h.bob * u + h.fy * u * 0.35).toFixed(2)}) rotate(${h.tilt.toFixed(2)} ${px} ${py})`);
    }
    _renderRoot(R) {
      const u = this.unit, [px, py] = this.el.rigPivot;
      this.el.rig?.setAttribute('transform', `translate(${(R.x * u).toFixed(2)} ${(R.y * u).toFixed(2)}) rotate(${R.rot.toFixed(2)} ${px} ${py})`);
      const sh = this.el.shadow;
      if (!sh) return;
      // the shadow stays on the floor: undo the hop and the lean, keep the slide
      const air = clamp(-R.y / 120, 0, 0.6), [sx, sy] = this.el.shadowC;
      sh.setAttribute('transform', `rotate(${(-R.rot).toFixed(2)} ${px} ${py}) translate(0 ${(-R.y * u).toFixed(2)}) translate(${sx} ${sy}) scale(${(1 - air * 0.5).toFixed(3)} ${(1 - air * 0.3).toFixed(3)}) translate(${-sx} ${-sy})`);
      sh.style.opacity = (this.el.shadowO * (1 - air)).toFixed(3);
    }
    _gestureDef(name) {
      const act = this._action(name) || (name === 'walk' && this._action('march'));
      if (typeof act === 'object') return act;
      if (this.actions && !act && !this.actions.all) return null; // (not one it does in this profile)
      if (name === 'walk') name = 'march';
      const base = GESTURES[name], own = CUT_GESTURES[name];
      if (!base || !own) return base;
      return (this._cutDefs ||= {})[name] ||= { dur: base.dur, pose: (t, d) => own(t, d, base.pose(t, d)) };
    }
    _poseDef(name) { return !this.actions || this.actions.all || this._action(name) ? CUT_POSES[name] || POSES[name] : null; }
    /** What the manifest says about an action in the profile showing: its frames (compiled), true (the built-in one) or undefined. */
    _action(name) { const n = String(name).toLowerCase(), k = Object.keys(this.actions || {}).find((x) => x.toLowerCase() === n && x !== 'all'); return k && this.actions[k]; }
    _gestureKey(name) {
      const n = String(name).toLowerCase(), mine = Object.entries(this.actions || {}).find(([k, a]) => k.toLowerCase() === n && typeof a === 'object');
      const k = mine ? mine[0] : super._gestureKey(name);
      return k && this._gestureDef(k) ? k : undefined;
    }
    /** Joint angles this limb should head for: given directly by a cut-out pose, else worked out from Edgar's numbers. */
    _limbAim(L, tgt, top) {
      if (L.arm) {
        if (top && top.meet != null && L.palm) return this._meetAim(L, top.meet);
        if (top && top.a != null) return { a: top.a, b: top.b ?? L.restB, h: top.h ?? 0 };
        // Edgar's shoulder→wrist direction, as an outward angle, mapped onto this arm: his rest → its rest;
        // straight down, across, up and just past up stay put. The arm keeps its resting bend.
        const w = tgt.w || L.rest.w;
        const o = CutoutPuppet._out(Math.atan2(w[1] - L.s[1], w[0] - L.s[0]) * 180 / Math.PI, L.edgarRight ?? L.right);
        const [eR, oR] = L.outRest;
        const map = [[-90, -90], [60, 60], [eR, oR], [270, 270], [330, 330]];
        let out = o;
        for (let i = 0; i < map.length - 1; i++) {
          const [x0, y0] = map[i], [x1, y1] = map[i + 1];
          if (o >= x0 && o <= x1) { out = y0 + (y1 - y0) * (o - x0) / (x1 - x0 || 1); break; }
        }
        return { a: L.restA + out - oR, b: L.restB, h: 0 };
      }
      if (top && (top.turn != null || top.lift != null || top.foot != null || top.knee != null)) return { turn: top.turn ?? 0, knee: top.knee ?? 0, lift: (top.lift ?? 0) * this.unit, foot: top.foot ?? 0 };
      // leg: swing by the change in Edgar's hip→ankle direction; a shorter leg (knee up) lifts the foot
      const w = tgt.w || L.rest.w;
      let turn = Math.atan2(w[1] - L.s[1], w[0] - L.s[0]) * 180 / Math.PI - L.edgarRest;
      turn = ((turn + 540) % 360) - 180;
      const lift = Math.max(0, L.edgarLen - Math.hypot(w[0] - L.s[0], w[1] - L.s[1])) * this.unit;
      const rot = tgt.rot || 0;
      return { turn, knee: 0, lift, foot: L.edgarRight ?? L.right ? -rot : rot }; // his foot turns are mirrored; here + lifts the toe
    }
    /** Joint angles that bring this hand's palm (data-palm) to the middle of the chest, fingers up: c 0 apart → 1 touching the other one. */
    _meetAim(L, c) {
      c = Math.min(1.03, c * 1.7); // (stay together a moment: the arms ease toward this, and would turn back before they touched)
      const rad = Math.PI / 180, sg = L.right ? -1 : 1, [px, py] = L.piv;
      const other = this.limbs[L.right ? 'armL' : 'armR'] || L;
      const l1 = Math.hypot(L.elbow[0] - px, L.elbow[1] - py), l2 = Math.hypot(L.wrist[0] - L.elbow[0], L.wrist[1] - L.elbow[1]);
      const up = -90 + 14 * (1 - c); // which way the fingers point (outward angle): straight up as the palms meet
      const turn = (up - L.upRest - L.b0) * sg * rad, vx = L.palm[0] - L.wrist[0], vy = L.palm[1] - L.wrist[1];
      // the wrist: where it must be for the palm to be on the middle line, at chest height
      const x = (px + other.piv[0]) / 2 - sg * 0.3 * l1 * (1 - c) - (vx * Math.cos(turn) - vy * Math.sin(turn));
      const y = py + 0.62 * l1;
      const dx = (x - px) * sg, dy = y - py;
      const dist = clamp(Math.hypot(dx, dy), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.01), dir = Math.atan2(dy, dx) / rad;
      const corner = (p, q) => Math.acos(clamp((p * p + dist * dist - q * q) / (2 * p * dist), -1, 1)) / rad;
      const a = dir + corner(l1, l2), fore = dir - corner(l2, l1); // (elbow out and down)
      return { a, b: fore - a, h: up - fore };
    }
    _stepLimb(L, tgt, k, top) {
      const c = L.cur;
      c.e = mix(c.e, tgt.e || L.rest.e, k);
      c.w = mix(c.w, tgt.w || L.rest.w, k);
      c.rot = lerp(c.rot || 0, tgt.rot || 0, k);
      const aim = this._limbAim(L, tgt, top);
      for (const key in aim) L.ang[key] = lerp(L.ang[key], aim[key], k);
      this._renderLimb(L);
    }
    _renderLimb(L) {
      const A = L.ang, r = (deg, [x, y]) => `rotate(${deg.toFixed(2)} ${x} ${y})`;
      if (L.arm) {
        const sg = L.right ? -1 : 1; // outward angles grow clockwise on the viewer's left, anticlockwise on the right
        const up = r((A.a - L.upRest) * sg, L.piv);
        L.g.setAttribute('transform', up);
        L.front?.setAttribute('transform', up);
        L.fore?.setAttribute('transform', r((A.b - L.b0) * sg, L.elbow));
        L.hand?.setAttribute('transform', r(A.h * sg, L.wrist));
        if (L.trim) {
          const T = L.trim, on = A.a < T.below + (T.on ? 2 : -2);
          if (on !== T.on) {
            T.on = on;
            for (const { el, clip } of T.els) {
              if (clip) { if (on) el.setAttribute('clip-path', clip); else el.removeAttribute('clip-path'); }
              else el.style.display = on ? '' : 'none';
            }
          }
        }
        if (L.behindBelow != null) {
          const back = A.a < L.behindBelow + (L.isBack ? 2 : -2); // (a little give, so it doesn't flicker at the line)
          if (back !== L.isBack) {
            L.isBack = back;
            if (back) L.torso.before(L.front); else L.frontParent.insertBefore(L.front, L.frontNext);
          }
        }
      } else {
        const sg = L.sg || 1;
        L.g.setAttribute('transform', `translate(0 ${(-A.lift).toFixed(2)}) ${r(A.turn * sg, L.piv)}`);
        let foot = r(A.foot * sg, L.heel);
        if (this.view === 'side') L.shin?.setAttribute('transform', r(-A.knee * sg, L.knee));
        else if (L.shin) { // (seen from in front or behind, a bent knee is a shorter shin; from behind the sole of the shoe comes into view)
          const k = clamp(A.knee, 0, 80) * Math.PI / 180, c = Math.cos(k), flat = (s, y) => `translate(0 ${(y * (1 - s)).toFixed(2)}) scale(1 ${s.toFixed(4)})`;
          L.shin.setAttribute('transform', flat(c, L.knee[1]));
          foot = `${flat(1 / c, L.heel[1])} ${foot}`;
          L.sole?.setAttribute('transform', flat(Math.max(0.001, Math.sin(k)), L.heel[1] + 24 * this.unit / 1.95));
        }
        L.foot?.setAttribute('transform', foot);
      }
    }
  }

  /**
   * Edgar with other sides to him (his drawing composed with them, see composeProfiles). From the front he is exactly EdgarPuppet, bendable limbs and all;
   * his other sides are cut-out drawings, moved as CutoutPuppet moves them. So everything the two do differently asks which side is showing.
   */
  class TurningEdgar extends CutoutPuppet {}
  for (const m of Object.getOwnPropertyNames(CutoutPuppet.prototype)) {
    const cut = CutoutPuppet.prototype[m], own = EdgarPuppet.prototype[m];
    if (m !== 'constructor' && own) TurningEdgar.prototype[m] = function (...a) { return (this.view === 'front' ? own : cut).apply(this, a); };
  }

  /**
   * A 3D puppet: a rigged glTF model. The brain is the same (speech, lip sync, tags, gestures, poses, blinking, gaze); it draws nothing itself, it works out
   * what every part should be doing and editor/body3d.mjs turns the model's bones to it each frame (onFrame). The model's own animations are gestures too
   * (options.model.clips: [{ action, clip, dur }]), and come before a built-in one of the same name: [wave] is the model's own Wave if it has one.
   * Its svg is an empty stand-in (EdgarPuppet.modelSvg) that is as big as the figure: what the stage measures and clicks.
   */
  class ModelPuppet extends CutoutPuppet {
    _bind($) {
      this.unit = this.faceUnit = 1;
      this.el = { shadow: $('shadow') };
      this.eyesOpen = [1, 1];
      this.clip = null; // the model's own animation playing now: { clip, t (s) }
      this.limbs = {};
      for (const [name, d] of Object.entries(LIMBS)) {
        const right = name.endsWith('R'), isArm = name.startsWith('arm'), at = Math.atan2(d.w[1] - d.s[1], d.w[0] - d.s[0]) * 180 / Math.PI;
        const L = { name, s: d.s, rest: { e: [...d.e], w: [...d.w], rot: 0 }, cur: { e: [...d.e], w: [...d.w], rot: 0 }, shapes: null, shape: 'open', override: null, right, arm: isArm, on: 0,
          edgarRest: at, edgarLen: Math.hypot(d.w[0] - d.s[0], d.w[1] - d.s[1]) };
        if (isArm) Object.assign(L, { restA: 97, restB: -5, outRest: [CutoutPuppet._out(at, right), 94.5], ang: { a: 97, b: -5, h: 0 } });
        else L.ang = { turn: 0, knee: 0, lift: 0, foot: 0 };
        this.limbs[name] = L;
      }
    }
    get _clips() { return this.opts?.model?.clips || []; }
    _clipFor(name) { const n = String(name).toLowerCase(); return this._clips.find((c) => c.action.toLowerCase() === n); }
    _gestureKey(name) { return this._clipFor(name)?.action || super._gestureKey(name); }
    _gestureDef(name) {
      let c = this._clipFor(name), loop = !!c && name === 'walk';
      if (!c && (name === 'march' || name === 'walk')) { c = ['walk', 'walking', 'walkCycle', 'walkInPlace'].map((n) => this._clipFor(n)).find(Boolean); loop = !!c; } // (walking across the stage: its own walk, round and round)
      if (!c) return super._gestureDef(name);
      return { own: true, dur: loop && name !== 'walk' ? GESTURES.march.dur : c.dur * 1000, pose: (t) => { this._clipNext = { clip: c.clip, t: loop ? (t / 1000) % c.dur : Math.min(t / 1000, c.dur) }; return {}; } };
    }
    _pointerLook(e) {
      const r = this.svg.getBoundingClientRect();
      this._look.manual = true;
      this._look.tx = clamp((e.clientX - r.left - r.width / 2) / (r.width * 0.8), -1, 1);
      this._look.ty = clamp((e.clientY - r.top - r.height * 0.15) / (r.height * 0.6), -1, 1);
    }
    /** Stop talking and acting: one of the model's own animations stops too (they can be long; a built-in gesture is left to finish). */
    stop(opts = {}) {
      super.stop(opts);
      if (opts.keepActions || !this._gesture?.def.own) return;
      const g = this._gesture;
      this._gesture = null;
      g.resolve(false);
    }
    _renderBrows() {}
    _renderEyes(blinkF) { this.eyesOpen = [0, 1].map((i) => (this._eyeOverride[i] ?? this.face.eyeOpen) * blinkF[i]); }
    _renderHead() {}
    _renderLimb() {}
    _stepLimb(L, tgt, k, top) {
      super._stepLimb(L, tgt, k, top);
      L.on = lerp(L.on, top ? 1 : 0, Math.min(1, k * 0.7)); // how much this limb is the gesture's or pose's, not the model's own idle's
    }
    _renderRoot(R) {
      const air = clamp(-R.y / 120, 0, 0.6), c = this._shadowC ||= [+this.el.shadow?.getAttribute('cx') || 0, +this.el.shadow?.getAttribute('cy') || 0];
      this.el.shadow?.setAttribute('transform', `translate(${(R.x + c[0]).toFixed(2)} ${c[1]}) scale(${(1 - air * 0.5).toFixed(3)}) translate(${-c[0]} ${-c[1]})`);
      this.clip = this._clipNext || null;
      this._clipNext = null;
      this.onFrame?.();
    }
  }
  /** The stand-in drawing of a 3D puppet (see ModelPuppet), from its manifest's model: { box: [w, h, d] }. Its figure is 440 units tall, its feet at y 478. */
  EdgarPuppet.modelSvg = (model) => {
    const [w, h] = model?.box || [0.5, 1], fw = Math.min(900, Math.max(60, (440 * w) / (h || 1))), W = Math.max(320, Math.ceil(fw + 60)), cx = W / 2, hw = Math.min(fw, 120);
    const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" class="puppet-svg" data-rig="model" data-unit="1" viewBox="0 0 ${W} 500" role="img" data-figure="${cx - fw / 2} 38 ${fw} 440">
<ellipse id="shadow" cx="${cx}" cy="477" rx="${Math.min(fw * 0.42, 130)}" ry="11" opacity=".2"/><g fill-opacity="0"><rect id="body" x="${cx - fw / 2}" y="38" width="${fw}" height="440"/><rect id="head" x="${cx - hw / 2}" y="38" width="${hw}" height="105"/></g>
${FRAMES.map((f) => `<g id="mouth-${f}"${f === 'rest' ? '' : ' display="none"'}/>`).join('')}</svg>`, 'image/svg+xml');
    return document.importNode(doc.documentElement, true);
  };

  /**
   * One svg with every side of a puppet in it: front is its drawing, drawings the others by profile name ({ left: <svg>, … }), profiles the manifest's
   * (a profile can be another one mirrored: { right: { mirror: 'left' } }; parts of class "mirror-hide", lettering say, are left out of it). Each side is a
   * <g data-profile>, only the front showing, and its ids start with the profile's name (left-rig). A puppet with only a front is returned as it is.
   */
  EdgarPuppet.composeProfiles = (front, drawings = {}, profiles = {}) => {
    const names = Object.keys(profiles).filter((n) => n !== 'front' && drawings[profiles[n].mirror || n]);
    if (!names.length) return front;
    const NS = 'http://www.w3.org/2000/svg', out = front.cloneNode(false);
    const side = (name, src, mirror) => {
      const g = document.createElementNS(NS, 'g'), art = src.cloneNode(true);
      g.setAttribute('data-profile', name);
      for (const a of ['data-unit', 'data-face-unit']) if (src.hasAttribute(a)) g.setAttribute(a, src.getAttribute(a));
      let into = g;
      if (mirror) {
        art.querySelectorAll('.mirror-hide').forEach((x) => x.remove());
        g.setAttribute('data-mirrored', mirror);
        into = g.appendChild(document.createElementNS(NS, 'g'));
        const x = parseFloat(art.querySelector('#rig')?.getAttribute('data-pivot')) || 0;
        into.setAttribute('transform', `matrix(-1 0 0 1 ${2 * x} 0)`); // (about its feet, so it turns on the spot)
      }
      if (name !== 'front') {
        g.style.display = 'none';
        const ids = new Set(), p = name + '-', fix = (v) => v.replace(/url\(#([^)]+)\)/g, (m, id) => (ids.has(id) ? `url(#${p}${id})` : m));
        art.querySelectorAll('[id]').forEach((el) => { ids.add(el.id); el.id = p + el.id; });
        for (const el of art.querySelectorAll('*')) for (const a of [...el.attributes]) {
          if ((a.name === 'href' || a.name === 'xlink:href') && a.value[0] === '#' && ids.has(a.value.slice(1))) el.setAttribute(a.name, '#' + p + a.value.slice(1));
          else if (a.value.includes('url(#')) el.setAttribute(a.name, fix(a.value));
        }
      }
      into.append(...art.childNodes);
      return g;
    };
    out.appendChild(side('front', front));
    for (const n of names) out.appendChild(side(n, drawings[profiles[n].mirror || n], profiles[n].mirror));
    return out;
  };

  EdgarPuppet.FRAMES = FRAMES;
  EdgarPuppet.OPENNESS = OPENNESS;
  EdgarPuppet.GESTURES = GESTURES;
  EdgarPuppet.POSES = POSES;
  EdgarPuppet.EYE_TAGS = EYE_TAGS;
  EdgarPuppet.LOOK_TAGS = LOOK_TAGS;
  EdgarPuppet.LIMBS = LIMBS;
  EdgarPuppet.EXPRESSIONS = EXPRESSIONS;
  EdgarPuppet.VISEME_FRAME = VISEME_FRAME;
  EdgarPuppet.TRACK_FRAME = TRACK_FRAME;
  EdgarPuppet.RHUBARB = RHUBARB;
  EdgarPuppet.wordToVisemes = wordToVisemes;
  EdgarPuppet.alignmentToCues = alignmentToCues;
  EdgarPuppet.textToTimeline = textToTimeline;
  EdgarPuppet.prepareSpeech = prepareSpeech;
  EdgarPuppet.forgetSpeech = () => speechAhead.clear();
  global.EdgarPuppet = EdgarPuppet;
  global.CutoutPuppet = CutoutPuppet;
  global.ModelPuppet = ModelPuppet;
  /** The right puppet class for a drawing: data-rig on the <svg>: "cutout" → CutoutPuppet, "model" → ModelPuppet; else Edgar's rig, with or without other sides. */
  EdgarPuppet.create = (svg, options) => new ({ cutout: CutoutPuppet, model: ModelPuppet }[svg.getAttribute('data-rig')] || (svg.querySelector(':scope > [data-profile]') ? TurningEdgar : EdgarPuppet))(svg, options);
})(window);
