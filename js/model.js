// Small copies of single stages of Opus, for the sections that change one thing
// at a time. They work on Opus's own pitches (toPitches in codec.js).

import { BANDS, EDGES, SLICE } from "./codec.js";
import { random } from "./sounds.js";

const M = SLICE / 120;
export const bandFrom = b => EDGES[b] * M;
export const bandSize = b => (EDGES[b + 1] - EDGES[b]) * M;

/** The sizes of a slice's numbers, smallest first. Slow, so work it out once. */
export const inOrder = slice => Float32Array.from(slice, Math.abs).sort();

/** Keep only the `keep` biggest numbers of a slice, and zero the rest. `order` comes from inOrder. */
export function keepBiggest(slice, keep, order) {
  const out = new Float32Array(slice.length);
  if (keep >= slice.length) { out.set(slice); return out; }
  const least = order[slice.length - keep];
  let left = keep;
  for (let i = 0; i < slice.length && left > 0; i++) {
    if (Math.abs(slice[i]) >= least && slice[i]) { out[i] = slice[i]; left--; }
  }
  return out;
}

/** The length (root of the summed squares) of each of a slice's 21 bands. */
export function bandLengths(slice) {
  return Float32Array.from({ length: BANDS }, (_, b) => {
    let sum = 1e-20;
    for (let i = bandFrom(b); i < bandFrom(b) + bandSize(b); i++) sum += slice[i] ** 2;
    return Math.sqrt(sum);
  });
}

/**
 * Round loudnesses to steps of so many decibels. It's the average level of a
 * band's pitches that lands on a step, so that all bands share one set of steps.
 */
export const roundLoudness = (lengths, step) => lengths.map((v, b) => {
  const average = v / Math.sqrt(bandSize(b));
  return v < 1e-5 ? 0 : (v / average) * 10 ** ((Math.round((20 * Math.log10(average)) / step) * step) / 20);
});

/** Noise with each band at the given loudness, and nothing else of the sound. */
export function loudnessOnly(slices, step) {
  const next = random(11);
  return slices.map(s => {
    const loud = roundLoudness(bandLengths(s), step);
    const out = new Float32Array(SLICE);
    for (let b = 0; b < BANDS; b++) {
      let sum = 0;
      const from = bandFrom(b), n = bandSize(b);
      for (let i = from; i < from + n; i++) { out[i] = next() * 2 - 1; sum += out[i] ** 2; }
      const scale = loud[b] / Math.sqrt(sum);
      for (let i = from; i < from + n; i++) out[i] *= scale;
    }
    return out;
  });
}

/**
 * Pyramid vector quantisation: spend k whole pulses on the pitches so that they
 * point the same way as the band does. Returns whole numbers whose sizes add
 * up to k. Greedy, like Opus's own search (RFC 6716, section 5.3.8.1).
 */
export function pulsesFor(band, k) {
  const n = band.length, out = new Int32Array(n);
  let total = 0;
  for (const v of band) total += Math.abs(v);
  if (!(total > 1e-12)) { out[0] = k; return out; }
  let left = k, dot = 0, square = 0;
  if (k > 4) {  // a head start: round everything down
    for (let i = 0; i < n; i++) {
      const p = Math.floor(((k - 1) * Math.abs(band[i])) / total);
      out[i] = p;
      left -= p;
      dot += p * Math.abs(band[i]);
      square += p * p;
    }
  }
  for (; left > 0; left--) {
    let best = -1, at = 0;
    for (let i = 0; i < n; i++) {
      const d = dot + Math.abs(band[i]), s = square + 2 * out[i] + 1;
      const score = (d * d) / s;
      if (score > best) { best = score; at = i; }
    }
    dot += Math.abs(band[at]);
    square += 2 * out[at] + 1;
    out[at]++;
  }
  for (let i = 0; i < n; i++) if (band[i] < 0) out[i] = -out[i];
  return out;
}

/** Pulses scaled so that the band is as loud as it should be. */
export function scaled(pulses, length) {
  let square = 0;
  for (const p of pulses) square += p * p;
  const scale = square ? length / Math.sqrt(square) : 0;
  const out = new Float32Array(pulses.length);
  for (let i = 0; i < out.length; i++) out[i] = pulses[i] * scale;
  return out;
}

/** How well two shapes match: 1 is the same direction, 0 is unrelated. */
export function match(a, b) {
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; aa += a[i] ** 2; bb += b[i] ** 2; }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}

/** Every band of every slice drawn with the same number of pulses. */
export function pulsesOnly(slices, k) {
  return slices.map(s => {
    const out = new Float32Array(SLICE), loud = bandLengths(s);
    for (let b = 0; b < BANDS; b++) {
      if (loud[b] < 1e-6) continue;
      const from = bandFrom(b);
      out.set(scaled(pulsesFor(s.subarray(from, from + bandSize(b)), k), loud[b]), from);
    }
    return out;
  });
}

const counts = new Map();
/** How many ways there are to place k pulses, each up or down, on n pitches. */
export function waysToPlace(n, k) {
  const key = n * 1000 + k;
  if (counts.has(key)) return counts.get(key);
  let row = new Array(k + 1).fill(0);  // no pitches: one way to place nothing
  row[0] = 1;
  for (let i = 0; i < n; i++) {
    const now = [1];
    for (let j = 1; j <= k; j++) now[j] = row[j] + now[j - 1] + row[j - 1];
    row = now;
  }
  counts.set(key, row[k]);
  return row[k];
}
