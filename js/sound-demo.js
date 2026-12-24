// SoundDemo: a sound that can be played in several versions while its charts
// follow along. The base for most sections.
//
// State: sound (music, voice or own), method (the version that plays), at (the
// moment shown, 0-1), volume (0-1), and whatever else the section controls.
//
// A subclass lists its versions, charts and controls in its config, works out
// the versions in `compute(settings)`, and draws in `show(result, colours)`.

import { load, plain, RATE, squeeze } from "./codec.js";
import { colours } from "./charts.js";
import { Demo, percent } from "./demo.js";
import { allowSound, Player, readSound, record } from "./player.js";
import { getSound, own, setOwnSound, soundKey, soundNow, SOUNDS } from "./sounds.js";

const RECORD_SECONDS = 5;
const LIGHT = new Set(["at", "method", "volume", "band", "slow", "loud"]);  // these never change the sounds themselves

let codec;
/** Load Opus once, for whichever section needs it first. */
const codecReady = () => (codec ??= load().catch(e => {
  codec = null;  // so that the next try starts afresh
  throw e;
}));

/** What to tell the reader when a sound can't be made ready. */
const whatWentWrong = e => `The sound couldn't be made ready. Tap Play Sound to try again. (${e.name}: ${e.message})`;
const PLAIN = "WebAssembly is off in this browser, so a slower copy of Opus is running. The results are the same.";

// Whole-sound results are slow to make and big, so sections share the last few.
const recent = new Map();
export function remember(key, make) {
  if (recent.has(key)) {
    const v = recent.get(key);
    recent.delete(key);
    recent.set(key, v);
    return v;
  }
  const v = make();
  recent.set(key, v);
  if (recent.size > 24) recent.delete(recent.keys().next().value);
  return v;
}

/** Thrown by opus() when a sound hasn't been squeezed yet. settle() squeezes it, then tries again. */
class NotYet {
  constructor(key, input, options, make) { Object.assign(this, { key, input, options, make }); }
}

/** A squeezed sound. Only for use in compute(), which is run again once it's ready. */
export function opus(sound, options) {
  const key = `opus ${soundKey(sound)} ${JSON.stringify(options)}`;
  return remember(key, () => { throw new NotYet(key, soundNow(sound), options); });
}

/** Slow work done here, with a breath before each piece. Also only for use in compute(). */
export const piece = (key, make) => remember(key, () => { throw new NotYet(key, null, null, make); });

let worker, jobs = 0;
const waiting = new Map();

/** Squeeze on another thread. If the browser won't allow one, do it here. */
async function squeezeAway({ key, input, options, make }) {
  if (make) {
    await new Promise(r => setTimeout(r, 16));  // long enough for the page to draw and to notice a finger
    remember(key, make);
    return;
  }
  let made;
  try {
    worker ??= startWorker();
    made = await new Promise((done, failed) => {
      waiting.set(++jobs, { done, failed });
      worker.postMessage({ id: jobs, plain, input, options });
    });
  } catch {
    made = squeeze(input, options);
  }
  remember(key, () => made);
}

function startWorker() {
  const w = new Worker(new URL("./squeeze-worker.js", import.meta.url), { type: "module" });
  w.onmessage = ({ data: { id, made, error } }) => {
    const job = waiting.get(id);
    waiting.delete(id);
    if (made) job.done(made); else job.failed(new Error(error));
  };
  w.onerror = () => {  // it never started
    for (const job of waiting.values()) job.failed(new Error("No worker"));
    waiting.clear();
  };
  return w;
}

