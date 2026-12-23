// Section 9: a real packet, byte by byte, coloured by what each part is for.

import { readFirstByte, sliceAt } from "./codec.js";
import { number } from "./demo.js";
import { opus, SoundDemo } from "./sound-demo.js";

export const PARTS = {
  label: "The label", switches: "Switches", loud: "Loudness", plan: "Bit sharing", shape: "Shapes",
};
// Which part each stage of the decoder belongs to (the stages of trace.h).
const STAGE = ["switches", "switches", "switches", "switches", "loud", "plan", "plan", "plan", "loud", "shape", "switches", "loud"];

/**
 * What every bit after the first byte is for, stage by stage: [part, bits] from
 * the front of the packet, and from its back, where Opus puts whole bits.
 */
export function stages(trace) {
  const front = [], back = [];
  let total = 0, raw = 0;
  trace.total.forEach((t, i) => {
    const r = trace.raw[i];
    front.push([STAGE[i], (t - total) / 8 - (r - raw)]);
    back.push([STAGE[i], r - raw]);
    total = t;
    raw = r;
  });
  return { front, back };
}

/** The part that most of each byte belongs to. */
export function partOfBytes(trace, count) {
  const { front, back } = stages(trace), out = new Array(count).fill(null);
  out[0] = "label";
  const lay = (list, place) => {
    const tally = [];
    let at = 0;
    for (const [part, bits] of list) {
      for (let left = Math.max(0, bits); left > 1e-6;) {
        const byte = Math.floor(at / 8 + 1e-9), take = Math.min(left, (byte + 1) * 8 - at);
        (tally[byte] ??= {})[part] = (tally[byte][part] ?? 0) + take;
        at += take;
        left -= take;
      }
    }
    tally.forEach((t, i) => {
      const to = place(i);
      if (to > 0 && to < count) out[to] ??= Object.entries(t).sort((a, b) => b[1] - a[1])[0][0];
    });
  };
  lay(back, i => count - 1 - i);
  lay(front, i => 1 + i);
  return out;
}

export class PacketDemo extends SoundDemo {
  compute({ sound, bitrate }) {
    const made = opus(sound, { bitrate: bitrate * 1000, trace: true });
    return { versions: { opus: made.samples }, made };
  }

  show({ versions, made }) {
    const k = sliceAt(this.moment(versions.opus.length), made), t = made.traces[k], packet = made.packets[k];
    if (this.shown !== packet) {
      this.shown = packet;
      const parts = partOfBytes(t, packet.length), box = this.$(".bytes");
      while (box.children.length > packet.length) box.lastChild.remove();
      while (box.children.length < packet.length) box.append(document.createElement("i"));
      packet.forEach((v, i) => {
        const cell = box.children[i];
        cell.textContent = v.toString(16).toUpperCase().padStart(2, "0");
        cell.className = `part-${parts[i] ?? "spare"}`;
      });
      box.setAttribute("aria-label", `Packet ${k + 1}: ${packet.length} bytes in hexadecimal`);
    }
    const sums = { label: 8, switches: 0, loud: 0, plan: 0, shape: 0 };
    const { front, back } = stages(t);
    for (const [part, bits] of [...front, ...back]) sums[part] += bits;
    for (const part in sums) this.out(part, `${number(sums[part])} bits`);
    this.out("whole", `${packet.length} bytes, or ${number(packet.length * 8)} bits`);
    this.out("number", `${k + 1} of ${made.packets.length}`);
    const first = readFirstByte(packet[0]);
    this.$(".first-byte").innerHTML = `The first byte, <b>${packet[0].toString(2).padStart(8, "0")}</b>, says: ${
      first.mode === "CELT" ? "music path" : first.mode}, slices of ${first.ms} ms, pitches up to ${number(first.top)} Hz, ${
      first.stereo ? "stereo" : "one channel"}, ${["one slice", "two slices", "two slices", "several slices"][first.frames]} in this packet.`;
  }
}

/** The extra page parts this section needs. */
export const PACKET_HTML = `<figure class="chart"><div class="bytes" role="img" tabindex="0"></div>
  <figcaption>The label comes first, then the rest in reading order. Scroll inside the box for more.</figcaption></figure>
  <p class="first-byte"></p>`;

export const PACKET_READOUT = [["number", "Packet"], ["whole", "Size"],
  ...Object.entries(PARTS).map(([k, v]) => [k, `<span class="key part-${k}"></span>${v}`])];

