// Radiance .hdr (RGBE) reader + helpers used by the build-time asset pipeline.
import { readFileSync, writeFileSync } from 'node:fs';

export function readHDR(path) {
  const buf = readFileSync(path);
  let pos = 0;
  const line = () => {
    let s = '';
    while (pos < buf.length && buf[pos] !== 0x0a) s += String.fromCharCode(buf[pos++]);
    pos++;
    return s;
  };
  const magic = line();
  if (!magic.startsWith('#?')) throw new Error('not an HDR file');
  let l;
  while ((l = line()) !== '') { /* header */ }
  const dims = line().split(' ');
  const height = parseInt(dims[1], 10), width = parseInt(dims[3], 10);
  const data = new Float32Array(width * height * 3);
  const scan = new Uint8Array(width * 4);
  for (let y = 0; y < height; y++) {
    if (buf[pos] === 2 && buf[pos + 1] === 2 && ((buf[pos + 2] << 8) | buf[pos + 3]) === width) {
      pos += 4;
      for (let c = 0; c < 4; c++) {
        let x = 0;
        while (x < width) {
          let count = buf[pos++];
          if (count > 128) {
            count -= 128;
            const v = buf[pos++];
            for (let i = 0; i < count; i++) scan[(x++) * 4 + c] = v;
          } else {
            for (let i = 0; i < count; i++) scan[(x++) * 4 + c] = buf[pos++];
          }
        }
      }
    } else {
      for (let x = 0; x < width; x++) for (let c = 0; c < 4; c++) scan[x * 4 + c] = buf[pos++];
    }
    for (let x = 0; x < width; x++) {
      const e = scan[x * 4 + 3];
      const f = e ? Math.pow(2, e - 136) : 0;
      const o = (y * width + x) * 3;
      data[o] = scan[x * 4] * f;
      data[o + 1] = scan[x * 4 + 1] * f;
      data[o + 2] = scan[x * 4 + 2] * f;
    }
  }
  return { width, height, data };
}

/** Equirect pixel -> direction (three.js convention: u=0.5 looks at -Z... matches EquirectangularReflectionMapping). */
export function pixelDir(x, y, w, h) {
  const u = (x + 0.5) / w, v = (y + 0.5) / h;
  const phi = (u - 0.5) * 2 * Math.PI; // longitude
  const theta = (0.5 - v) * Math.PI; // latitude
  // three's equirect: dir = (−sin? ) — use the same formula as three's equirectUv inverse:
  // uv.x = atan(dir.z, dir.x) * (1/2π) + 0.5 ; uv.y = asin(dir.y) / π + 0.5 (with flipY)
  const ang = (u - 0.5) * 2 * Math.PI;
  return [Math.cos(ang) * Math.cos(theta), Math.sin(theta), Math.sin(ang) * Math.cos(theta), phi];
}

/** Find the sun: brightest smoothed region in the upper hemisphere. */
export function findSun(img) {
  const { width: w, height: h, data } = img;
  let best = -1, bx = 0, by = 0;
  const step = Math.max(1, Math.floor(w / 512));
  for (let y = 0; y < h / 2; y += step) {
    for (let x = 0; x < w; x += step) {
      const o = (y * w + x) * 3;
      const lum = 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
      if (lum > best) { best = lum; bx = x; by = y; }
    }
  }
  const d = pixelDir(bx, by, w, h);
  // sun colour: average around the peak
  let r = 0, g = 0, b = 0, n = 0;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const x = (bx + dx + w) % w, y = Math.min(h - 1, Math.max(0, by + dy));
    const o = (y * w + x) * 3;
    r += data[o]; g += data[o + 1]; b += data[o + 2]; n++;
  }
  return { dir: [d[0], d[1], d[2]], peak: best, color: [r / n, g / n, b / n], px: [bx, by] };
}

/** Write a binary PPM (8-bit) — converted to JPG with PIL afterwards. */
export function writePPM(path, w, h, rgb8) {
  const header = Buffer.from(`P6\n${w} ${h}\n255\n`, 'ascii');
  writeFileSync(path, Buffer.concat([header, Buffer.from(rgb8.buffer, rgb8.byteOffset, rgb8.byteLength)]));
}

/** Resample equirect (bilinear) into a w×h crop covering latitudes [latTop, latBottom] (degrees). */
export function encodeSky(img, outW, latTop, latBottom, scale, k) {
  const { width: w, height: h, data } = img;
  const outH = Math.round((outW / 2) * ((latTop - latBottom) / 180));
  const out = new Uint8Array(outW * outH * 3);
  for (let y = 0; y < outH; y++) {
    const lat = latTop - ((y + 0.5) / outH) * (latTop - latBottom);
    const sy = ((90 - lat) / 180) * h - 0.5;
    const y0 = Math.max(0, Math.min(h - 1, Math.floor(sy))), y1 = Math.min(h - 1, y0 + 1), fy = sy - Math.floor(sy);
    for (let x = 0; x < outW; x++) {
      const sx = ((x + 0.5) / outW) * w - 0.5;
      const x0 = ((Math.floor(sx) % w) + w) % w, x1 = (x0 + 1) % w, fx = sx - Math.floor(sx);
      for (let c = 0; c < 3; c++) {
        const a = data[(y0 * w + x0) * 3 + c], b = data[(y0 * w + x1) * 3 + c];
        const cc = data[(y1 * w + x0) * 3 + c], d = data[(y1 * w + x1) * 3 + c];
        const v = ((a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy) * scale;
        // reversible compression: y = x/(x+k), stored with sRGB-like gamma for precision in darks
        const e = Math.min(0.985, v / (v + k));
        out[(y * outW + x) * 3 + c] = Math.round(Math.pow(e, 1 / 2.2) * 255);
      }
    }
  }
  return { w: outW, h: outH, data: out };
}
