// The other thread (see away.js). Runs Opus, and makes the sounds that are made in code.
// Gives back { id, made } or { id, error }.

import { load, squeeze } from "./codec.js";
import { SOUNDS } from "./sounds.js";

let ready;

onmessage = async ({ data: { id, plain, make, squeeze: input, options } }) => {
  try {
    if (make) {
      const samples = SOUNDS[make].compose(), sides = samples.sides;
      postMessage({ id, made: { samples, sides } }, [samples, ...(sides ?? [])].map(s => s.buffer));
      return;
    }
    if (plain) delete globalThis.WebAssembly;  // use the same copy as the page
    await (ready ??= load());
    const made = squeeze(input, options);
    postMessage({ id, made }, [].concat(made.samples).map(s => s.buffer));
  } catch (e) {
    ready = null;
    postMessage({ id, error: String(e?.message ?? e) });
  }
};
