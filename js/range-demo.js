// Section 8: a range coder small enough to watch. A message narrows a line from
// 0 to 1, by a lot for unlikely symbols and by a little for likely ones.
//
// State: same (how likely "Same" is, 0-1). this.message holds the symbols.

import { colours, prepare, text } from "./charts.js";
import { Demo, percent } from "./demo.js";
import { random } from "./sounds.js";

const NAMES = ["Same", "Louder", "Quieter"], MOST = 24, ROWS = 4;

export class RangeDemo extends Demo {
  build(stage) {
    stage.innerHTML = `
      <div class="versions" role="group" aria-label="Add a symbol to the message"></div>
      <figure class="chart tall"><div class="canvas-wrap"><canvas data-chart="range" role="img"
        aria-label="A line split into three parts. The part chosen becomes the whole of the next line"></canvas></div>
        <figcaption>Each symbol picks a part of the line. That part, magnified, is the next line.</figcaption></figure>
      <p class="message" role="status"></p>
      <div class="canvas-actions"></div>
      <div class="controls"></div>
      <div class="readout"><dl>
        <dt>Symbols so far</dt><dd data-out="count"></dd>
        <dt>At 2 bits each</dt><dd data-out="plain"></dd>
        <dt>Range coder</dt><dd data-out="bits"></dd>
        <dt class="wide">A number inside the last part, in binary</dt><dd class="wide digits-out" data-out="number"></dd>
      </dl><div class="actions"></div></div>`;
    this.message = [0, 0, 1];
    this.next = random(3);
    NAMES.forEach((name, i) => this.button(this.$(".versions"), name, () => this.add(i)));
    const row = this.$(".canvas-actions");
    this.button(row, "Add 5 typical ones", () => {
      for (let n = 0; n < 5; n++) {
        const v = this.next(), { same } = this.state;
        this.add(v < same ? 0 : v < same + (1 - same) / 2 ? 1 : 2);
      }
    });
    this.button(row, "Undo", () => { this.message.pop(); this.schedule(); });
    this.buildControls([
      { kind: "range", key: "same", label: "Chance of “Same”", min: 0.34, max: 0.95, step: 0.01, format: percent },
    ]);
    this.button(this.$(".readout .actions"), "Reset", () => {
      Object.assign(this.state, this.initial);
      this.message = [0, 0, 1];
      this.sync();
      this.schedule();
    });
  }

  add(symbol) {
    if (this.message.length < MOST) this.message.push(symbol);
    this.schedule();
  }

  draw() {
    const c = colours(this.stage), { same } = this.state, m = this.message;
    const chance = [same, (1 - same) / 2, (1 - same) / 2], start = [0, same, same + (1 - same) / 2];
    const [ctx, w, h] = prepare(this.$("canvas"));
    const thick = 34, gap = (h - ROWS * thick - 12) / (ROWS - 1);
    const first = Math.max(0, m.length - ROWS + 1);
    for (let r = 0; r < ROWS && first + r <= m.length; r++) {
      const y = 6 + r * (thick + gap), chosen = m[first + r];
      start.forEach((s, i) => {
        const x = s * w, wide = chance[i] * w, on = i === chosen;
        ctx.fillStyle = on ? c.accent : c.faint;
        ctx.fillRect(x + (i ? 1 : 0), y, wide - (i ? 1 : 0), thick);
        ctx.font = `12px ${c.font}`;
        const label = ctx.measureText(NAMES[i]).width + 6 < wide ? NAMES[i] : NAMES[i][0];
        if (wide > 12) text(ctx, c, label, x + wide / 2, y + thick / 2 + 4, "center", on ? c.bg : c.fg);
      });
      if (chosen === undefined || first + r === m.length) continue;
      ctx.fillStyle = c.faint;  // the chosen part opening out into the next line
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.moveTo(start[chosen] * w, y + thick);
      ctx.lineTo((start[chosen] + chance[chosen]) * w, y + thick);
      ctx.lineTo(w, y + thick + gap);
      ctx.lineTo(0, y + thick + gap);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    let low = 0, size = 1, bits = 0;
    for (const s of m) { low += size * start[s]; size *= chance[s]; bits -= Math.log2(chance[s]); }
    this.$(".message").textContent = m.length ? `Message: ${m.map(s => NAMES[s]).join(", ")}${m.length === MOST ? ". That's as long as it gets here." : ""}` : "Message: empty. Add a symbol above.";
    this.out("count", m.length);
    this.out("plain", `${m.length * 2} bits`);
    this.out("bits", `${bits.toFixed(1)} bits`);
    this.out("number", m.length ? `0.${insideOf(low, size)}` : "anything will do");
  }
}

/** The shortest run of binary digits that lands inside [low, low + size). */
export function insideOf(low, size) {
  for (let n = 1; n < 52; n++) {
    const v = Math.ceil(low * 2 ** n) / 2 ** n;
    if (v < low + size && v < 1) return Math.round(v * 2 ** n).toString(2).padStart(n, "0");
  }
  return "";
}
