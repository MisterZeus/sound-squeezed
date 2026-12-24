// The sections built on SoundDemo, in the order they appear on the page.

import { BANDS, RATE, SHARED, SLICE, sliceAt, toPitches, toSound } from "./codec.js";
import { bandAxis, bandX, BOTTOM, decibels, eachPitch, FOOT, heightOf, loudnessAxis, prepare, roundBelow, sideAxis, text,
  TOP, wave, waveAxis } from "./charts.js";
import { number } from "./demo.js";
import { bandFrom, bandLengths, bandSize, inOrder, keepBiggest, loudnessOnly, match, pulsesFor, pulsesOnly, roundLoudness,
  scaled, waysToPlace } from "./model.js";
import { opus, piece, remember, SoundDemo } from "./sound-demo.js";
import { soundKey, soundNow } from "./sounds.js";

const RAW = RATE * 16;  // bits a second for one channel at 16 bits a sample

export const bitsASecond = packets => {
  const bytes = packets.reduce((sum, p) => sum + p.length, 0);
  return size => (bytes * 8 * RATE) / (packets.length * size);
};
const rateOf = r => bitsASecond(r.packets)(r.size);
const near = v => number(Math.round(v / 100) * 100);  // no false precision

/** The sound's own pitches, and the sound made back from changed ones. */
const pitchesOf = sound => remember(`pitches ${soundKey(sound)}`, () => toPitches(soundNow(sound)));
const slotAt = (sample, slices) => Math.min(slices.length - 1, Math.floor((sample + SHARED / 2) / SLICE));

/** Bars for one slice's pitches, in decibels, laid out by band. */
function bars(ctx, w, h, values, dB, colourOf) {
  eachPitch(values.length, w, (x, step, i, b) => {
    const tall = heightOf(dB(values[i], i, b), h);
    if (!tall) return;
    ctx.fillStyle = colourOf(i, b);
    ctx.fillRect(x, h - FOOT - tall, Math.max(0.75, step - (step > 4 ? 1.5 : 0)), tall);
  });
}

// --- 1. A lot of numbers ----------------------------------------------------------

export class RawSection extends SoundDemo {
  compute({ sound, bitrate }) {
    const made = opus(sound, { bitrate: bitrate * 1000 });
    return { versions: { original: soundNow(sound), opus: made.samples }, made };
  }

  show({ versions, made }, c) {
    const rate = rateOf(made), seconds = versions.original.length / RATE;
    const [ctx, w, h] = prepare(this.chart("wave"));
    const n = Math.round(RATE * 0.008), centre = this.moment(versions.original.length);
    // Start where the wave crosses upwards, so the picture holds still as it plays.
    let from = Math.max(0, centre - n / 2);
    for (let i = 0; i < RATE * 0.01; i++) {
      if (versions.original[from + i] <= 0 && versions.original[from + i + 1] > 0) { from += i; break; }
    }
    let peak = 0.02;
    const shown = versions[this.state.method];  // it can be taller than the original at low bitrates
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(versions.original[from + i] ?? 0), Math.abs(shown[from + i] ?? 0));
    const scale = (h / 2 - 6) / (peak * 1.15);
    waveAxis(ctx, c, w, h / 2, scale, peak);
    const line = (s, colour, thick) => wave(ctx, i => s[i] ?? 0, from, n, [0, w], h / 2, scale, colour, thick);
    line(versions.original, c.muted, this.state.method === "original" ? 3 : 1.5);
    if (this.state.method === "opus") line(versions.opus, c.accent, 2.5);
    const share = Math.min(1, rate / RAW);
    this.$(".size-opus").style.width = `${share * 100}%`;
    this.out("raw", `${number(RAW)} bits`);
    this.out("opus", `${near(rate)} bits`);
    this.out("times", `${(RAW / rate).toFixed(RAW / rate < 10 ? 1 : 0)} times smaller`);
    this.out("file", `${number((RAW * seconds) / 8000)} kB, now ${number((rate * seconds) / 8000)} kB`);
  }
}

// --- 2. Slices --------------------------------------------------------------------

