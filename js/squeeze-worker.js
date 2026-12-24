// Runs Opus on another thread, so that the page never freezes while it works.
// Takes { id, plain, input, options }, and gives back { id, made } or { id, error }.

import { load, squeeze } from "./codec.js";

let ready;

onmessage = async ({ data: { id, plain, input, options } }) => {
  try {
    if (plain) delete globalThis.WebAssembly;  // use the same copy as the page
    await (ready ??= load());
    const made = squeeze(input, options);
    postMessage({ id, made }, [made.samples.buffer]);
  } catch (e) {
    ready = null;
    postMessage({ id, error: String(e?.message ?? e) });
  }
};
