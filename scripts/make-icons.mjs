// 依存なしでアプリアイコン（PNG）を生成する：濃い紫の背景に薔薇の花
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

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
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function pixel(x, y) {
  // x, y: -1..1
  const r = Math.hypot(x, y);
  const a = Math.atan2(y, x);
  const bg = [20 + 20 * (1 - r), 11, 24 + 16 * (1 - r)];
  // 花びら（8枚＋内側5枚）
  const outer = 0.62 + 0.1 * Math.cos(8 * a);
  const inner = 0.36 + 0.07 * Math.cos(5 * a + 0.6);
  if (r < 0.14) return [120, 10, 35];
  if (r < inner) return [175 + 40 * (r / inner), 22, 58];
  if (r < outer) {
    const edge = (r - inner) / (outer - inner);
    return [205 - 40 * edge, 32 + 10 * edge, 70];
  }
  if (r > 0.8 && r < 0.84) return [216, 180, 90];
  return bg;
}

function png(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const ss = 3; // スーパーサンプリング
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let acc = [0, 0, 0];
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++) {
          const c = pixel(((x + (sx + 0.5) / ss) / size) * 2 - 1, ((y + (sy + 0.5) / ss) / size) * 2 - 1);
          acc = acc.map((v, i) => v + c[i]);
        }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = acc[0] / ss / ss;
      raw[o + 1] = acc[1] / ss / ss;
      raw[o + 2] = acc[2] / ss / ss;
      raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', png(192));
writeFileSync('public/icons/icon-512.png', png(512));
writeFileSync('public/icons/apple-touch-icon.png', png(180));
console.log('icons written');
