#!/usr/bin/env node
// Build-time asset pipeline: downloads CC0 assets from Poly Haven and ambientCG, converts them to
// the compact runtime formats, and records sources/licences in assets/manifest.json.
//   node tools/fetch-assets.mjs            (fetch everything missing)
//   node tools/fetch-assets.mjs <id> ...   (only these)
// Never runs at game runtime.

import { existsSync, mkdirSync, writeFileSync, readFileSync, rmSync, readdirSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readHDR, findSun, writePPM, encodeSky } from './hdr.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'public', 'assets');
const CACHE = join(ROOT, '.asset-cache');
mkdirSync(CACHE, { recursive: true });

// ---------------------------------------------------------------------------------------------
// Declarations

/** HDRIs: id -> options. bg = width of the encoded sky background. */
export const HDRIS = {
  table_mountain_1_puresky: { bg: 6144, src: '8k' },
  qwantani_sunrise_puresky: { bg: 6144, src: '8k' },
  qwantani_late_afternoon_puresky: { bg: 6144, src: '8k' },
  kloofendal_48d_partly_cloudy_puresky: { bg: 6144, src: '8k' },
  kloppenheim_07_puresky: { bg: 4096, src: '4k' },
  qwantani_night_puresky: { bg: 6144, src: '8k' },
  qwantani_dusk_2_puresky: { bg: 6144, src: '8k' },
  wasteland_clouds_puresky: { bg: 4096, src: '4k' },
};

/** Textures: id -> { src: 'ph'|'acg', res } — output color.jpg, normal.jpg, orm.jpg. */
export const TEXTURES = {
  Travertine009: { src: 'acg', res: '2K' },
  Travertine013: { src: 'acg', res: '2K' },
  Marble012: { src: 'acg', res: '2K' },
  Marble016: { src: 'acg', res: '2K' },
  Metal048A: { src: 'acg', res: '2K' },
  Metal048B: { src: 'acg', res: '2K' },
  Metal034: { src: 'acg', res: '2K' },
  Onyx015: { src: 'acg', res: '2K' },
  Ice002: { src: 'acg', res: '2K' },
  white_sandstone_blocks_02: { src: 'ph', res: '2k' },
  red_sandstone_wall: { src: 'ph', res: '2k' },
  sandstone_cracks: { src: 'ph', res: '2k' },
  rock_face_03: { src: 'ph', res: '2k' },
  volcanic_rock_tiles: { src: 'ph', res: '2k' },
  walnut_veneer: { src: 'ph', res: '2k' },
  mossy_rock: { src: 'ph', res: '2k' },
  forest_ground_04: { src: 'ph', res: '2k' },
  grass_path_2: { src: 'ph', res: '2k' },
  slate_floor: { src: 'ph', res: '2k' },
  cliff_side: { src: 'ph', res: '2k' },
  rubber_tiles: { src: 'ph', res: '1k' },
};

/** glTF models from Poly Haven (1k textures). */
export const MODELS = {
  boulder_01: {},
  rock_07: {},
  rock_09: {},
  namaqualand_boulder_02: {},
  namaqualand_cliff_02: {},
  fern_02: {},
};

// ---------------------------------------------------------------------------------------------

const manifestPath = join(ASSETS, 'manifest.json');
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : { hdris: {}, textures: {}, models: {} };

async function fetchJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

