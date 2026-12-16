// Reads data/art/manifest.json and works out atlas indices and sprite-sheet layouts.
// Pure layout arithmetic: needs no pack and no pixels, so tools/map/generate.mjs can use it.
import fs from 'node:fs';
import crypto from 'node:crypto';

export const ROOT = new URL('../../', import.meta.url);
export const MANIFEST_PATH = new URL('data/art/manifest.json', ROOT);
export const TABLES_PATH = new URL('data/art/tables.json', ROOT);

/**
 * Hash of the manifest parts data/art/tables.json depends on (tile size, sources, composites,
 * groups). Comments ("_" keys), whitespace and the sprite sheets do not count.
 */
export function manifestHash(manifest) {
  const strip = (v) =>
    Array.isArray(v)
      ? v.map(strip)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith('_')).map(([k, x]) => [k, strip(x)]))
        : v;
  const { tileSize, sources, composites, groups } = manifest;
  const text = JSON.stringify(strip({ tileSize, sources, composites, groups }));
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
}

export function loadManifest() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  return { manifest, ...layout(manifest) };
}

export function layout(manifest) {
  const cols = manifest.atlasColumns;
  const groups = new Map();
  const tiles = []; // atlas index -> { group, src, col, row } (src null for the empty tile)
  for (const g of manifest.groups) {
    if (groups.has(g.name)) throw new Error(`manifest: group ${g.name} appears twice`);
    const base = tiles.length;
    groups.set(g.name, { ...g, base });
    for (let r = 0; r < g.h; r++) {
      for (let c = 0; c < g.w; c++) {
        tiles.push(g.empty ? { group: g.name, src: null } : { group: g.name, src: g.src, col: g.col + c, row: g.row + r });
      }
    }
  }
  if (!manifest.groups[0]?.empty) throw new Error('manifest: the first group must be the empty tile (atlas index 0)');
  const atlasRows = Math.ceil(tiles.length / cols);
  /** Atlas index of the tile at (c, r) inside a group, counted from the group's top-left. */
  const index = (name, c = 0, r = 0) => {
    const g = groups.get(name);
    if (!g) throw new Error(`manifest: no group ${name}`);
    if (c < 0 || r < 0 || c >= g.w || r >= g.h) throw new Error(`manifest: ${name} has no tile (${c}, ${r})`);
    return g.base + r * g.w + c;
  };
  const T = manifest.tileSize;
  return {
    groups,
    tiles,
    index,
    atlas: { cols, rows: atlasRows, pxw: cols * T, pxh: atlasRows * T },
    sheets: sheetLayouts(manifest),
  };
}

/**
 * Each sprite sheet packs its frames in one row; returns frame rects and the animation lists.
 * key: the manifest section, 'sheets' (placed by the map) or 'uiSheets' (the frontend's own).
 * A sheet with `variants` (name -> colour swaps) holds its frames once per variant, in order, and
 * each animation once per variant, named <variant>_<animation>.
 */
export function sheetLayouts(manifest, key = 'sheets') {
  const out = {};
  for (const [name, sheet] of Object.entries(manifest[key] || {})) {
    const variants = sheet.variants ? Object.entries(sheet.variants).filter(([k]) => !k.startsWith('_')) : null;
    const s = variants
      ? {
          ...sheet,
          frames: variants.flatMap(([, recolour]) => sheet.frames.map((f) => ({ ...f, recolour }))),
          animations: Object.fromEntries(
            variants.flatMap(([variant], v) =>
              Object.entries(sheet.animations).map(([anim, seq]) => [
                `${variant}_${anim}`,
                seq.map((i) => i + v * sheet.frames.length),
              ]),
            ),
          ),
        }
      : sheet;
    const frames = s.frames.map((f, i) => ({ ...f, name: `${name}-${i}`, ox: i * s.w, oy: 0 }));
    const animations = {};
    for (const [anim, seq] of Object.entries(s.animations)) {
      for (const i of seq) if (!frames[i]) throw new Error(`manifest: sheet ${name} animation ${anim} has no frame ${i}`);
      const phases = s.phases && seq.length > 1 ? s.phases : 1;
      for (let p = 0; p < phases; p++) {
        const shift = Math.round((p * seq.length) / phases);
        const rotated = seq.slice(shift).concat(seq.slice(0, shift));
        animations[phases > 1 ? `${anim}_${p}` : anim] = rotated.map((i) => frames[i].name);
      }
      if (s.phases && phases === 1) {
        // Still trees keep the same naming scheme, so callers can always pick `${anim}_${phase}`.
        for (let p = 0; p < s.phases; p++) animations[`${anim}_${p}`] = seq.map((i) => frames[i].name);
        delete animations[anim];
      }
    }
    out[name] = { name, w: s.w, h: s.h, frames, animations, pxw: frames.length * s.w, pxh: s.h };
  }
  return out;
}

/** The Pixi spritesheet JSON for a sheet (same shape as data/animations/*.json). */
export function pixiSheetJson(sheet) {
  const frames = {};
  for (const f of sheet.frames) {
    frames[`${f.name}.png`] = {
      frame: { x: f.ox, y: f.oy, w: sheet.w, h: sheet.h },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: sheet.w, h: sheet.h },
      sourceSize: { w: sheet.w, h: sheet.h },
    };
  }
  const animations = {};
  for (const [a, names] of Object.entries(sheet.animations)) animations[a] = names.map((n) => `${n}.png`);
  return {
    frames,
    animations,
    meta: {
      image: `/ai-town/assets/tiny/${sheet.name}.png`,
      format: 'RGBA8888',
      size: { w: sheet.pxw, h: sheet.pxh },
      scale: '1',
    },
  };
}
