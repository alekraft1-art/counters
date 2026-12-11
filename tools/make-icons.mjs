// Generates the app icons (tally marks) with no dependencies.
// Run once with: npm run icons   → writes icons/*.png and icons/icon.svg
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const outDir = fileURLToPath(new URL('../icons/', import.meta.url));
mkdirSync(outDir, { recursive: true });

const BG = '#111518';
const ACCENT = '#5ec4b6';
const LIGHT = '#e8ecee';
const R = 0.034; // stroke radius, as a fraction of the icon size

// Shapes in 0..1 space, drawn in order. Kept inside the maskable safe zone.
const shapes = [
  ...[0.335, 0.445, 0.555, 0.665].map((x) => ({ a: [x, 0.3], b: [x, 0.7], r: R, color: ACCENT })),
  { a: [0.25, 0.63], b: [0.75, 0.37], r: R + 0.026, color: BG }, // gap around the slash
  { a: [0.25, 0.63], b: [0.75, 0.37], r: R, color: LIGHT },
];

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function segDist(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function renderPixels(size) {
  const out = Buffer.alloc(size * size * 4);
  const bg = rgb(BG);
  const fills = shapes.map((s) => ({ ...s, rgb: rgb(s.color) }));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let c = [...bg];
      const ux = (x + 0.5) / size;
      const uy = (y + 0.5) / size;
      for (const s of fills) {
        const d = (segDist(ux, uy, s.a, s.b) - s.r) * size; // signed distance in pixels
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        if (cov > 0) c = c.map((v, i) => v + (s.rgb[i] - v) * cov);
      }
      const o = (y * size + x) * 4;
      out[o] = Math.round(c[0]);
      out[o + 1] = Math.round(c[1]);
      out[o + 2] = Math.round(c[2]);
      out[o + 3] = 255;
    }
  }
  return out;
}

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
function png(size) {
  const px = renderPixels(size);
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  writeFileSync(outDir + name, png(size));
}

const S = 512;
const lines = shapes.map((s) => `<line x1="${s.a[0] * S}" y1="${s.a[1] * S}" x2="${s.b[0] * S}" y2="${s.b[1] * S}" stroke="${s.color}" stroke-width="${(s.r * 2 * S).toFixed(1)}" stroke-linecap="round"/>`);
writeFileSync(outDir + 'icon.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}">\n<rect width="${S}" height="${S}" rx="112" fill="${BG}"/>\n${lines.join('\n')}\n</svg>\n`);

console.log('Icons written to', outDir);
