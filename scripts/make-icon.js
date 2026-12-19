// Generates media/icon.png (128x128) without image dependencies: shapes are rasterized with 4x4 supersampling.
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const SIZE = 128;
const SS = 4;

function roundRect(x0, y0, x1, y1, r) {
  return (x, y) => {
    const cx = Math.min(Math.max(x, x0 + r), x1 - r);
    const cy = Math.min(Math.max(y, y0 + r), y1 - r);
    return x >= x0 && x <= x1 && y >= y0 && y <= y1 && (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  };
}

const background = roundRect(0, 0, 128, 128, 28);
const glyph = [
  roundRect(24, 34, 104, 49, 7.5), // top bar
  roundRect(39, 42, 54, 98, 7.5), // left leg
  roundRect(72, 42, 87, 90, 7.5), // right leg
  roundRect(72, 82, 104, 97, 7.5), // right foot
];

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const BG_TOP = [28, 32, 46];
const BG_BOTTOM = [14, 16, 24];
const GLYPH_A = [82, 230, 186];
const GLYPH_B = [92, 150, 255];

const pixels = Buffer.alloc(SIZE * SIZE * 4);
for (let py = 0; py < SIZE; py++) {
  for (let px = 0; px < SIZE; px++) {
    let bg = 0;
    let fg = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const x = px + (sx + 0.5) / SS;
        const y = py + (sy + 0.5) / SS;
        if (background(x, y)) {
          bg++;
          if (glyph.some((shape) => shape(x, y))) fg++;
        }
      }
    }
    const n = SS * SS;
    const t = (px + py) / (2 * SIZE);
    const base = mix(BG_TOP, BG_BOTTOM, py / SIZE);
    const ink = mix(GLYPH_A, GLYPH_B, t);
    const color = bg ? mix(base, ink, fg / bg) : [0, 0, 0];
    const i = (py * SIZE + px) * 4;
    pixels[i] = Math.round(color[0]);
    pixels[i + 1] = Math.round(color[1]);
    pixels[i + 2] = Math.round(color[2]);
    pixels[i + 3] = Math.round((255 * bg) / n);
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y++) pixels.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
const out = path.join(__dirname, "..", "media", "icon.png");
fs.writeFileSync(out, png);
console.log(`wrote ${out} (${png.length} bytes)`);