export class SliceSection extends SoundDemo {
  compute({ sound, bitrate, slice }) {
    const made = opus(sound, { bitrate: bitrate * 1000, size: +slice });
    return { versions: { original: soundNow(sound), opus: made.samples }, made };
  }

  show({ versions, made }, c) {
    const { size, packets } = made, s = this.samples();
    const [ctx, w, h] = prepare(this.chart("slices"));
    const span = RATE * 0.1, at = this.moment(s.length);
    const from = Math.max(0, Math.min(s.length - span, Math.round(at - span / 2)));
    const foot = 22, k = Math.floor(at / size), x = i => ((i - from) / span) * w;
    ctx.fillStyle = c.faint;
    ctx.fillRect(x(k * size), 0, (size / span) * w, h - foot);
    let peak = 0.05;
    for (let i = 0; i < span; i++) peak = Math.max(peak, Math.abs(s[from + i] ?? 0));
    const scale = ((h - foot) / 2 - 8) / peak;
    waveAxis(ctx, c, w, (h - foot) / 2, scale, peak);
    wave(ctx, i => s[i] ?? 0, from, span, [0, w], (h - foot) / 2, scale, c.accent, 1.5);
    ctx.strokeStyle = c.muted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = Math.ceil(from / size); i * size < from + span; i++) {
      const at = Math.round(x(i * size)) + 0.5;
      ctx.moveTo(at, 0);
      ctx.lineTo(at, h - foot);
    }
    ctx.stroke();
    text(ctx, c, "A tenth of a second", w / 2, h - 6);
    this.out("count", number(RATE / size));
    this.out("samples", number(size));
    this.out("bits", `${number((packets.reduce((a, p) => a + p.length, 0) * 8) / packets.length)} on average`);
    this.out("delay", `${((size + made.delay) / 48).toFixed(1)} ms`);
  }
}

// --- 3. Sound into pitches ----------------------------------------------------------

export class PitchSection extends SoundDemo {
  compute({ sound, kept }) {
    const original = soundNow(sound), slices = pitchesOf(sound);
    const keep = Math.max(1, Math.round(kept * SLICE));
    const pitchOrder = piece(`pitch order ${soundKey(sound)}`, () => slices.map(inOrder));
    const cuts = Array.from({ length: Math.ceil(original.length / SLICE) }, (_, i) => original.subarray(i * SLICE, (i + 1) * SLICE));
    const sampleOrder = piece(`sample order ${soundKey(sound)}`, () => cuts.map(inOrder));
    const pitches = slices.map((s, i) => keepBiggest(s, keep, pitchOrder[i]));
    const samples = new Float32Array(original.length);
    cuts.forEach((s, i) => samples.set(keepBiggest(s, keep, sampleOrder[i]), i * SLICE));
    return { versions: { original, pitches: toSound(pitches, original.length), samples }, slices, pitches, keep };
  }

