// Section 15: stereo. What the left and right share, what differs, and how much
// of the difference Opus sends.

import { BANDS, sliceAt, toPitches } from "./codec.js";
import { bandAxis, bandX, decibels, FOOT, heightOf, loudnessAxis, prepare, text } from "./charts.js";
import { bandLengths, bandSize } from "./model.js";
import { bitsASecond } from "./sections.js";
import { opus, piece, SoundDemo } from "./sound-demo.js";
import { sidesNow, soundKey } from "./sounds.js";

/** What two sides share, and what differs. Left is the sum of the two, right is one less the other. */
const split = ([left, right]) => [left.map((v, i) => (v + right[i]) / 2), left.map((v, i) => (v - right[i]) / 2)];

export class StereoSection extends SoundDemo {
  compute({ sound, bitrate }) {
    const key = soundKey(sound), original = sidesNow(sound);
    const made = opus(sound, { bitrate: bitrate * 1000, stereo: true, trace: true });
    const parts = (name, sides) => piece(`split ${name}`, () => split(sides).map(samples => ({ samples, pitches: toPitches(samples) })));
    const before = parts(key, original), after = parts(`${key} ${bitrate}`, made.samples);
    return { versions: { original, opus: made.samples, shared: after[0].samples, difference: after[1].samples }, made, before, after };
  }

  show({ made, before, after }, c) {
    const { method } = this.state, at = this.moment(before[0].samples.length);
    const [ctx, w, h] = prepare(this.chart("stereo")), t = made.traces[sliceAt(at, made)];
    const alone = method === "original" ? BANDS : t.channels === 2 ? t.sharedFrom : 0;  // the first band with no difference sent
    ctx.fillStyle = c.faint;
    ctx.fillRect(bandX(alone, w), 0, w - bandX(alone, w), h - FOOT);
    loudnessAxis(ctx, c, w, h);
    bandAxis(ctx, c, w, h);
    const half = bandX(1, w) / 2, k = Math.min(before[0].pitches.length - 1, Math.floor((at + 60) / 960));
    (method === "original" ? before : after).forEach(({ pitches }, side) => {
      ctx.fillStyle = side ? c.second : c.accent;
      ctx.globalAlpha = (method === "shared" && side) || (method === "difference" && !side) ? 0.35 : 1;  // what isn't being heard
      bandLengths(pitches[k]).forEach((v, b) => {
        const high = heightOf(decibels(v / Math.sqrt(bandSize(b))), h);
        const x = bandX(b, w) + side * half + 1 - side * 0.5;
        if (!side || b < alone) ctx.fillRect(x, h - FOOT - high, half - 1.5, high);
        else if (high > 1) {  // not sent: it comes from the loudness of each side
          ctx.strokeStyle = c.second;
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, h - FOOT - high + 0.5, half - 2.5, high - 1);
        }
      });
    });
    ctx.globalAlpha = 1;
    if (alone < BANDS && w - bandX(alone, w) > 110) text(ctx, c, "No difference sent", (bandX(alone, w) + w) / 2, 16);
    this.out("sent", t.channels === 1 ? "one channel" : t.separate ? "left + right" : "shared + diff.");
    this.out("alone", `${t.channels === 2 ? BANDS - t.sharedFrom : BANDS} of ${BANDS}`);
    this.out("rate", `${(bitsASecond(made.packets)(made.size) / 1000).toFixed(1)} kb/s`);
  }
}
