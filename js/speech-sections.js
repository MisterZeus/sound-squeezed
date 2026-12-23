// Sections 12 to 14: the speech path, SILK.

import { BANDS, EDGES, RATE, readFirstByte, sliceAt, toPitches } from "./codec.js";
import { bandAxis, bandX, decibels, FOOT, heightOf, loudnessAxis, prepare, text, wave, waveAxis } from "./charts.js";
import { number } from "./demo.js";
import { bandLengths, bandSize } from "./model.js";
import { bitsASecond } from "./sections.js";
import { opus, remember, SoundDemo } from "./sound-demo.js";
import { soundKey, soundNow } from "./sounds.js";
import { guessWith, joined, matching, power, toFull, toLow, turnedUp } from "./speech-model.js";

// --- 12. Two codecs in one --------------------------------------------------------------

const SPLIT = EDGES.indexOf(40);  // the band starting at 8,000 Hz, where the speech path stops
const PATHS = { SILK: "speech", CELT: "music", Hybrid: "both" };

export class PathSection extends SoundDemo {
  compute({ sound, bitrate }) {
    const original = soundNow(sound), made = {}, versions = { original }, pitches = {};
    const base = `${soundKey(sound)} ${bitrate}`;
    pitches.original = remember(`pitches ${soundKey(sound)}`, () => toPitches(original));
    for (const mode of ["speech", "both", "music"]) {
      made[mode] = opus(sound, { bitrate: bitrate * 1000, mode });
      versions[mode] = made[mode].samples;
      pitches[mode] = remember(`path ${mode} ${base}`, () => toPitches(versions[mode]));
    }
    return { versions, made, pitches, auto: opus(sound, { bitrate: bitrate * 1000, mode: "auto" }) };
  }

  show({ versions, made, pitches, auto }, c) {
    const { method } = this.state, at = this.moment(versions.original.length);
    const [ctx, w, h] = prepare(this.chart("paths"));
    loudnessAxis(ctx, c, w, h);
    bandAxis(ctx, c, w, h);
    const k = Math.min(pitches.original.length - 1, Math.floor((at + 60) / 960));
    const level = which => bandLengths(pitches[which][k]).map((v, b) => heightOf(decibels(v / Math.sqrt(bandSize(b))), h));
    const shown = level(method), base = level("original");
    for (let b = 0; b < BANDS; b++) {
      const speech = method === "speech" || (method === "both" && b < SPLIT);
      ctx.fillStyle = method === "original" ? c.muted : speech ? c.accent : c.second;
      ctx.fillRect(bandX(b, w) + 1.5, h - FOOT - shown[b], bandX(1, w) - 3, shown[b]);
      if (method === "original") continue;
      ctx.fillStyle = c.fg;
      ctx.fillRect(bandX(b, w) + 1.5, h - FOOT - base[b] - 1, bandX(1, w) - 3, 2);
    }
    const choice = PATHS[readFirstByte(auto.packets[sliceAt(at, auto)][0]).mode];
    this.out("choice", { speech: "speech path", music: "music path", both: "both together" }[choice]);
    if (method === "original") {
      this.out("top", "–");
      this.out("rate", "–");
      return;
    }
    const m = made[method];
    this.out("top", `${number(readFirstByte(m.packets[sliceAt(at, m)][0]).top)} Hz`);
    this.out("rate", `${(bitsASecond(m.packets)(m.size) / 1000).toFixed(1)} kb/s`);
  }
}

/** A share of the sound's power, in words. */
function share(part, of) {
  if (of < 1e-9) return "silent";
  const v = (100 * part) / of;
  return v >= 10 ? `${Math.round(v)}%` : v >= 0.1 ? `${v.toFixed(1)}%` : v >= 0.01 ? `${v.toFixed(2)}%` : "<0.01%";
}

/** Shared by the two guessing sections: the leftovers are quiet, so they can be turned up. */
class GuessSection extends SoundDemo {
  samples() {
    const { versions, louder } = this.result, { method, loud } = this.state;
    return (loud && louder[method]) || versions[method];
  }
}

// --- 13. Guess the next sample -------------------------------------------------------------

export class GuessNextSection extends GuessSection {
  compute({ sound, look }) {
    const key = soundKey(sound), low = remember(`low ${key}`, () => toLow(soundNow(sound)));
    const voice = remember(`low full ${key}`, () => toFull(low, 3));
    const wrong = guessWith(low, look), mistakes = toFull(wrong, 3);
    const guesses = voice.map((v, i) => v - mistakes[i]);
    return { versions: { voice, guesses, mistakes }, louder: { mistakes: turnedUp(mistakes, matching(mistakes, voice)) }, low, wrong };
  }

