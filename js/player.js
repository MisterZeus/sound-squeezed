// Playing and capturing sound. Only one sound plays at a time across the page,
// nothing plays until the reader asks, and it never gets louder than CEILING.
// Based on Helpful Noise's player.js.

import { RATE } from "./codec.js";
import { level, SECONDS } from "./sounds.js";

const CEILING = 0.6;
const FADE = 0.02;    // seconds: long enough to hide clicks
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
   * Starting fades in gently. Swaps are quick. `rate` is the speed: 1 is normal.
   */
  play(samples, from, starting = false, rate = 1) {
    const ctx = ready();
    if (!this.out) {
      this.out = ctx.createGain();
      this.out.gain.value = this.loudness();
      this.out.connect(ctx.destination);
    }
    if (starting) {
      if (stopOther && stopOther !== this.onStop) stopOther();
      stopOther = this.onStop;
      this.fade = ctx.createGain();
      this.fade.gain.setValueAtTime(0, ctx.currentTime);
      this.fade.gain.linearRampToValueAtTime(1, ctx.currentTime + FADE_IN);
      this.fade.connect(this.out);
    }
    const at = this.playing ? this.position() : from;
    this.silence();
    const buffer = ctx.createBuffer(1, samples.length, RATE);
    buffer.copyToChannel(samples, 0);
    this.length = samples.length / RATE;
    this.source = ctx.createBufferSource();
    this.source.buffer = buffer;
    this.source.loop = true;
    this.source.playbackRate.value = this.rate = rate;
    this.gain = ctx.createGain();
    this.gain.gain.setValueAtTime(0, ctx.currentTime);
    this.gain.gain.linearRampToValueAtTime(1, ctx.currentTime + FADE);
    this.source.connect(this.gain).connect(this.fade);
    this.source.start(0, at * this.length);
    this.zero = ctx.currentTime - (at * this.length) / rate;
  }

  // Squared, because hearing isn't linear: halfway then sounds about half as loud.
  loudness() { return CEILING * this.volume ** 2; }

  setVolume(v) {
    this.volume = v;
    this.out?.gain.setTargetAtTime(this.loudness(), context.currentTime, 0.02);
  }

  /** Whether the browser is really letting sound out. */
  get blocked() { return this.playing && context.state !== "running"; }

  /** How far through, 0-1. */
  position() { return ((((context.currentTime - this.zero) * this.rate) / this.length) % 1 + 1) % 1; }

  silence() {
    if (!this.source) return;
    const now = context.currentTime;
    this.gain.gain.cancelScheduledValues(now);
    this.gain.gain.setTargetAtTime(0, now, FADE / 4);
    this.source.stop(now + FADE * 2);
    this.source = null;
  }
}

// --- sound files and the microphone: never uploaded, never stored --------------

/** A sound file as one channel at Opus's rate. Works before any tap. */
export async function decodeFile(buffer) {
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(buffer);
  const mix = new Float32Array(audio.length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const channel = audio.getChannelData(c);
    for (let i = 0; i < mix.length; i++) mix[i] += channel[i] / audio.numberOfChannels;
  }
  return mix;
}

/** Up to 8 seconds from the reader's file, starting where the sound does. */
export async function readSound(blob) {
  if (blob.size > 60e6) throw new Error("Too big");
  const mix = await decodeFile(await blob.arrayBuffer());
  let start = mix.findIndex(v => Math.abs(v) > 0.01);
  if (start < 0) throw new Error("Silent");
  start = Math.max(0, start - RATE * 0.05);
  const out = mix.slice(start, start + RATE * SECONDS);
  if (out.length < RATE / 2) throw new Error("Too short");
  for (let i = 0; i < 500; i++) {  // no click where it loops
    out[i] *= i / 500;
    out[out.length - 1 - i] *= i / 500;
  }
  return level(out);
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
