// Wraps Opus packets in an Ogg file, so other players can open them (RFC 3533
// and RFC 7845). One packet per page: a little wasteful, but simple.

const TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  return r >>> 0;
});

function page(packet, { type, granule, serial, sequence }) {
  const segments = Math.floor(packet.length / 255) + 1;
  const out = new Uint8Array(27 + segments + packet.length), view = new DataView(out.buffer);
  out.set([0x4f, 0x67, 0x67, 0x53, 0, type]);  // "OggS", version, flags
  view.setBigUint64(6, BigInt(granule), true);
  view.setUint32(14, serial, true);
  view.setUint32(18, sequence, true);
  out[26] = segments;
  out.fill(255, 27, 27 + segments - 1);
  out[27 + segments - 1] = packet.length % 255;
  out.set(packet, 27 + segments);
  let crc = 0;
  for (const b of out) crc = ((crc << 8) ^ TABLE[(crc >>> 24) ^ b]) >>> 0;
  view.setUint32(22, crc, true);
  return out;
}

/** A complete .opus file. `length` is how many samples the sound really has. */
export function toOgg({ packets, delay, size }, length) {
  const text = s => new TextEncoder().encode(s);
  const head = new Uint8Array(19), view = new DataView(head.buffer);
  head.set(text("OpusHead"));
  head[8] = 1;  // version
  head[9] = 1;  // channels
  view.setUint16(10, delay, true);
  view.setUint32(12, 48000, true);
  const vendor = text("libopus 1.6.1"), note = text("ENCODER=Sound, Squeezed");
  const tags = new Uint8Array(8 + 4 + vendor.length + 4 + 4 + note.length), t = new DataView(tags.buffer);
  tags.set(text("OpusTags"));
  t.setUint32(8, vendor.length, true);
  tags.set(vendor, 12);
  t.setUint32(12 + vendor.length, 1, true);
  t.setUint32(16 + vendor.length, note.length, true);
  tags.set(note, 20 + vendor.length);
  const serial = 0x53715a64, pages = [page(head, { type: 2, granule: 0, serial, sequence: 0 }),
    page(tags, { type: 0, granule: 0, serial, sequence: 1 })];
  packets.forEach((p, i) => {
    const last = i === packets.length - 1;
    pages.push(page(p, { type: last ? 4 : 0, granule: last ? delay + length : (i + 1) * size, serial, sequence: i + 2 }));
  });
  return new Blob(pages, { type: "audio/ogg" });
}
