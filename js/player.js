// Playing and capturing sound. Only one sound plays at a time across the page,
// nothing plays until the reader asks, and it never gets louder than CEILING.
// Based on Helpful Noise's player.js.

import { RATE } from "./codec.js";
import { fromSides, level, random, SECONDS } from "./sounds.js";

const CEILING = 0.6;
const FADE = 0.02;    // seconds: long enough to hide clicks
const LEAD = 0.03;    // seconds ahead that changes are planned
const FADE_IN = 0.6;  // seconds, when a sound starts

let context, stopOther;

/** Browsers only allow sound after a tap, so this is called from one. */
function ready() {
  if (!context) {
    try { context = new AudioContext({ sampleRate: RATE }); } catch { context = new AudioContext(); }
  }
  if (context.state !== "running") context.resume();
  return context;
}

/**
 * Some headphone adapters doze off in silence, and lose the start of the next sound. So
 * while anything plays, a rumble too faint and low to hear goes out beside it. It's steady,
 * whatever is chosen and wherever the volume is, so it can't give anything away.
 */
const HUM = 0.001;  // -60 dB: still more than nothing with the phone turned down by 40 dB
let hum, resting;

function makeHum(ctx) {
  const n = ctx.sampleRate * 4, next = random(5), x = Float32Array.from({ length: n }, () => next() * 2 - 1);
  const keep = Math.exp((-2 * Math.PI * 40) / ctx.sampleRate);  // smooths away all but the lowest pitches
  for (let pass = 0; pass < 2; pass++) {
    let y = 0;
    for (let i = 0; i < n; i++) y = y * keep + x[i];  // a lap to settle, so that the loop has no seam
    for (let i = 0; i < n; i++) x[i] = y = y * keep + x[i];
    const middle = x.reduce((a, v) => a + v, 0) / n;
    const size = Math.sqrt(x.reduce((a, v) => a + (v - middle) ** 2, 0) / n);
    for (let i = 0; i < n; i++) x[i] = (x[i] - middle) / size;
  }
  const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
  buffer.copyToChannel(x, 0);
  return buffer;
}

let humBuffer;
function keepAwake(ctx) {
  clearTimeout(resting);
  if (hum) return;
  humBuffer ??= makeHum(ctx);
  const source = ctx.createBufferSource(), gain = ctx.createGain();
  source.buffer = humBuffer;
  source.loop = true;
  gain.gain.value = 0;
  gain.gain.setValueAtTime(0, ctx.currentTime);
  gain.gain.linearRampToValueAtTime(HUM, ctx.currentTime + 0.2);
  source.connect(gain).connect(ctx.destination);
  source.start();
  hum = { source, gain };
}

/** Stop it soon, unless something else starts first. */
function letRest() {
  clearTimeout(resting);
  resting = setTimeout(() => {
    if (!hum) return;
    const { source, gain } = hum, t = context.currentTime;
    hum = null;
    gain.gain.setValueAtTime(HUM, t);
    gain.gain.linearRampToValueAtTime(0, t + 0.2);
    source.stop(t + 0.2);
  }, 1000);
}

/** Call from the tap itself when the sound isn't ready yet, so it may play later. */
export const allowSound = () => { ready(); };

export class Player {
  /** onStop is called when something else on the page starts playing. */
  constructor(onStop) {
    this.onStop = onStop;
    this.volume = 0.5;
  }

  get playing() { return !!this.source; }

  /**
   * Start, or swap to other samples at the same moment. `from` is 0-1.
   * Starting fades in gently, a little before `from`, so that the moment asked for is
   * heard in full. Swaps are quick. `rate` is the speed: 1 is normal.
   */
  play(samples, from, starting = false, rate = 1) {
    const ctx = ready();
    if (!this.out) {
      this.out = ctx.createGain();
      this.out.gain.value = this.loudness();
      this.out.connect(ctx.destination);
    }
    keepAwake(ctx);
    const sides = Array.isArray(samples) ? samples : [samples];  // stereo comes as [left, right]
    // Copied first, as it takes time and everything after this is against the clock.
    const buffer = ctx.createBuffer(sides.length, sides[0].length, RATE);
    sides.forEach((side, c) => buffer.copyToChannel(side, c));
    const carryOn = this.playing, t = this.end();
    if (starting) {
      if (stopOther && stopOther !== this.onStop) stopOther();
      stopOther = this.onStop;
      this.fade = ctx.createGain();
      this.fade.gain.value = 0;
      this.fade.gain.setValueAtTime(0, t);
      this.fade.gain.linearRampToValueAtTime(1, t + FADE_IN);
      this.fade.connect(this.out);
    }
    if (!carryOn) this.length = buffer.length / RATE;
    const at = carryOn ? this.position(t) : starting ? Math.max(0, from - (FADE_IN * rate) / this.length) : from;
    this.length = buffer.length / RATE;
    const offset = Math.round(at * buffer.length) % buffer.length;  // a whole sample, so that both sounds line up
    this.source = ctx.createBufferSource();
    this.source.buffer = buffer;
    this.source.loop = true;
    this.source.playbackRate.value = this.rate = rate;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.gain.setValueAtTime(0, t);
    this.gain.gain.linearRampToValueAtTime(1, t + FADE);
    this.source.connect(this.gain).connect(this.fade);
    this.source.start(t, offset / RATE);
    this.zero = t - offset / RATE / rate;
    this.begins = t;
    this.free = t + FADE;
    this.full = 1;
  }