async function download(url, path) {
  if (existsSync(path)) return path;
  const host = new URL(url).hostname;
  if (!['api.polyhaven.com', 'dl.polyhaven.org', 'ambientcg.com', 'acg-download.struffelproductions.com'].includes(host)) {
    throw new Error(`refusing to download from ${host}`);
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  writeFileSync(path + '.part', buf);
  renameSync(path + '.part', path);
  return path;
}

function pil(script, ...args) {
  execFileSync('python3', ['-I', '-c', script, ...args], { stdio: 'inherit' });
}

const PIL_JPG = `
import sys
from PIL import Image
src, dst, q = sys.argv[1], sys.argv[2], int(sys.argv[3])
im = Image.open(src).convert('RGB')
im.save(dst, quality=q, optimize=True, progressive=True)
`;

const PIL_TEX = `
import sys
from PIL import Image
color, normal, rough, ao, metal, out, size = sys.argv[1:8]
size = int(size)
def load(p, mode, fill=None):
    if p == '-':
        return Image.new(mode, (size, size), fill)
    im = Image.open(p)
    if mode == 'L': im = im.convert('L')
    else: im = im.convert('RGB')
    if im.size != (size, size): im = im.resize((size, size), Image.LANCZOS)
    return im
load(color, 'RGB').save(out + '/color.jpg', quality=90, optimize=True)
load(normal, 'RGB').save(out + '/normal.jpg', quality=92, optimize=True)
r = load(ao, 'L', 255); g = load(rough, 'L', 160); b = load(metal, 'L', 0)
Image.merge('RGB', (r, g, b)).save(out + '/orm.jpg', quality=90, optimize=True)
`;

async function doHDRI(id, opt) {
  const out = join(ASSETS, 'hdri', id);
  if (existsSync(join(out, 'sky.jpg')) && manifest.hdris[id]) return;
  mkdirSync(out, { recursive: true });
  const files = await fetchJSON(`https://api.polyhaven.com/files/${id}`);
  const big = await download(files.hdri[opt.src].hdr.url, join(CACHE, `${id}_${opt.src}.hdr`));
  const small = await download(files.hdri['1k'].hdr.url, join(out, 'env.hdr'));
  void small;
  const img = readHDR(big);
  const sun = findSun(img);
  // normalise exposure so the sky's geometric-mean luminance (excluding the sun) ≈ 0.25
  let sum = 0, n = 0;
  for (let y = 0; y < img.height / 2; y += 4) for (let x = 0; x < img.width; x += 4) {
    const o = (y * img.width + x) * 3;
    const l = 0.2126 * img.data[o] + 0.7152 * img.data[o + 1] + 0.0722 * img.data[o + 2];
    if (l < sun.peak * 0.05) { sum += Math.log(l + 1e-5); n++; }
  }
  const geo = Math.exp(sum / n);
  const scale = 0.25 / geo;
  const k = 1.0;
  const enc = encodeSky(img, opt.bg, 90, -12, scale, k);
  const ppm = join(CACHE, `${id}_sky.ppm`);
  writePPM(ppm, enc.w, enc.h, enc.data);
  pil(PIL_JPG, ppm, join(out, 'sky.jpg'), '88');
  rmSync(ppm);
  manifest.hdris[id] = {
    source: `https://polyhaven.com/a/${id}`,
    license: 'CC0',
    files: ['env.hdr', 'sky.jpg'],
    sunDir: sun.dir,
    sunColor: sun.color.map((v) => v / Math.max(...sun.color)),
    sunPeak: sun.peak * scale,
    skyScale: scale,
    skyK: k,
    skyLatTop: 90,
    skyLatBottom: -12,
  };
  console.log('hdri', id, 'sun', sun.dir.map((v) => v.toFixed(3)).join(','));
}

function findFile(dir, re) {
  const f = readdirSync(dir).find((n) => re.test(n));
  return f ? join(dir, f) : '-';
}

async function doTexture(id, opt) {
  const out = join(ASSETS, 'textures', id);
  if (existsSync(join(out, 'orm.jpg')) && manifest.textures[id]) return;
  mkdirSync(out, { recursive: true });
  let size;
  if (opt.src === 'acg') {
    const zip = await download(`https://ambientcg.com/get?file=${id}_${opt.res}-JPG.zip`, join(CACHE, `${id}_${opt.res}.zip`));
    const dir = join(CACHE, `${id}_${opt.res}`);
    mkdirSync(dir, { recursive: true });
    execFileSync('unzip', ['-o', '-q', zip, '-d', dir]);
    size = opt.res === '1K' ? 1024 : 2048;
    pil(PIL_TEX, findFile(dir, /_Color\.jpg$/), findFile(dir, /_NormalGL\.jpg$/), findFile(dir, /_Roughness\.jpg$/),
      findFile(dir, /_AmbientOcclusion\.jpg$/), findFile(dir, /_Metalness\.jpg$/), out, String(size));
    manifest.textures[id] = { source: `https://ambientcg.com/view?id=${id}`, license: 'CC0', res: opt.res };
  } else {
    const files = await fetchJSON(`https://api.polyhaven.com/files/${id}`);
    const pick = (k) => files[k]?.[opt.res]?.jpg?.url ?? files[k]?.[opt.res]?.png?.url;
    const dir = join(CACHE, `${id}_${opt.res}`);
    mkdirSync(dir, { recursive: true });
    const get = async (k, name) => { const u = pick(k); return u ? download(u, join(dir, name + (u.endsWith('.png') ? '.png' : '.jpg'))) : '-'; };
    const color = await get('Diffuse', 'color');
    const normal = await get('nor_gl', 'normal');
    const arm = await get('arm', 'arm');
    size = opt.res === '1k' ? 1024 : 2048;
    if (arm !== '-') {
      // arm is already AO/Rough/Metal packed
      pil(PIL_TEX + `\nImage.open('${arm}').convert('RGB').resize((size,size)).save(out + '/orm.jpg', quality=90)`,
        color, normal, '-', '-', '-', out, String(size));
    } else {
      const rough = await get('Rough', 'rough');
      const ao = await get('AO', 'ao');
      pil(PIL_TEX, color, normal, rough, ao, '-', out, String(size));
    }
    manifest.textures[id] = { source: `https://polyhaven.com/a/${id}`, license: 'CC0', res: opt.res };
  }
  console.log('texture', id);
}

async function doModel(id) {
  const out = join(ASSETS, 'models', id);
  if (existsSync(join(out, `${id}.gltf`)) && manifest.models[id]) return;
  mkdirSync(out, { recursive: true });
  const files = await fetchJSON(`https://api.polyhaven.com/files/${id}`);
  const g = files.gltf['1k'].gltf;
  await download(g.url, join(out, `${id}.gltf`));
  for (const [rel, info] of Object.entries(g.include ?? {})) {
    const p = join(out, rel);
    mkdirSync(dirname(p), { recursive: true });
    await download(info.url, p);
  }
  manifest.models[id] = { source: `https://polyhaven.com/a/${id}`, license: 'CC0', res: '1k' };
  console.log('model', id);
}

const only = process.argv.slice(2);
const want = (id) => only.length === 0 || only.includes(id);
for (const [id, o] of Object.entries(HDRIS)) if (want(id)) await doHDRI(id, o);
for (const [id, o] of Object.entries(TEXTURES)) if (want(id)) await doTexture(id, o);
for (const id of Object.keys(MODELS)) if (want(id)) await doModel(id);
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log('manifest written');