  show({ versions, slices, pitches, keep }, c) {
    const { method } = this.state, original = versions.original;
    const k = slotAt(this.moment(original.length), slices), from = k * SLICE - SHARED;
    const energy = (all, at, n) => { let e = 0; for (let i = at; i < at + n; i++) e += (all[i] ?? 0) ** 2; return e; };

    const [a, w, h] = prepare(this.chart("wave"));
    const shown = method === "samples" ? versions.samples : original;
    let peak = 0.02;
    for (let i = 0; i < SLICE + SHARED; i++) peak = Math.max(peak, Math.abs(original[from + i] ?? 0));
    const scale = (h / 2 - 8) / peak, x = i => ((i + SHARED) / (SLICE + 3 * SHARED)) * w;
    a.fillStyle = c.faint;  // where this slice fades in and out over its neighbours
    a.beginPath();
    a.moveTo(x(0), h);
    a.lineTo(x(SHARED), 0);
    a.lineTo(x(SLICE), 0);
    a.lineTo(x(SLICE + SHARED), h);
    a.fill();
    waveAxis(a, c, w, h / 2, scale, peak);
    const line = (s, colour, thick) => wave(a, i => s[i] ?? 0, from - SHARED, SLICE + 3 * SHARED, [0, w], h / 2, scale, colour, thick);
    if (method === "samples") line(original, c.muted, 1);
    line(shown, method === "samples" ? c.second : c.accent, 1.5);

    const [ctx, pw, ph] = prepare(this.chart("pitch"));
    loudnessAxis(ctx, c, pw, ph);
    bandAxis(ctx, c, pw, ph);
    const kept = method === "pitches" ? pitches[k] : null;
    bars(ctx, pw, ph, slices[k], decibels, i => (kept && !kept[i] ? c.muted : c.accent));

    const all = energy(slices[k], 0, SLICE), start = Math.max(0, k * SLICE), whole = energy(original, start, SLICE);
    const share = (part, of) => (of > 1e-9 ? `${part / of > 0.99 ? Math.min(100, Math.floor((1000 * part) / of) / 10) : Math.round((100 * part) / of)}%` : "silent");
    this.out("kept", `${number(keep)} of ${SLICE}`);
    this.out("pitches", share(energy(pitches[k], 0, SLICE), all));
    this.out("samples", share(energy(versions.samples, start, SLICE), whole));
  }
}

// --- 4. Loudness of each band ---------------------------------------------------------

export class BandSection extends SoundDemo {
  compute({ sound, step }) {
    const original = soundNow(sound), slices = pitchesOf(sound);
    const made = loudnessOnly(slices, +step);
    return { versions: { original, bands: toSound(made, original.length) }, slices, made };
  }

  show({ versions, slices, made }, c) {
    const k = slotAt(this.moment(versions.original.length), slices);
    const [ctx, w, h] = prepare(this.chart("bands"));
    loudnessAxis(ctx, c, w, h, false);
    bandAxis(ctx, c, w, h);
    const only = this.state.method === "bands";
    bars(ctx, w, h, only ? made[k] : slices[k], decibels, () => (only ? c.second : c.muted));
    const step = +this.settled.step, loud = roundLoudness(bandLengths(slices[k]), step);
    // Every level the loudness could be rounded to. Over the bars, but faint.
    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let dB = TOP; dB > BOTTOM; dB -= step) {
      const y = h - FOOT - heightOf(dB, h);
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
    ctx.strokeStyle = c.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let b = 0; b < BANDS; b++) {
      const y = h - FOOT - heightOf(decibels(loud[b] / Math.sqrt(bandSize(b))), h);
      ctx.moveTo(bandX(b, w) + 1, y);
      ctx.lineTo(bandX(b + 1, w) - 1, y);
    }
    ctx.stroke();
    this.out("numbers", `${BANDS}, down from ${SLICE}`);
    this.out("second", `${number(BANDS * 50)}, down from ${number(RATE)}`);
  }
}

// --- 5. Sharing out the bits ----------------------------------------------------------

export class ShareSection extends SoundDemo {
  compute({ sound, bitrate }) {
    const made = opus(sound, { bitrate: bitrate * 1000, trace: true });
    return { versions: { original: soundNow(sound), opus: made.samples }, made };
  }

  show({ versions, made }, c) {
    const k = sliceAt(this.moment(versions.original.length), made), t = made.traces[k];
    const [ctx, w, h] = prepare(this.chart("share"));
    bandAxis(ctx, c, w, h);
    const shape = [...t.bits].map(v => v / 8), fine = [...t.fine];
    const most = Math.max(16, ...shape.map((v, b) => v + fine[b]));
    const tall = v => (v / most) * (h - FOOT - 22), mark = roundBelow(most / 2);
    sideAxis(ctx, c, w, [0, 1, 2, 3, 4].map(i => i * mark).filter(v => v <= most).map(v => [h - FOOT - tall(v), v]));
    for (let b = 0; b < BANDS; b++) {
      const x = bandX(b, w) + 1.5, wide = bandX(1, w) - 3, floor = h - FOOT;
      const a = tall(shape[b]), f = tall(fine[b]);
      ctx.fillStyle = c.accent;
      ctx.fillRect(x, floor - a, wide, a);
      if (f) {
        ctx.fillStyle = c.second;
        ctx.fillRect(x, floor - a - (a ? 2 : 0) - f, wide, f);
      }
      const total = Math.round(shape[b] + fine[b]);
      if (wide > 11) text(ctx, c, total, x + wide / 2, floor - a - f - 7);
    }
    const sum = a => a.reduce((x, y) => x + y, 0), coarse = (t.total[4] - t.total[3] + t.total[11] - t.total[10]) / 8;
    const plan = (t.total[7] - t.total[4]) / 8;
    this.out("bits", number(made.packets[k].length * 8));
    this.out("loud", number(coarse + sum(fine)));
    this.out("plan", number(plan));
    this.out("shape", number(sum(shape)));
    this.out("empty", `${[...t.pulses].filter(v => !v).length} of ${BANDS}`);
  }
}

