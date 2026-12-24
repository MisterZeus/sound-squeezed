// The sounds to try things on: music made here in code, a public-domain voice,
// and the reader's own. 48,000 samples a second, from -1 to 1.
//
// A sound is one channel. If it was made in stereo, its `sides` property holds [left, right].

import { away } from "./away.js";
import { RATE } from "./codec.js";

export const SECONDS = 8;
const LENGTH = RATE * SECONDS;

/** Random numbers that come out the same every time (mulberry32). */
export function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Scale so the loudest moment is at 0.7. */
export function level(samples) {
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  return peak > 0 ? samples.map(v => (v * 0.7) / peak) : samples;
}

const SHAKER = 0.75;

/** A filter that keeps the pitches around `centre` (in Hz). Low q is wide. */
function bandpass(centre, q) {
  const w = (2 * Math.PI * centre) / RATE, a = Math.sin(w) / (2 * q), k = 1 / (1 + a);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return x => {
    const y = k * (a * (x - x2) + 2 * Math.cos(w) * y1 - (1 - a) * y2);
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

/** One sound from a left and a right, keeping both. */
export function fromSides(sides) {
  const [left, right] = sides;
  const mix = level(left.map((v, i) => (v + right[i]) / 2));
  let peak = 1e-9;
  for (const side of sides) for (const v of side) peak = Math.max(peak, Math.abs(v));
  mix.sides = sides.map(side => side.map(v => (v * 0.7) / peak));
  return mix;
}

/**
 * Four bars of made-up music: plucked notes, a bass, a drum and a shaker. In stereo,
 * the notes swap sides, each with an echo on the other, and the shaker is on the right.
 */
function music(stereo = false) {
  const middle = new Float32Array(LENGTH), left = stereo && new Float32Array(LENGTH), right = stereo && new Float32Array(LENGTH);
  const shaker = stereo ? new Float32Array(LENGTH) : middle, next = random(5);
  const add = (out, at, seconds, f) => {
    const start = Math.round(at * RATE), n = Math.round(seconds * RATE);
    for (let i = 0; i < n; i++) out[(start + i) % LENGTH] += f(i / RATE) * Math.min(1, (n - i) / 400);
  };
  const pluck = (out, step, at, loud, life, harmonics) => {
    const f = 220 * 2 ** (step / 12), start = Math.round(at * RATE);
    for (let h = 1; h <= harmonics && f * h < 16000; h++) {
      // A dying note is a point going round a shrinking circle: turn and shrink
      // it a little per sample. Higher harmonics die away sooner.
      const shrink = Math.exp(-h / (life * RATE)), turn = (2 * Math.PI * f * h) / RATE;
      const c = Math.cos(turn) * shrink, s = Math.sin(turn) * shrink;
      let x = loud / h ** 1.3, y = 0;
      const end = Math.min(3, (8 * life) / h) * RATE, attack = 0.002 * RATE;
      for (let i = 0, j = start; i < end; i++, j++) {
        if (j >= LENGTH) j -= LENGTH;  // tails run on into the loop's start
        out[j] += y * Math.min(1, i / attack, (end - i) / 400);
        const turned = x * c - y * s;
        y = x * s + y * c;
        x = turned;
      }
    }
  };
  const chords = [[0, 3, 7, 12], [-4, 0, 3, 8], [3, 7, 10, 15], [-2, 2, 5, 10]];
  const order = [0, 2, 3, 1, 2, 3, 1, 2];
  chords.forEach((chord, bar) => {
    order.forEach((n, i) => pluck(stereo ? (i % 2 ? right : left) : middle, chord[n] + (i > 4 ? 12 : 0), bar * 2 + i * 0.25, i % 4 ? 0.3 : 0.42, 0.4, 14));
    pluck(middle, chord[0] - 24, bar * 2, 0.6, 0.8, 6);
    pluck(middle, chord[0] - 24, bar * 2 + 1.25, 0.45, 0.6, 6);
    for (let beat = 0; beat < 4; beat += 2) {  // a soft drum, falling in pitch
      add(middle, bar * 2 + beat / 2, 0.25, t => 0.75 * Math.exp(-t / 0.06) * Math.sin(2 * Math.PI * (48 * t + 5 * (1 - Math.exp(-t / 0.03)))));
    }
    // A shaker: bursts of noise around 7,000 Hz. They fall between the notes,
    // where they're easy to hear, soft and strong by turns. More than this gets annoying.
    for (let i = 0; i < 8; i++) {
      const loud = i % 2 ? SHAKER : SHAKER * 0.4, hiss = bandpass(7000, 0.9);
      add(shaker, bar * 2 + i * 0.25 + 0.125, 0.12, t => loud * hiss(next() * 2 - 1) * Math.min(1, t / 0.012) * Math.exp(-t / 0.04));
    }
  });
  if (!stereo) return level(middle);
  const late = Math.round(RATE * 0.375);
  const mix = (near, far, shake) => near.map((v, i) =>
    middle[i] + 0.72 * v + 0.28 * far[i] + 0.25 * far[(i - late + LENGTH) % LENGTH] + shake * shaker[i]);
  return fromSides([mix(left, right, 0.1), mix(right, left, 0.9)]);
}

/**
 * Sharp wooden taps with silence between them, at uneven times. Each lands 17 to
 * 19 ms into one of Opus's 20 ms slices, where a smear before it is longest.
 */
function taps() {
  const out = new Float32Array(LENGTH), next = random(9);
  const times = [0.3, 0.8, 1.05, 1.6, 2.1, 2.35, 2.6, 3.1, 3.65, 4.1, 4.35, 4.9, 5.4, 5.65, 5.9, 6.4, 6.95, 7.4];
  times.forEach((time, n) => {
    const slice = Math.round(time * 50) * 960 - 312;  // the encoder looks 312 samples ahead
    const start = slice + Math.round((17 + (n % 4) * 0.7) * 48), f = n % 3 ? 1150 : 860;
    for (let i = 0; i < RATE * 0.09; i++) {
      const t = i / RATE;
      out[start + i] += Math.min(1, i / 12) * (Math.exp(-t / 0.011) * Math.sin(2 * Math.PI * f * t)
        + 0.7 * Math.exp(-t / 0.006) * Math.sin(2 * Math.PI * f * 2.71 * t)
        + 0.5 * Math.exp(-t / 0.003) * Math.sin(2 * Math.PI * f * 5.1 * t) + 1.2 * Math.exp(-t / 0.004) * (next() * 2 - 1));
    }
  });
  return level(out);
}

const made = {};
export const SOUNDS = {
  music: { label: "Music, made in code", compose: () => music() },
  wide: { label: "Music, in stereo", compose: () => music(true) },
  taps: { label: "Sharp taps, made in code", compose: () => taps() },
  voice: {
    label: "A voice",
    make: async () => {
      const { decodeFile } = await import("./player.js");
      const file = await fetch("sounds/voice.flac");
      if (!file.ok) throw new Error(`voice.flac: ${file.status}`);
      const samples = await decodeFile(await file.arrayBuffer());
      return level(samples.slice(0, LENGTH));
    },
  },
};

/** What most sections offer. They work on one channel. */
export const MENU = ["music", "taps", "voice"];

// The reader's own sound, shared by the sections that take one, until the page closes.
export const own = { count: 0, listeners: [] };
export function setOwnSound(samples) {
  made.own = samples;
  own.count++;
  own.listeners.forEach(f => f());
}

const making = {};
async function compose(name) {
  const { samples, sides } = await away({ make: name }, () => {
    const samples = SOUNDS[name].compose();
    return { samples, sides: samples.sides };
  });
  if (sides) samples.sides = sides;
  return samples;
}

/** Make or fetch a sound. Once done, `soundNow` has it at once. */
export async function getSound(name) {
  return (made[name] ??= await (making[name] ??= SOUNDS[name].compose ? compose(name) : SOUNDS[name].make())
    .finally(() => delete making[name]));
}
export const soundNow = name => made[name];
/** Its left and right. The same twice, if it was never in stereo. */
export const sidesNow = name => made[name].sides ?? [made[name], made[name]];

/** A name for a sound's exact contents, for remembering results made from it. */
export const soundKey = name => (name === "own" ? `own${own.count}` : name);
