// Demo: what every section's demo shares. State, controls, the buttons, Reset,
// and not drawing until scrolled near. Cut down from Helpful Noise's demo.js.
//
// A subclass sets up its page parts in `build(stage)` and draws in `draw()`.

import * as ui from "./controls.js";

export const percent = v => `${Math.round(v * 100)}%`;
export const number = v => Math.round(v).toLocaleString("en-GB");

export class Demo {
  constructor(root, config) {
    this.config = config;
    this.state = { ...config.state };
    this.initial = { ...this.state };
    this.near = false;  // the demo has come close to the screen, so it draws
    const stage = document.createElement("div");
    stage.className = "stage";
    root.append(stage);
    this.stage = stage;
    this.build(stage);
    new ResizeObserver(() => this.schedule()).observe(stage);
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => this.schedule());
    const near = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      near.disconnect();
      this.near = true;
      this.arrive();
      this.schedule();
    }, { rootMargin: "1000px" });
    near.observe(stage);
  }

  $(selector) { return this.stage.querySelector(selector); }

  /** Fill in a value in the readout. */
  out(name, text) {
    const place = this.$(`[data-out=${name}]`);
    if (place.textContent !== text) place.textContent = text;
  }

  buildControls(descriptors) {
    const el = this.$(".controls");
    this.controls = descriptors.map(d => ui[d.kind](el, this.state, d, key => this.changed(key)));
    this.controlFor = Object.fromEntries(descriptors.map((d, i) => [d.key, this.controls[i]]));
  }

  /** The reader has come close for the first time: fetch or make what's needed. */
  arrive() {}

  /** A control moved. With no key, everything did (Reset, or a link). */
  changed() { this.schedule(); }

  buildReset() {
    this.button(this.$(".readout .actions"), "Reset", () => {
      Object.assign(this.state, this.initial);
      this.sync();
      this.changed();
    });
  }

  button(parent, text, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.addEventListener("click", onClick);
    parent.append(b);
    return b;
  }

  sync() { this.controls.forEach(c => c.sync()); }

  schedule() {
    if (!this.near) return;
    this.frame ??= requestAnimationFrame(() => { this.frame = null; this.draw(); });
  }
}