// --- 6. Pulses --------------------------------------------------------------------------

// A band weaker than this holds nothing but rounding errors. Quieter than anyone
// could hear is still fine: the chart shows shares of the band's own strength.
const SILENT = 1e-7;
const ROOM = 1.5;  // how far above the real shape its chart goes, for the pulses

export class PulseSection extends SoundDemo {
  compute({ sound, pulses }) {
    const original = soundNow(sound), slices = pitchesOf(sound);
    return { versions: { original, pulses: toSound(pulsesOnly(slices, pulses), original.length) }, slices };
  }

  show({ versions, slices }, c) {
    const { band: b, pulses: k } = this.state;
    const slice = slices[slotAt(this.moment(versions.original.length), slices)];
    const from = bandFrom(b), n = bandSize(b), wanted = slice.subarray(from, from + n);
    const length = Math.hypot(...wanted), whole = pulsesFor(wanted, k), got = scaled(whole, length);
    const [ctx, w, h] = prepare(this.chart("pulses"));
    const middle = h / 2, step = w / n;
    const drawn = this.state.method !== "original";
    // Heights are shares of the band's whole strength, as Opus sees them. Zoom to
    // the real shape: a few pulses in a wide band would tower over it, so the
    // tallest are cut short and given an arrow.
    const silent = length < SILENT, unit = silent ? 1 : length, highest = a => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    const real = silent ? 1 : highest(wanted), top = drawn ? Math.min(ROOM * real, Math.max(real, highest(got))) : real;
    const room = h / 2 - 18, y = v => (v / top) * room;
    const gap = Math.min(6, step * 0.15), mark = roundBelow(top / unit);
    const marks = [-2, -1, 0, 1, 2].map(i => +(i * mark).toPrecision(1)).filter(v => Math.abs(v) * unit <= top * 1.001);
    if (!silent) sideAxis(ctx, c, w, marks.map(v => [middle - y(v * unit), v]));
    if (silent) text(ctx, c, "Silent just here", w / 2, middle - 12);
    for (let i = 0; i < n && !silent; i++) {
      ctx.fillStyle = c.muted;
      ctx.globalAlpha = 0.45;
      ctx.fillRect(i * step + gap / 2, middle, Math.max(0.75, step - gap), -y(wanted[i]));
      ctx.globalAlpha = 1;
      if (!whole[i] || !drawn) continue;
      ctx.fillStyle = c.accent;
      const up = Math.sign(got[i]), cut = Math.abs(got[i]) > top * 1.001, tall = up * Math.min(room, Math.abs(y(got[i])));
      const thin = Math.max(1.5, (step - gap) * 0.45), x = (i + 0.5) * step;
      ctx.fillRect(x - thin / 2, middle, thin, -tall);
      if (cut) {
        const half = Math.max(4, thin * 0.8), tip = middle - tall;
        ctx.beginPath();
        ctx.moveTo(x - half, tip);
        ctx.lineTo(x + half, tip);
        ctx.lineTo(x, tip - up * 9);
        ctx.fill();
      }
      if (step > 22) text(ctx, c, `${whole[i] > 0 ? "+" : "−"}${Math.abs(whole[i])}`, (i + 0.5) * step, middle - tall + (tall > 0 ? -5 : 14) - (cut ? up * 9 : 0), "center", c.fg);
    }
    ctx.strokeStyle = c.muted;
    ctx.beginPath(); ctx.moveTo(0, middle + 0.5); ctx.lineTo(w, middle + 0.5); ctx.stroke();
    const ways = waysToPlace(n, k);
    let all = 0;
    for (let i = 0; i < BANDS; i++) all += Math.log2(waysToPlace(bandSize(i), k));
    const quiet = !silent && decibels(length / Math.sqrt(n)) < BOTTOM;
    this.out("size", `${n} pitches${quiet ? ", too quiet to hear" : ""}`);
    const one = Math.abs(got.find((_, i) => whole[i]) / whole.find(v => v)) / unit;
    this.out("one", silent ? "silent" : one.toFixed(2));
    this.out("match", silent ? "silent" : `${Math.round(match(wanted, got) * 100)}%`);
    this.out("ways", ways < 1e6 ? number(ways) : `about ${big(ways)}`);
    this.out("bits", `${Math.log2(ways).toFixed(1)}`);
    this.out("rate", `${number(Math.round((all * 50) / 1000))},000 bits a second`);
  }
}