export class SoundDemo extends Demo {
  build(stage) {
    const { versions, charts, readout, own: takesOwn, after = "" } = this.config;
    stage.innerHTML = `
      ${versions ? `<div class="versions" role="group" aria-label="Which version to hear and see"></div>` : ""}
      ${charts.map(({ name, label, side, caption, tall }) => `<figure class="chart${tall ? " tall" : ""}"><p class="side">↑ ${side}</p><div class="canvas-wrap"><canvas
        data-chart="${name}" role="img" aria-label="${label}"></canvas></div>
        <figcaption>${caption}</figcaption></figure>`).join("")}
      ${after}
      <div class="canvas-actions"></div>
      <p class="note" role="status"></p>
      <div class="controls"></div>
      <div class="readout"><dl>${readout.map(([name, label]) =>
        `<dt>${label}</dt><dd data-out="${name}"></dd>`).join("")}</dl><div class="actions"></div></div>`;
    this.note = this.$(".note");
    this.buttons = Object.entries(versions ?? {}).map(([name, label]) => {
      const b = this.button(this.$(".versions"), label, () => {
        this.state.method = name;
        this.changed("method");
      });
      b.dataset.version = name;
      return b;
    });
    this.buildControls([
      { kind: "select", key: "sound", label: "Sound", options: Object.entries(SOUNDS).map(([k, s]) => [k, s.label]) },
      ...this.config.controls,
      { kind: "range", key: "at", label: "Moment", min: 0, max: 1, step: 0.0005,
        format: v => `${(v * this.seconds()).toFixed(2)} s` },
      { kind: "range", key: "volume", label: "Volume", min: 0, max: 1, step: 0.01, format: percent },
    ]);
    own.listeners.push(() => this.offerOwn());
    this.player = new Player(() => this.stop());
    this.playButton = this.button(this.$(".canvas-actions"), "Play Sound", () => (this.playing ? this.stop() : this.play()));
    if (takesOwn) this.buildOwn();
    this.buildReset();
    // Sound shouldn't carry on once its controls are out of reach.
    new IntersectionObserver(([e]) => { if (!e.isIntersecting && this.playing) this.stop(); }).observe(stage);
    document.addEventListener("visibilitychange", () => { if (document.hidden && this.playing) this.stop(); });
  }

  seconds() { return (soundNow(this.settled?.sound ?? this.state.sound)?.length ?? RATE * 8) / RATE; }

  // --- getting ready --------------------------------------------------------------

  arrive() { this.settle(); }

  /** Take on the settings the sliders now show, and work out the versions. */
  async settle() {
    const wanted = { ...this.state }, turn = (this.turn = (this.turn ?? 0) + 1);
    if (!soundNow(wanted.sound) || !this.result) this.say("Getting the sound ready…");
    try {
      await Promise.all([codecReady(), getSound(wanted.sound)]);
      if (turn !== this.turn) return;  // the reader has moved on
      if (plain) {  // this can take a second or more, so say so first
        this.say("Working…");
        await new Promise(r => setTimeout(r, 40));
        if (turn !== this.turn) return;
      }
      this.stage.classList.add("busy");
      const result = await this.work(wanted, () => turn === this.turn);
      if (!result) return;  // the reader has moved on
      this.stage.classList.remove("busy");
      this.result = result;
      this.settled = wanted;
      this.say([plain ? PLAIN : "", this.config.own ? "Your sounds stay on this device. They're never uploaded or kept." : ""].join(" ").trim());
    } catch (e) {
      console.error(e);
      if (turn !== this.turn) return;
      this.stage.classList.remove("busy");
      this.cancelWait();
      this.say(whatWentWrong(e));
      return;
    }
    if (this.waiting) {
      this.cancelWait();
      this.play();
    } else if (this.playing) this.send();
    this.controlFor.at.sync();
    this.schedule();
  }

  /** Run compute(), squeezing whatever it asks for. Gives up, with null, when no longer wanted. */
  async work(wanted, still) {
    while (true) {
      try { return this.compute(wanted); } catch (e) {
        if (!(e instanceof NotYet)) throw e;
        await squeezeAway(e);
        if (!still()) return null;
      }
    }
  }

  say(words) { this.note.textContent = words; }

