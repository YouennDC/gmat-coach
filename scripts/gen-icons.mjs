// Génère les icônes PNG de la PWA sans dépendance (zlib de Node).
// Motif : cible (anneau + point) sur fond bleu nuit. Usage : npm run icons
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const BG = [0x1f, 0x3a, 0x5f];
const FG = [0xff, 0xff, 0xff];
const ACCENT = [0xf2, 0xc0, 0x63];

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** scale < 1 réduit le motif (zone sûre des icônes « maskable »). */
function icon(size, scale = 1) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  const c = (size - 1) / 2;
  const R = (size / 2) * scale;
  // Anti-crénelage simple par sur-échantillonnage 4×4.
  const S = 4;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0; // filtre « None »
    for (let x = 0; x < size; x++) {
      const acc = [0, 0, 0];
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const dx = x + (sx + 0.5) / S - 0.5 - c;
          const dy = y + (sy + 0.5) / S - 0.5 - c;
          const d = Math.hypot(dx, dy) / R;
          let col = BG;
          if (d >= 0.52 && d <= 0.66) col = FG; // anneau
          else if (d <= 0.2) col = ACCENT; // centre
          acc[0] += col[0];
          acc[1] += col[1];
          acc[2] += col[2];
        }
      }
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = Math.round(acc[0] / (S * S));
      raw[o + 1] = Math.round(acc[1] / (S * S));
      raw[o + 2] = Math.round(acc[2] / (S * S));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // profondeur
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(OUT, { recursive: true });
const files = {
  'pwa-192x192.png': icon(192),
  'pwa-512x512.png': icon(512),
  'maskable-512x512.png': icon(512, 0.8),
  'apple-touch-icon.png': icon(180),
};
for (const [name, buf] of Object.entries(files)) {
  writeFileSync(join(OUT, name), buf);
  console.log(`${name} — ${buf.length} octets`);
}