  show({ low, wrong }, c) {
    const [ctx, w, h] = prepare(this.chart("guess"));
    const n = 80, at = this.moment(low.length), from = Math.max(0, Math.min(low.length - n, at - n / 2));
    const middle = h / 2, step = w / n;
    let peak = 0.01;
    for (let i = from; i < from + n; i++) peak = Math.max(peak, Math.abs(low[i]), Math.abs(low[i] - wrong[i]));
    const scale = (middle - 8) / peak;
    waveAxis(ctx, c, w, middle, scale, peak);
    const method = this.state.method, stress = name => { ctx.globalAlpha = name === method ? 1 : 0.5; };  // the one being heard
    stress("mistakes");
    ctx.fillStyle = c.second;
    for (let i = 0; i < n; i++) ctx.fillRect(i * step + step * 0.15, middle, step * 0.7, -wrong[from + i] * scale);
    const line = (get, colour, thick) => {
      ctx.strokeStyle = colour;
      ctx.lineWidth = thick;
      ctx.beginPath();
      for (let i = 0; i < n; i++) ctx.lineTo((i + 0.5) * step, middle - get(from + i) * scale);
      ctx.stroke();
    };
    stress("voice");
    line(i => low[i], c.accent, 3);
    stress("guesses");
    line(i => low[i] - wrong[i], c.fg, 1.25);
    ctx.globalAlpha = 1;
    const start = at - (at % 320), look = this.settled.look;
    const all = power(low, start, start + 320), left = power(wrong, start, start + 320);
    this.out("look", look ? `the last ${look}` : "nothing");
    this.out("left", share(left, all));
    this.out("saved", all < 1e-9 ? "silent" : Math.max(0, 0.5 * Math.log2(all / (left + 1e-15))).toFixed(1));
  }
}

// --- 14. Voices repeat ------------------------------------------------------------------------

export class RepeatSection extends GuessSection {
  compute({ sound, bitrate }) {
    const made = opus(sound, { bitrate: bitrate * 1000, mode: "speech", trace: "speech" }), n = soundNow(sound).length;
    const [voice, first, second] = ["said", "first", "second"].map(f => joined(made, f, n));
    const by = matching(first, voice);  // the same for both, so that they can be compared
    return { versions: { voice, first, second }, louder: { first: turnedUp(first, by), second: turnedUp(second, by) }, made };
  }

  show({ versions: { voice, first, second }, made }, c) {
    const at = this.moment(voice.length), k = sliceAt(at, made), t = made.traces[k];
    const span = Math.round(RATE * 0.04), from = Math.max(0, Math.min(voice.length - span, Math.round(at - span / 2)));
    const x = (i, w) => ((i - from) / span) * w;
    const quarter = t && Math.min(t.lag.length - 1, Math.floor((((at + made.delay) % made.size) / made.size) * t.lag.length));
    const cycle = t?.kind === 2 ? (t.lag[quarter] * RATE) / t.rate : 0;
    const top = samples => {
      let peak = 0.002;
      for (let i = from; i < from + span; i++) peak = Math.max(peak, Math.abs(samples[i]));
      return peak;
    };
    const draw = (name, lines, peak) => {
      const [ctx, w, h] = prepare(this.chart(name)), foot = 22, middle = (h - foot) / 2, scale = (middle - 8) / peak;
      if (cycle) {  // every other cycle shaded, counting from the moment shown
        ctx.fillStyle = c.faint;
        for (let i = at - Math.ceil((at - from) / cycle / 2) * 2 * cycle; i < from + span; i += 2 * cycle) {
          const a = Math.max(0, x(i, w)), b = Math.min(w, x(i + cycle, w));
          if (b > a) ctx.fillRect(a, 0, b - a, h - foot);
        }
      }
      waveAxis(ctx, c, w, middle, scale, peak);
      for (const [samples, colour, thick] of lines) {
        ctx.globalAlpha = samples === this.result.versions[this.state.method] ? 1 : 0.5;  // the one being heard
        wave(ctx, i => samples[i], from, span, [0, w], middle, scale, colour, thick);
      }
      ctx.globalAlpha = 1;
      text(ctx, c, cycle ? "Each stripe is one cycle" : "No steady pitch here", w / 2, h - 6);
    };
    draw("voice", [[voice, c.accent, 1.75]], top(voice));
    draw("left", [[first, c.muted, 2.25], [second, c.second, 1.5]], top(first));
    this.out("kind", ["quiet", "hissy", "steady"][t?.kind ?? 0]);
    this.out("pitch", cycle ? number(RATE / cycle) : "–");
    const start = k * made.size - made.delay, end = start + made.size, all = power(voice, start, end);
    this.out("one", share(power(first, start, end), all));
    this.out("two", share(power(second, start, end), all));
    this.out("settings", t ? number(t.settings) : "–");
    this.out("mistakes", t ? number(t.mistakes) : "–");
  }
}
