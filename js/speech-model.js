// Sound work for the speech sections: changing sample rates, and a small copy of
// Opus's first guess (linear prediction), so that readers can change it.
// No DOM in here.

const LOW = 16000;       // the speech path's top rate, samples a second
const FRAME = 320;       // 20 ms of that

/** A smooth low-pass filter: `half` taps each side, cutting at `cut` (a share of the rate). */
function lowPass(half, cut) {
  return Float64Array.from({ length: 2 * half + 1 }, (_, i) => {
    const t = i - half, window = 0.5 + 0.5 * Math.cos((Math.PI * t) / (half + 1));
    return window * (t ? Math.sin(2 * Math.PI * cut * t) / (Math.PI * t) : 2 * cut);
  });
}

/** The sound with silence at each end, so that filters can run off it. */
function padded(input, by) {
  const out = new Float32Array(input.length + 2 * by);
  out.set(input, by);
  return out;
}

/** From 48,000 samples a second down to 16,000. */
export function toLow(input) {
  const half = 48, taps = lowPass(half, 7600 / 48000), out = new Float32Array(Math.ceil(input.length / 3)), x = padded(input, half + 3);
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let j = 0, at = i * 3 + 3; j <= 2 * half; j++) sum += x[at + j] * taps[j];
    out[i] = sum;
  }
  return out;
}

/** Back up to 48,000 a second, from a rate `times` lower. */
export function toFull(input, times) {
  const reach = 12, half = reach * times, taps = lowPass(half, 0.47 / times).map(v => v * times);
  const out = new Float32Array(input.length * times), x = padded(input, reach + 1);
  for (let i = 0; i < out.length; i++) {
    const last = Math.floor(i / times) + reach;
    let sum = 0;
    for (let k = last, t = last * times - i + half; t >= 0; k--, t -= times) sum += x[k + reach + 1] * taps[t];
    out[i] = sum;
  }
  return out;
}

/**
 * The weights that best guess each sample of a stretch from the `order` samples
 * before it (the Levinson-Durbin recursion on its autocorrelation).
 */
export function bestWeights(stretch, order) {
  const n = stretch.length, r = new Float64Array(order + 1);
  const x = Float64Array.from(stretch, (v, i) => v * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n)));
  for (let lag = 0; lag <= order; lag++) for (let i = lag; i < n; i++) r[lag] += x[i] * x[i - lag];
  const a = new Float64Array(order);
  let error = r[0] * 1.00001 + 1e-9;
  for (let i = 0; i < order; i++) {
    let k = r[i + 1];
    for (let j = 0; j < i; j++) k -= a[j] * r[i - j];
    k /= error;
    const old = a.slice(0, i);
    a[i] = k;
    for (let j = 0; j < i; j++) a[j] = old[j] - k * old[i - 1 - j];
    error *= 1 - k * k;
  }
  return a;
}

/** What's wrong with each guess, for a whole sound at 16,000 samples a second. */
export function guessWith(sound, order) {
  const wrong = new Float32Array(sound.length);
  for (let start = 0; start < sound.length; start += FRAME) {
    const weights = order ? bestWeights(sound.slice(Math.max(0, start - 80), start + FRAME + 80), order) : [];
    for (let i = start; i < Math.min(sound.length, start + FRAME); i++) {
      let guess = 0;
      for (let j = 0; j < order; j++) guess += weights[j] * (sound[i - 1 - j] ?? 0);
      wrong[i] = sound[i] - guess;
    }
  }
  return wrong;
}

const LATE = 38;  // samples: the decoder's own rate change makes its output this much later

/** One of the speech decoder's signals for a whole sound, at 48,000 a second and lined up with it. */
export function joined(made, field, length) {
  const rate = made.traces.find(Boolean)?.rate ?? LOW, n = rate / 50;
  const all = new Float32Array(made.traces.length * n);
  made.traces.forEach((t, k) => { if (t && t.rate === rate) all.set(t[field], k * n); });
  const start = made.delay - LATE;
  return toFull(all, 48000 / rate).slice(start, start + length);
}

export function power(samples, from = 0, to = samples.length) {
  let sum = 0;
  for (let i = Math.max(0, from); i < Math.min(samples.length, to); i++) sum += samples[i] ** 2;
  return sum;
}

/** How much to turn `quiet` up to match `loud`, without going over the top. */
export function matching(quiet, loud) {
  let peak = 1e-9;
  for (const v of quiet) peak = Math.max(peak, Math.abs(v));
  return Math.min(Math.sqrt(power(loud) / (power(quiet) + 1e-12)), 0.9 / peak);
}

export const turnedUp = (samples, by) => samples.map(v => v * by);
