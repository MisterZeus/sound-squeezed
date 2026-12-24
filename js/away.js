// Work done on another thread, by away-worker.js, so that the page never freezes.

import { plain } from "./codec.js";

let worker, count = 0;
const waiting = new Map();

function start() {
  const w = new Worker(new URL("./away-worker.js", import.meta.url), { type: "module" });
  w.onmessage = ({ data: { id, made, error } }) => {
    const job = waiting.get(id);
    waiting.delete(id);
    if (error === undefined) job.done(made); else job.failed(new Error(error));
  };
  w.onerror = () => {  // it never started
    for (const job of waiting.values()) job.failed(new Error("No worker"));
    waiting.clear();
  };
  return w;
}

/**
 * Have the worker do a job: { squeeze: input, options } or { make: name of a sound }.
 * If the browser won't allow a worker, or it fails, `here` does the job instead.
 */
export async function away(job, here) {
  try {
    worker ??= start();
    return await new Promise((done, failed) => {
      waiting.set(++count, { done, failed });
      worker.postMessage({ id: count, plain, ...job });
    });
  } catch {
    return here();
  }
}
