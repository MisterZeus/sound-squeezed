// Sections 10 and 11: what can go wrong, and what Opus does about it.

import { RATE, sliceAt } from "./codec.js";
import { decibels, FOOT, prepare, sideAxis, text, wave, waveAxis } from "./charts.js";
import { number } from "./demo.js";
import { opus, SoundDemo } from "./sound-demo.js";
import { random, soundNow } from "./sounds.js";

const SIZE = 960;

/**
 * Which packets go missing: about `share` of them, in runs of `run`. The same
 * `turn` always gives the same ones. The first few always arrive.
 */
export function losses(count, share, run, turn) {
  const next = random(100 + turn), out = [];
  if (!share) return out;
  const start = share / (run * (1 - share));  // the chance that a run starts here
  for (let i = 5; i < count - run; i++) {
    if (next() >= start) continue;
    for (let j = 0; j < run; j++) out.push(i + j);
    i += run;  // at least one arrives in between
  }
  return out;
}

// --- 10. Lost packets ----------------------------------------------------------------

export class LostSection extends SoundDemo {
  build(stage) {
    super.build(stage);
    const row = this.$(".canvas-actions");
    this.button(row, "Next gap", () => this.nextGap());
    this.button(row, "Lose different ones", () => {
      this.state.turn++;
      this.changed("turn");
    });
  }

  compute({ sound, bitrate, share, run, turn }) {
    const original = soundNow(sound), options = { bitrate: bitrate * 1000 };
    const arrived = opus(sound, options), lost = losses(arrived.packets.length, share, run, turn);
    const covered = lost.length ? opus(sound, { ...options, lost }) : arrived;
    const silent = covered.samples.slice();
    for (const k of lost) silent.fill(0, Math.max(0, k * SIZE - covered.delay), (k + 1) * SIZE - covered.delay);
    return { versions: { arrived: arrived.samples, silent, covered: covered.samples }, made: covered, lost: new Set(lost),
      length: original.length };
  }

  /** Move to the next packet that went missing. */
  nextGap() {
    if (!this.result?.lost.size) return;
    const { lost, made, length } = this.result, now = sliceAt(this.moment(length), made);
    const starts = [...lost].filter(k => !lost.has(k - 1));
    const k = starts.find(s => s > now) ?? starts[0];
    this.state.at = Math.min(1, ((k + 0.5) * SIZE - made.delay) / length);
    this.sync();
    this.changed("at");
  }

  show({ versions, made, lost, length }, c) {
    const { method } = this.state, at = this.moment(length), k = sliceAt(at, made);
    const [ctx, w, h] = prepare(this.chart("gaps"));
    const span = RATE * 0.2, from = Math.max(0, Math.min(length - span, Math.round(at - span / 2)));
    const foot = 22, middle = (h - foot) / 2, x = i => ((i - from) / span) * w;
    const whole = versions.arrived, s = this.samples();
    let peak = 0.05;
    for (let i = 0; i < span; i++) peak = Math.max(peak, Math.abs(whole[from + i] ?? 0), Math.abs(s[from + i] ?? 0));
    const scale = (middle - 8) / peak;
    const gaps = [];
    for (let j = Math.floor((from + made.delay) / SIZE); j * SIZE - made.delay < from + span; j++) {
      if (lost.has(j)) gaps.push([Math.max(0, x(j * SIZE - made.delay)), Math.min(w, x((j + 1) * SIZE - made.delay))]);
    }
    ctx.fillStyle = c.faint;
    for (const [a, b] of gaps) ctx.fillRect(a, 0, b - a, h - foot);
    waveAxis(ctx, c, w, middle, scale, peak);
    const line = (samples, colour, thick) => wave(ctx, i => samples[i] ?? 0, from, span, [0, w], middle, scale, colour, thick);
    if (method !== "arrived") line(whole, c.muted, 1);
    line(s, c.accent, 1.5);
    if (method === "covered" && gaps.length) {  // the made-up parts, in their own colour
      ctx.save();
      ctx.beginPath();
      for (const [a, b] of gaps) ctx.rect(a, 0, b - a, h - foot);
      ctx.clip();
      ctx.fillStyle = c.faint;
      for (const [a, b] of gaps) ctx.fillRect(a, 0, b - a, h - foot);
      line(whole, c.muted, 1);
      line(s, c.second, 1.75);
      ctx.restore();
    }
    ctx.strokeStyle = c.accent;  // the moment itself
    ctx.beginPath();
    ctx.moveTo(x(at), h - foot);
    ctx.lineTo(x(at), h - foot + 6);
    ctx.stroke();
    text(ctx, c, "A fifth of a second", w / 2, h - 5);
    this.out("this", lost.has(k) ? "lost" : "arrived");
    this.out("lost", `${number(lost.size)} of ${number(made.packets.length)}`);
    this.out("gap", `${this.settled.run * 20} ms`);
  }
}

