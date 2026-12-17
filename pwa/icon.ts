import { crc32, deflateSync } from 'node:zlib';

export const ICON_BACKGROUND = '#050806';
const BACKGROUND: Rgb = [0x05, 0x08, 0x06];
const FOREGROUND: Rgb = [0x39, 0xff, 0x7a];
type Rgb = [number, number, number];

// "C" in Morse (dah dit dah dit), drawn as phosphor-green pills on black, measured in dit units.
const C_ELEMENTS = [3, 1, 3, 1];
const UNITS = C_ELEMENTS.reduce((sum, len) => sum + len, 0) + (C_ELEMENTS.length - 1);
// Width of the mark as a fraction of the icon: inside the 80% safe zone of a maskable icon.
const MARK_WIDTH = 0.64;
const SUPERSAMPLE = 4;

/** A square, full-bleed PNG icon of the given size in pixels. */
export function renderIcon(size: number): Buffer {
  const unit = (MARK_WIDTH * size) / UNITS;
  const top = (size - unit) / 2;
  const pills: { x0: number; x1: number }[] = [];
  let x = (size - MARK_WIDTH * size) / 2;
  for (const len of C_ELEMENTS) {
    pills.push({ x0: x, x1: x + len * unit });
    x += (len + 1) * unit;
  }
  const r = unit / 2;
  const cy = top + r;
  const inside = (px: number, py: number) =>
    pills.some(({ x0, x1 }) => {
      const cx = Math.min(Math.max(px, x0 + r), x1 - r);
      return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
    });

  const stride = size * 3 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      let hits = 0;
      for (let sy = 0; sy < SUPERSAMPLE; sy++) {
        for (let sx = 0; sx < SUPERSAMPLE; sx++) {
          if (inside(x + (sx + 0.5) / SUPERSAMPLE, y + (sy + 0.5) / SUPERSAMPLE)) hits++;
        }
      }
      const a = hits / SUPERSAMPLE ** 2;
      for (let c = 0; c < 3; c++) {
        raw[y * stride + 1 + x * 3 + c] = Math.round(BACKGROUND[c] * (1 - a) + FOREGROUND[c] * a);
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB (no alpha: iOS fills transparency with black)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}
