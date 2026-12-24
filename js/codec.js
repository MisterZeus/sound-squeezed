// The real Opus codec (opus.wasm, built by tools/opus/build.sh), wrapped for the
// page. No DOM in here, so the tests can run it under Node too.
//
// squeeze() runs a whole sound through the encoder and decoder, keeps every
// packet, and notes what the codec did with each slice (tools/opus/trace.h).

export const RATE = 48000;
export const EDGES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 20, 24, 28, 34, 40, 48, 60, 78, 100];  // in 200 Hz steps
export const BANDS = 21;
export const STAGES = 12;
const MOST = 960;

let x, f32, i32, u8;

/** Whether this is the slower copy of Opus, in plain JavaScript. */
export let plain = false;

/**
 * Load the codec. Some browsers, or add-ons such as NoScript, take WebAssembly
 * away. Then the same codec, translated to plain JavaScript, stands in.
 * `bytes` is for tests; the page fetches it.
 */
export async function load(bytes) {
  if (typeof WebAssembly === "undefined") {
    x = await import("./opus-plain.js");
    plain = true;
  } else {
    bytes ??= await fetch(new URL("../opus.wasm", import.meta.url)).then(r => {
      if (!r.ok) throw new Error(`opus.wasm: ${r.status}`);
      return r.arrayBuffer();
    });
    const env = Object.fromEntries(["sin", "cos", "tan", "acos", "atan", "atan2", "exp", "log", "log10", "pow", "tanh"]
      .map(k => [k, Math[k]]));
    x = (await WebAssembly.instantiate(bytes, { env })).instance.exports;
  }
  f32 = new Float32Array(x.memory.buffer);
  i32 = new Int32Array(x.memory.buffer);
  u8 = new Uint8Array(x.memory.buffer);
}

/** Read the C struct in trace.h, field by field and in the same order. */
function readTrace() {
  let at = x.trace() / 4;
  const ints = n => i32.slice(at, at += n), floats = n => f32.slice(at, at += n);
  const [n, short] = ints(2);
  const loud = floats(BANDS), shape = floats(MOST).slice(0, n);
  const total = ints(STAGES), raw = ints(STAGES);
  const coarse = floats(BANDS), fineLoud = floats(BANDS), final = floats(BANDS);
  const bits = ints(BANDS), pulses = ints(BANDS), filled = ints(BANDS), fine = ints(BANDS);
  const boost = ints(BANDS), resolution = ints(BANDS);
  const [coded, trim, spread, pitch, silence, bands, channels, sharedFrom, separate] = ints(9);
  // Above the last band sent there's only leftover memory.
  const made = floats(MOST).slice(0, n).fill(0, Math.min(n, (EDGES[bands] * n) / 120));
  return { n, short, loud, shape, total, raw, coarse, fineLoud, final, bits, pulses, filled, fine,
    boost, resolution, coded, trim, spread, pitch, silence, bands, channels, sharedFrom, separate, made };
}

/** The Speech struct in trace.h, in the same order. Null if SILK wasn't used. */
function readSpeech() {
  let at = x.speech() / 4;
  const ints = n => i32.slice(at, at += n), floats = n => f32.slice(at, at += n);
  const [rate, n, kind, order, parts] = ints(5);
  if (!n) return null;
  const lag = ints(4).slice(0, parts), [settings, mistakes] = ints(2);
  const [said, first, second] = [0, 0, 0].map(() => floats(320).slice(0, n));
  return { rate, n, kind, order, lag, settings: settings / 8, mistakes: mistakes / 8, said, first, second };
}

// Moving samples in and out of the codec's memory, where two channels take turns.
function put(from, at, many) {
  if (many === 1) f32.set(from, at);
  else for (let i = 0; i < from.length; i++) f32[at + i * many] = from[i];
}
function take(to, start, n, at, many) {
  if (many === 1) to.set(f32.subarray(at, at + n), start);
  else for (let i = 0; i < n; i++) to[start + i] = f32[at + i * many];
}

export const MODES = { auto: 0, speech: 1, music: 2, both: 3 };

