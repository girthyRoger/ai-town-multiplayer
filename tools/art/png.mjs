// Minimal PNG decoder/encoder on node:zlib, so the art build needs no new dependencies.
//
// decodePng(buffer) -> { width, height, data } with data as 8-bit RGBA (Uint8Array, row-major).
// Reads greyscale, greyscale+alpha, RGB, RGBA and palette images at every bit depth the format
// allows (1/2/4/8 for palette and grey, 8/16 otherwise; 16-bit samples keep their high byte),
// including tRNS transparency. Interlaced (Adam7) images are rejected with a clear error.
//
// encodePng({ width, height, data }) -> Buffer: 8-bit RGBA, non-interlaced. Output is a pure
// function of the pixels (fixed filter heuristic, fixed zlib level), so builds are reproducible.
import zlib from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** An RGBA image: width, height and width*height*4 bytes. */
export function createImage(width, height) {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

export function decodePng(buf, name = 'image') {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIGNATURE)) {
    throw new Error(`${name}: not a PNG file`);
  }
  let pos = 8;
  let ihdr = null;
  let palette = null;
  let trns = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') {
      ihdr = {
        width: body.readUInt32BE(0),
        height: body.readUInt32BE(4),
        depth: body[8],
        colorType: body[9],
        interlace: body[12],
      };
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') trns = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
  }
  if (!ihdr) throw new Error(`${name}: PNG has no IHDR chunk`);
  const { width, height, depth, colorType, interlace } = ihdr;
  if (interlace !== 0) {
    throw new Error(`${name}: interlaced PNGs are not supported; re-save it without interlacing`);
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error(`${name}: unknown PNG colour type ${colorType}`);
  const allowed = colorType === 0 ? [1, 2, 4, 8, 16] : colorType === 3 ? [1, 2, 4, 8] : [8, 16];
  if (!allowed.includes(depth)) {
    throw new Error(`${name}: bit depth ${depth} is invalid for colour type ${colorType}`);
  }
  if (colorType === 3 && !palette) throw new Error(`${name}: palette image without PLTE`);

  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bitsPerPixel = channels * depth;
  const stride = Math.ceil((width * bitsPerPixel) / 8);
  const bpp = Math.max(1, bitsPerPixel >> 3); // filter unit in bytes
  if (raw.length < height * (stride + 1)) throw new Error(`${name}: PNG image data is truncated`);

  // Undo the per-row filters.
  const rows = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const out = y * stride;
    const prev = out - stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[src + i];
      const a = i >= bpp ? rows[out + i - bpp] : 0;
      const b = y > 0 ? rows[prev + i] : 0;
      const c = y > 0 && i >= bpp ? rows[prev + i - bpp] : 0;
      let v;
      switch (filter) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error(`${name}: bad PNG filter ${filter} on row ${y}`);
      }
      rows[out + i] = v & 255;
    }
  }

  // Expand to RGBA.
  const img = createImage(width, height);
  const d = img.data;
  const sample = (row, index) => {
    // index counts samples along the row
    if (depth === 8) return rows[row + index];
    if (depth === 16) return rows[row + index * 2]; // high byte
    const perByte = 8 / depth;
    const byte = rows[row + Math.floor(index / perByte)];
    const shift = 8 - depth * ((index % perByte) + 1);
    return (byte >> shift) & ((1 << depth) - 1);
  };
  const scale = depth < 8 ? 255 / ((1 << depth) - 1) : 1;
  // tRNS for grey/RGB names one colour (in the image's own bit depth) as fully transparent.
  const keyGrey = colorType === 0 && trns ? trns.readUInt16BE(0) : -1;
  const keyRgb = colorType === 2 && trns ? [trns.readUInt16BE(0), trns.readUInt16BE(2), trns.readUInt16BE(4)] : null;
  const full = (row, index) =>
    depth === 16 ? (rows[row + index * 2] << 8) | rows[row + index * 2 + 1] : sample(row, index);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (colorType === 3) {
        const i = sample(row, x);
        if (i * 3 + 2 >= palette.length) throw new Error(`${name}: palette index ${i} out of range`);
        d[o] = palette[i * 3];
        d[o + 1] = palette[i * 3 + 1];
        d[o + 2] = palette[i * 3 + 2];
        d[o + 3] = trns && i < trns.length ? trns[i] : 255;
      } else if (colorType === 0) {
        const g = Math.round(sample(row, x) * scale);
        d[o] = d[o + 1] = d[o + 2] = g;
        d[o + 3] = keyGrey >= 0 && full(row, x) === keyGrey ? 0 : 255;
      } else if (colorType === 4) {
        d[o] = d[o + 1] = d[o + 2] = sample(row, x * 2);
        d[o + 3] = sample(row, x * 2 + 1);
      } else if (colorType === 2) {
        d[o] = sample(row, x * 3);
        d[o + 1] = sample(row, x * 3 + 1);
        d[o + 2] = sample(row, x * 3 + 2);
        const transparent =
          keyRgb &&
          full(row, x * 3) === keyRgb[0] &&
          full(row, x * 3 + 1) === keyRgb[1] &&
          full(row, x * 3 + 2) === keyRgb[2];
        d[o + 3] = transparent ? 0 : 255;
      } else {
        d[o] = sample(row, x * 4);
        d[o + 1] = sample(row, x * 4 + 1);
        d[o + 2] = sample(row, x * 4 + 2);
        d[o + 3] = sample(row, x * 4 + 3);
      }
    }
  }
  return img;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, body) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, crc]);
}