function big(v) {
  for (const [size, word] of [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"]]) {
    if (v >= 1e15) break;
    if (v >= size) return `${(v / size).toPrecision(2) * 1} ${word}`;
  }
  return `1 followed by ${Math.round(Math.log10(v))} zeros`;
}

// --- 7. Filling the holes -----------------------------------------------------------------

/**
 * How many decibels louder pitch i of n is inside the codec than in the sound.
 * Opus counts samples up to 32,768, and first turns low pitches down and high
 * ones up a little (y = x - 0.85 times the sample before). Undone here so that
 * this chart can be compared with the others.
 */
export const codecExtra = (i, n) => 90.31 + 10 * Math.log10(1.7225 - 1.7 * Math.cos((Math.PI * (i + 0.5)) / n));

export class HoleSection extends SoundDemo {
  compute({ sound, bitrate }) {
    const options = { bitrate: bitrate * 1000, trace: true };
    const filled = opus(sound, options), empty = opus(sound, { ...options, empty: true });
    return { versions: { original: soundNow(sound), empty: empty.samples, filled: filled.samples }, filled, empty };
  }

  show({ versions, filled, empty }, c) {
    const k = sliceAt(this.moment(versions.original.length), filled), t = filled.traces[k], e = empty.traces[k];
    const { method } = this.state, [ctx, w, h] = prepare(this.chart("holes"));
    loudnessAxis(ctx, c, w, h);
    bandAxis(ctx, c, w, h);
    const shown = method === "empty" ? e.made : t.made;
    if (method === "original") {
      const slices = pitchesOf(this.settled.sound);
      bars(ctx, w, h, slices[slotAt(this.moment(versions.original.length), slices)], decibels, () => c.muted);
    } else {
      bars(ctx, w, h, shown, (v, i, b) => decibels(v) + 6.02 * t.final[b] - codecExtra(i, t.n),
        (i, b) => (e.made[i] ? c.accent : t.filled[b] ? c.second : c.third));
    }
    // Holes are what the emptied decoder left at zero. In a band with pulses, that
    // only happens when a hit has cut the slice into short pieces.
    let borrowed = 0, gaps = 0;
    eachPitch(t.n, w, (x, step, i, b) => {
      if (e.made[i] || !t.made[i]) return;
      if (t.filled[b]) borrowed++; else gaps++;
    });
    this.out("pieces", t.short ? `${t.short} pieces` : "1 piece");
    this.out("bits", number(filled.packets[k].length * 8));
    this.out("empty", `${[...t.pulses].filter(v => !v).length} of ${BANDS}`);
    this.out("holes", `${number(borrowed)} of ${t.n}`);
    this.out("gaps", `${number(gaps)} of ${t.n}`);
    this.out("cost", t.total[10] > t.total[9] ? "1" : "none");
  }
}