// --- 11. Smeared hits ----------------------------------------------------------------------

const WINDOW = RATE / 1000;  // loudness is measured over each thousandth of a second

export class SmearSection extends SoundDemo {
  compute({ sound, bitrate }) {
    const options = { bitrate: bitrate * 1000, trace: true };
    const cut = opus(sound, options), whole = opus(sound, { ...options, whole: true });
    return { versions: { original: soundNow(sound), whole: whole.samples, cut: cut.samples }, cut, whole };
  }

  show({ versions, cut, whole }, c) {
    const { method } = this.state, s = versions.original, at = this.moment(s.length), k = sliceAt(at, cut);
    const [ctx, w, h] = prepare(this.chart("smear"));
    const span = 60, middle = k * SIZE - cut.delay + SIZE / 2;  // whole slices stay put as the moment moves
    const from = Math.round(middle / WINDOW) - span / 2, floor = h - FOOT, x = ms => ((ms - from) / span) * w;
    const top = floor - 8, height = dB => Math.max(0, Math.min(1, (dB + 100) / 100)) * top;
    const start = (k * SIZE - cut.delay) / WINDOW;
    ctx.fillStyle = c.faint;
    ctx.fillRect(x(start), 0, x(start + 20) - x(start), floor);
    sideAxis(ctx, c, w, [0, -24, -48, -72, -96].map(dB => [floor - height(dB), dB]));
    const loud = (samples, ms) => {
      let sum = 0;
      for (let i = ms * WINDOW; i < (ms + 1) * WINDOW; i++) sum += (samples[i] ?? 0) ** 2;
      return decibels(Math.sqrt(sum / WINDOW));
    };
    const pieces = method !== "original" && (method === "whole" ? whole : cut);
    const shown = versions[method];
    for (let ms = from; ms < from + span; ms++) {
      const tall = height(loud(shown, ms));
      ctx.fillStyle = method === "original" ? c.muted : c.accent;
      ctx.fillRect(x(ms) + 0.5, floor - tall, w / span - 1, tall);
    }
    if (pieces) {  // the original's level, to compare with
      ctx.strokeStyle = c.fg;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let ms = from; ms < from + span; ms++) {
        const y = floor - height(loud(s, ms));
        ctx.lineTo(x(ms), y);
        ctx.lineTo(x(ms + 1), y);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = c.muted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = -1; i <= 2; i++) {
      const edge = Math.round(x(start + i * 20)) + 0.5;
      if (edge < 0 || edge > w) continue;
      ctx.moveTo(edge, 0);
      ctx.lineTo(edge, floor);
    }
    const short = pieces && pieces.traces[k].short;
    if (short) for (let i = 1; i < short; i++) {
      const edge = Math.round(x(start + (i * 20) / short)) + 0.5;
      ctx.moveTo(edge, floor - 10);
      ctx.lineTo(edge, floor);
    }
    ctx.stroke();
    text(ctx, c, "60 thousandths of a second", w / 2, h - 5);
    this.out("pieces", !pieces ? "not cut" : short ? `${short} pieces` : "1 piece");
    this.out("length", !pieces ? "–" : `${short ? 20 / short : 20} ms`);
    this.out("bits", !pieces ? "–" : number(pieces.packets[k].length * 8));
  }
}