  /** Hand the player what to play. Slow motion is a quarter of the speed. */
  send(starting = false) {
    this.player.play(this.samples(), this.state.at, starting, this.state.slow ? 0.25 : 1);
  }

  /** What plays. */
  samples() { return this.result.versions[this.state.method]; }

  changed(key) {
    if (key === undefined || key === "volume") this.player.setVolume(this.state.volume);
    if (key === undefined || !LIGHT.has(key)) {
      // Wait for the slider to rest a moment, as this can take a while on a phone.
      clearTimeout(this.timer);
      if (this.near) this.timer = setTimeout(() => this.settle(), 90);
    } else if (this.playing && key !== "volume" && key !== "band") {
      if (key === "at") this.player.silence();
      this.swap ??= requestAnimationFrame(() => {
        this.swap = null;
        if (this.playing) this.send();
      });
    }
    this.schedule();
  }

  play() {
    if (!this.result) {  // not ready yet: start as soon as it is
      if (this.waiting) return this.cancelWait();
      allowSound();
      this.waiting = true;
      this.playButton.textContent = "Getting ready…";
      this.settle();
      return;
    }
    this.player.setVolume(this.state.volume);
    this.send(true);
    this.playing = true;
    this.playButton.textContent = "Stop";
    setTimeout(() => {
      if (this.playing && this.player.blocked) this.say("Your browser is blocking sound from this page. Check its autoplay setting for this site.");
    }, 1500);
    let last = 0;
    const step = now => {
      if (!this.playing) return;
      if (now - last > 90 && this.player.playing) {  // slow enough to read
        last = now;
        this.state.at = +this.player.position().toFixed(4);
        this.controlFor.at.sync();
        this.draw();
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  cancelWait() {
    if (!this.waiting) return;
    this.waiting = false;
    this.playButton.textContent = "Play Sound";
  }

  stop() {
    this.cancelWait();
    this.playing = false;
    this.player.silence();
    this.playButton.textContent = "Play Sound";
  }

  // --- drawing ----------------------------------------------------------------------

  draw() {
    for (const b of this.buttons) b.setAttribute("aria-pressed", b.dataset.version === this.state.method);
    if (!this.result) return;
    this.show(this.result, colours(this.stage));
  }

  chart(name) { return this.$(`[data-chart=${name}]`); }

  /** The sample at the moment shown. */
  moment(length) { return Math.round(this.state.at * (length - 1)); }

  // --- the reader's own sound ---------------------------------------------------------

  offerOwn() {
    const menu = this.controlFor.sound.input;
    if (![...menu.options].some(o => o.value === "own")) menu.add(new Option("Your sound", "own"));
    if (this.state.sound === "own" && this.near) this.settle();
  }

  buildOwn() {
    const row = this.$(".canvas-actions");
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "audio/*";
    input.hidden = true;
    this.stage.append(input);
    const use = samples => {
      Object.assign(this.state, { sound: "own", at: 0 });
      setOwnSound(samples);
      this.sync();
    };
    this.button(row, "Use your own sound", () => input.click());
    input.addEventListener("change", async () => {
      const file = input.files[0];
      input.value = "";
      if (!file) return;
      this.stop();
      this.say("Opening…");
      try { use(await readSound(file)); } catch {
        this.say("That file couldn't be used. Try an MP3 or WAV with at least half a second of sound.");
      }
    });
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return;
    const mic = this.button(row, `Record ${RECORD_SECONDS} seconds`, async () => {
      this.stop();
      mic.disabled = true;
      this.say("Waiting for permission to use the microphone…");
      try {
        use(await record(RECORD_SECONDS, () => this.say(`Recording for ${RECORD_SECONDS} seconds. Say or sing something!`)));
      } catch (e) {
        this.say(e.name === "NotAllowedError" ? "The microphone wasn't allowed, so nothing was recorded."
          : "Nothing usable was recorded. Check your microphone and try again.");
      }
      mic.disabled = false;
    });
  }
}
