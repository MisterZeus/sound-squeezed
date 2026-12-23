// The playground: the whole codec, with every setting, links and downloads.

import { BANDS, EDGES, MODES, RATE, readFirstByte, sliceAt, toPitches } from "./codec.js";
import { bandAxis, bandX, FOOT, prepare } from "./charts.js";
import { number } from "./demo.js";
import { toOgg } from "./ogg.js";
import { bandLengths } from "./model.js";
import { bitsASecond } from "./sections.js";
import { opus, remember, SoundDemo } from "./sound-demo.js";
import { soundKey, soundNow, SOUNDS } from "./sounds.js";

export const SIZES = [["120", "2.5 ms"], ["240", "5 ms"], ["480", "10 ms"], ["960", "20 ms (usual)"], ["1920", "40 ms"], ["2880", "60 ms"]];
export const LEAST = 6, MOST = 256;

export class Playground extends SoundDemo {
  constructor(root, config) {
    super(root, config);
    const row = this.$(".canvas-actions");
    this.button(row, "Download .opus", () => this.download());
    this.button(row, "Copy link", () => this.copyLink());
  }

  options({ bitrate, slice, mode, constant }) {
    return { bitrate: bitrate * 1000, size: +slice, mode, constant };
  }

  compute(s) {
    const original = soundNow(s.sound), made = opus(s.sound, this.options(s));
    const key = `${soundKey(s.sound)} ${JSON.stringify(this.options(s))}`;
    const lost = remember(`lost ${key}`, () => original.map((v, i) => v - made.samples[i]));
    return { versions: { original, opus: made.samples, lost }, made, pitches: {
      original: remember(`pitches ${soundKey(s.sound)}`, () => toPitches(original)),
      opus: remember(`out ${key}`, () => toPitches(made.samples)),
      lost: remember(`lost pitches ${key}`, () => toPitches(lost)),
    } };
  }

  show({ versions, made, pitches }, c) {
    const { method } = this.state, at = this.moment(versions.original.length);
    const [ctx, w, h] = prepare(this.chart("spectrum"));
    bandAxis(ctx, c, w, h);
    const k = Math.min(pitches.original.length - 1, Math.floor((at + 60) / 960));
    const level = slice => bandLengths(slice).map((v, b) =>
      (Math.max(0, Math.min(1, (20 * Math.log10(v / Math.sqrt((EDGES[b + 1] - EDGES[b]) * 8)) + 100) / 80))) * (h - FOOT - 6));
    const shown = level(pitches[method][k]), base = level(pitches.original[k]);
    for (let b = 0; b < BANDS; b++) {
      ctx.fillStyle = method === "lost" ? c.second : c.accent;
      ctx.fillRect(bandX(b, w) + 1.5, h - FOOT - shown[b], bandX(1, w) - 3, shown[b]);
    }
    if (method !== "original") {
      ctx.strokeStyle = c.fg;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let b = 0; b < BANDS; b++) {
        ctx.moveTo(bandX(b, w) + 1.5, h - FOOT - base[b]);
        ctx.lineTo(bandX(b + 1, w) - 1.5, h - FOOT - base[b]);
      }
      ctx.stroke();
    }
    const first = readFirstByte(made.packets[sliceAt(at, made)][0]), rate = bitsASecond(made.packets)(made.size);
    this.out("path", { SILK: "speech (SILK)", CELT: "music (CELT)", Hybrid: "both (hybrid)" }[first.mode]);
    this.out("top", `${number(first.top)} Hz`);
    this.out("rate", `${number(Math.round(rate / 100) * 100)} bits a second`);
    this.out("size", `${number(made.packets.reduce((a, p) => a + p.length, 0))} bytes`);
    this.out("times", `${((RATE * 16) / rate).toFixed(1)} times smaller`);
    this.out("delay", `${((made.size + made.delay) / 48).toFixed(1)} ms`);
  }

  changed(key) {
    super.changed(key);
    if (key !== "volume" && key !== "at") history.replaceState(null, "", this.link());
  }

  // --- links hold settings only, never the reader's sound ---------------------------

  link() {
    const { sound, method, bitrate, slice, mode, constant } = this.state;
    const q = new URLSearchParams({ s: sound === "own" ? "music" : sound, v: method, b: bitrate, f: slice, m: mode, c: constant ? 1 : 0 });
    return `#playground?${q}`;
  }

  /** Take settings from the address, checking every one. Returns whether there were any. */
  loadFromAddress() {
    const [where, query] = location.hash.split("?");
    if (where !== "#playground" || !query) return false;
    const q = new URLSearchParams(query), next = { ...this.initial };
    const pick = (key, name, allowed) => { if (allowed.includes(q.get(name))) next[key] = q.get(name); };
    pick("sound", "s", Object.keys(SOUNDS));
    pick("method", "v", Object.keys(this.config.versions));
    pick("slice", "f", SIZES.map(([v]) => v));
    pick("mode", "m", Object.keys(MODES));
    const b = Math.round(Number(q.get("b")));
    if (q.get("b") && b >= LEAST && b <= MOST) next.bitrate = b;
    next.constant = q.get("c") === "1";
    Object.assign(this.state, next);
    this.sync();
    super.changed();
    return true;
  }

  async copyLink() {
    const url = new URL(this.link(), location.href).href;
    const mine = this.state.sound === "own" ? " It can't carry your sound, so it opens with the music." : "";
    try {
      await navigator.clipboard.writeText(url);
      this.say(`Link copied.${mine}`);
    } catch {
      history.replaceState(null, "", this.link());
      this.say(`Copy the link from the address bar.${mine}`);
    }
  }

  download() {
    if (!this.result) return;
    const url = URL.createObjectURL(toOgg(this.result.made, this.result.versions.original.length));
    const a = document.createElement("a");
    a.href = url;
    a.download = `sound-squeezed-${this.settled.bitrate}k.opus`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}