  // Squared, because hearing isn't linear: halfway then sounds about half as loud.
  loudness() { return CEILING * this.volume ** 2; }

  setVolume(v) {
    this.volume = v;
    this.out?.gain.setTargetAtTime(this.loudness(), context.currentTime, 0.02);
  }

  /** Whether the browser is really letting sound out. */
  get blocked() { return this.playing && context.state !== "running"; }

  /** How far through, 0-1, now or at a time to come. */
  position(t = context.currentTime) { return ((((t - this.zero) * this.rate) / this.length) % 1 + 1) % 1; }

  /** How far through the reader is hearing, 0-1. Wireless headphones can be a good way behind. */
  heard() { return this.position(Math.max(this.begins, context.currentTime - (context.outputLatency || 0))); }

  silence() {
    if (!this.source) return;
    this.end();
    letRest();
  }

  /**
   * Fade out what's playing, and say when the next sound should start. Its fade in is the
   * mirror image of this fade out, so the two always add up. Times are on an exact sample,
   * and a little ahead, so that both are in place before the browser gets there. A crossfade
   * always finishes before the next one starts, so there are never three sounds at once.
   */
  end() {
    const soon = Math.ceil((context.currentTime + LEAD) * context.sampleRate) / context.sampleRate;
    const { source, begins } = this;
    this.source = null;
    if (source && begins > soon) {  // it hasn't started, so the next sound can take its place
      source.stop();
      return (this.free = begins);
    }
    const t = Math.max(soon, this.free ?? 0);
    if (source) {
      const { gain } = this.gain;
      gain.setValueAtTime(this.full, t);
      gain.linearRampToValueAtTime(0, t + FADE);
      source.stop(t + FADE);
    }
    return (this.free = t);
  }
}

// --- sound files and the microphone: never uploaded, never stored --------------

/** A sound file's channels, at Opus's rate. Works before any tap. */
async function decodeChannels(buffer) {
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(buffer);
  return Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
}

const mixed = channels => (channels.length === 1 ? channels[0]
  : channels[0].map((_, i) => channels.reduce((sum, c) => sum + c[i], 0) / channels.length));

/** A sound file as one channel. */
export const decodeFile = async buffer => mixed(await decodeChannels(buffer));

/** Up to 8 seconds from the reader's file, starting where the sound does. */
export async function readSound(blob) {
  if (blob.size > 60e6) throw new Error("Too big");
  const channels = await decodeChannels(await blob.arrayBuffer());
  const begins = channels.map(c => c.findIndex(v => Math.abs(v) > 0.01)).filter(i => i >= 0);
  if (!begins.length) throw new Error("Silent");
  const start = Math.max(0, Math.min(...begins) - RATE * 0.05);
  const cut = channels.map(c => c.slice(start, start + RATE * SECONDS));
  if (cut[0].length < RATE / 2) throw new Error("Too short");
  for (const c of cut) for (let i = 0; i < 500; i++) {  // no click where it loops
    c[i] *= i / 500;
    c[c.length - 1 - i] *= i / 500;
  }
  return cut.length === 2 ? fromSides(cut) : level(mixed(cut));
}

/**
 * Record from the microphone for a few seconds. Nothing is played back while
 * recording, so it can't howl. onStart runs once the reader has allowed it.
 */
export async function record(seconds, onStart) {
  stopOther?.();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  try {
    const recorder = new MediaRecorder(stream);
    const parts = [];
    recorder.ondataavailable = e => parts.push(e.data);
    const done = new Promise((ok, fail) => { recorder.onstop = ok; recorder.onerror = fail; });
    recorder.start();
    onStart();
    await new Promise(r => setTimeout(r, seconds * 1000));
    recorder.stop();
    await done;
    return await readSound(new Blob(parts, { type: recorder.mimeType }));
  } finally {
    stream.getTracks().forEach(t => t.stop());
  }
}