export function encodePng({ width, height, data }) {
  const stride = width * 4;
  const out = Buffer.alloc(height * (stride + 1));
  const cand = Array.from({ length: 5 }, () => Buffer.alloc(stride));
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    // Try all five filters and keep the one with the smallest sum of absolute (signed) bytes.
    let bestF = 0;
    let bestScore = Infinity;
    for (let f = 0; f < 5; f++) {
      const c = cand[f];
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const x = data[row + i];
        const a = i >= 4 ? data[row + i - 4] : 0;
        const b = y > 0 ? data[row - stride + i] : 0;
        const cc = y > 0 && i >= 4 ? data[row - stride + i - 4] : 0;
        let pred = 0;
        if (f === 1) pred = a;
        else if (f === 2) pred = b;
        else if (f === 3) pred = (a + b) >> 1;
        else if (f === 4) {
          const p = a + b - cc;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - cc);
          pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : cc;
        }
        const v = (x - pred) & 255;
        c[i] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) {
        bestScore = score;
        bestF = f;
      }
    }
    out[y * (stride + 1)] = bestF;
    cand[bestF].copy(out, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(out, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Copies a w x h block from src (sx, sy) into dst (dx, dy), alpha-compositing ("over").
 * flipX mirrors the block left to right (used to make left-facing frames from right-facing ones).
 */
export function blit(dst, src, sx, sy, w, h, dx, dy, { replace = false, flipX = false } = {}) {
  for (let y = 0; y < h; y++) {
    const ty = dy + y;
    const fy = sy + y;
    if (ty < 0 || ty >= dst.height || fy < 0 || fy >= src.height) continue;
    for (let x = 0; x < w; x++) {
      const tx = dx + x;
      const fx = sx + (flipX ? w - 1 - x : x);
      if (tx < 0 || tx >= dst.width || fx < 0 || fx >= src.width) continue;
      const s = (fy * src.width + fx) * 4;
      const t = (ty * dst.width + tx) * 4;
      const sa = src.data[s + 3];
      if (replace || sa === 255) {
        dst.data[t] = src.data[s];
        dst.data[t + 1] = src.data[s + 1];
        dst.data[t + 2] = src.data[s + 2];
        dst.data[t + 3] = sa;
        continue;
      }
      if (sa === 0) continue;
      // Porter-Duff "over" on straight (non-premultiplied) alpha.
      const da = dst.data[t + 3];
      const oa = sa + (da * (255 - sa)) / 255;
      for (let k = 0; k < 3; k++) {
        const v = (src.data[s + k] * sa + (dst.data[t + k] * da * (255 - sa)) / 255) / oa;
        dst.data[t + k] = Math.round(v);
      }
      dst.data[t + 3] = Math.round(oa);
    }
  }
}

/** The w x h block of src at (x, y), as an image of its own. */
export function crop(src, x, y, w, h) {
  const out = createImage(w, h);
  blit(out, src, x, y, w, h, 0, 0, { replace: true });
  return out;
}

/**
 * src scaled down to w x h, still pixel art (town-ryd.7: the loaf on the bakery's sign). Each new
 * pixel is the average of the box of src it covers, colours weighted by their alpha; the average is
 * then snapped to the nearest of src's own opaque colours, and drawn only if at least half of the
 * box is covered, so no new colour and no soft edge appears.
 */
export function shrink(src, w, h) {
  const colours = new Map();
  for (let o = 0; o < src.data.length; o += 4) {
    const c = [...src.data.subarray(o, o + 3)];
    if (src.data[o + 3] === 255) colours.set(c.join(), c);
  }
  const out = createImage(w, h);
  const [bw, bh] = [src.width / w, src.height / h];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sum = [0, 0, 0];
      let covered = 0;
      for (let sy = Math.floor(y * bh); sy < Math.min(src.height, (y + 1) * bh); sy++) {
        for (let sx = Math.floor(x * bw); sx < Math.min(src.width, (x + 1) * bw); sx++) {
          const share = (Math.min(sx + 1, (x + 1) * bw) - Math.max(sx, x * bw)) * (Math.min(sy + 1, (y + 1) * bh) - Math.max(sy, y * bh));
          const o = (sy * src.width + sx) * 4;
          const a = (share * src.data[o + 3]) / 255;
          covered += a;
          for (let k = 0; k < 3; k++) sum[k] += src.data[o + k] * a;
        }
      }
      // A hair under half, so that rounding never drops a box that is exactly half covered.
      if (covered < (bw * bh) / 2 - 1e-9) continue;
      const off = (c) => c.reduce((d, v, k) => d + (v - sum[k] / covered) ** 2, 0);
      const best = [...colours.values()].reduce((a, b) => (off(b) < off(a) ? b : a));
      out.data.set([...best, 255], (y * w + x) * 4);
    }
  }
  return out;
}