/**
 * Squeeze a sound and open it up again. For stereo, `input` is [left, right], and so is `samples`.
 * Options: bitrate (bits a second), size (samples a slice), mode (a key of MODES),
 * constant (every packet the same size), trace (keep notes; "speech" for SILK's), empty (leave holes),
 * whole (never cut a slice into short pieces), lost (the numbers of packets that
 * never arrive; the decoder covers for them).
 * Returns { samples, packets, traces, delay, size }. samples lines up with the input.
 */
export function squeeze(input, { bitrate = 64000, size = 960, mode = "music", constant = false, trace = false, empty = false,
  whole = false, lost = [] } = {}) {
  const sides = Array.isArray(input) ? input : [input], many = sides.length, length = sides[0].length;
  const delay = x.start(bitrate, MODES[mode], constant ? 1 : 0, whole ? 1 : 0, sides.length), missing = new Set(lost);
  if (delay < 0) throw new Error(`Opus error ${delay}`);
  const count = Math.ceil((length + delay) / size);
  const out = sides.map(() => new Float32Array(count * size)), packets = [], traces = [];
  const sound = x.sound() / 4, packet = x.packet();
  for (let i = 0; i < count; i++) {
    f32.fill(0, sound, sound + size * many);
    sides.forEach((side, c) => put(side.subarray(i * size, (i + 1) * size), sound + c, many));
    const bytes = x.encode(size);
    if (bytes < 0) throw new Error(`Opus error ${bytes}`);
    packets.push(u8.slice(packet, packet + bytes));
    if (missing.has(i)) x.cover(size); else x.decode(bytes, empty ? 1 : 0);
    out.forEach((side, c) => take(side, i * size, size, sound + c, many));
    if (trace === "speech") traces.push(readSpeech()); else if (trace) traces.push(readTrace());
  }
  const samples = out.map(side => side.slice(delay, delay + length));
  return { samples: many > 1 ? samples : samples[0], packets, traces, delay, size };
}

/** Which slice holds a sample of the input. The encoder looks at it `delay` later. */
export const sliceAt = (sample, { size, delay, packets }) =>
  Math.min(packets.length - 1, Math.floor((sample + delay) / size));

export const SLICE = 960, SHARED = 120;

/**
 * A sound as pitches, by Opus's own transform: an array of slices, each 960
 * numbers. Slice k covers samples 960k - 120 to 960k + 960.
 */
export function toPitches(input) {
  const count = Math.ceil((input.length + SHARED) / SLICE), out = [];
  const work = x.work() / 4;
  for (let k = 0; k < count; k++) {
    for (let i = 0; i < SLICE + SHARED; i++) f32[work + i] = input[k * SLICE - SHARED + i] ?? 0;
    x.to_pitches();
    out.push(f32.slice(work, work + SLICE));
  }
  return out;
}

/** And back into sound. */
export function toSound(slices, length) {
  const work = x.work() / 4, sound = x.sound() / 4;
  const out = new Float32Array(slices.length * SLICE);
  f32.fill(0, sound, sound + SLICE + SHARED);
  slices.forEach((s, k) => {
    f32.set(s, work);
    x.to_sound();
    out.set(f32.subarray(sound, sound + SLICE), k * SLICE);
    f32.copyWithin(sound, sound + SLICE, sound + SLICE + SHARED);
  });
  return out.slice(SHARED, SHARED + length);
}

/** What the first byte of a packet says (RFC 6716, section 3.1). */
export function readFirstByte(byte) {
  const config = byte >> 3;
  const mode = config < 12 ? "SILK" : config < 16 ? "Hybrid" : "CELT";
  const ms = config < 12 ? [10, 20, 40, 60][config & 3] : config < 16 ? [10, 20][config & 1] : [2.5, 5, 10, 20][config & 3];
  const top = config < 12 ? [4000, 6000, 8000][config >> 2] : config < 16 ? [12000, 20000][(config - 12) >> 1]
    : [4000, 8000, 12000, 20000][(config - 16) >> 2];
  return { config, mode, ms, top, stereo: !!(byte & 4), frames: byte & 3 };
}
