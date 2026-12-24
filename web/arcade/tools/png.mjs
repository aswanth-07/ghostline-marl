// Tiny PNG encoder plus the pixel-art app icon, so icons are generated at
// build time from source rather than committed as opaque binaries.

import { deflateSync } from 'node:zlib';

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

// image: { width, height, rgba: Uint8Array }
export function encodePng({ width, height, rgba }) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// 16x16 hooded ghost runner with a glowing visor.
const ICON = [
  '................',
  '......####......',
  '....########....',
  '...##bbbbbb##...',
  '..##bb....bb##..',
  '..#bb.cccc.bb#..',
  '.##b.cwwccc.b##.',
  '.#bb.cccccc.bb#.',
  '.#bb........bb#.',
  '.#bbb......bbb#.',
  '.#bbbbbbbbbbbb#.',
  '.#bbbbbbbbbbbb#.',
  '.#bbbbbbbbbbbb#.',
  '.#bb#bbb#bbb#b#.',
  '.##..###.###.##.',
  '................',
];
const COLORS = {
  '.': [7, 7, 13, 255],
  '#': [111, 229, 255, 255],
  b: [22, 33, 74, 255],
  c: [41, 224, 255, 255],
  w: [240, 255, 255, 255],
};

// Integer-scaled so every icon pixel is square; the remainder is padding.
export function renderIcon(size) {
  const rgba = new Uint8Array(size * size * 4);
  const scale = Math.max(1, Math.floor(size / 16));
  const offset = Math.floor((size - scale * 16) / 2);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const iy = Math.floor((y - offset) / scale);
      const ix = Math.floor((x - offset) / scale);
      const symbol = iy >= 0 && iy < 16 && ix >= 0 && ix < 16 ? ICON[iy][ix] : '.';
      rgba.set(COLORS[symbol], (y * size + x) * 4);
    }
  }
  return { width: size, height: size, rgba };
}
