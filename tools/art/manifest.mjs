// Reads data/art/manifest.json and works out atlas indices and sprite-sheet layouts.
// Pure layout arithmetic: needs no pack and no pixels, so tools/map/generate.mjs can use it.
import fs from 'node:fs';
import crypto from 'node:crypto';

export const ROOT = new URL('../../', import.meta.url);
export const MANIFEST_PATH = new URL('data/art/manifest.json', ROOT);
export const TABLES_PATH = new URL('data/art/tables.json', ROOT);
export const INTERIORS_PATH = new URL('data/map/interiors.json', ROOT);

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
  expandInteriors(manifest, loadInteriors());
  return { manifest, ...layout(manifest) };
}

/** data/map/interiors.json: the rooms inside buildings (town-4rn.4), each with the tiles that all of them share. */
export function loadInteriors() {
  const { tileSource, tiles, ...interiors } = JSON.parse(fs.readFileSync(INTERIORS_PATH, 'utf8'));
  for (const room of Object.values(interiors.layouts)) Object.assign(room, { tileSource, tiles });
  return interiors;
}

/**
 * A composite that names a room layout (`{ "interior": "houseRoom" }`) becomes that room drawn as
 * one image: its tiles cell by cell, then its sprites, as layers. So a room is defined once, in
 * data/map/interiors.json, and the hash of the manifest covers it. A cell of the image is empty
 * exactly when its tile has no art (`interiorEmptyCells`): every other cell has a whole tile.
 */
export function expandInteriors(manifest, interiors) {
  const T = manifest.tileSize;
  for (const [name, c] of Object.entries(manifest.composites || {})) {
    if (!c.interior) continue;
    const room = interiors.layouts[c.interior];
    if (!room) throw new Error(`manifest: composite ${name} names the room ${c.interior}, which data/map/interiors.json does not have`);
    const layers = [];
    room.rows.forEach((row, y) => {
      if (row.length !== room.rows[0].length) throw new Error(`interiors: ${c.interior} row ${y} has ${row.length} cells`);
      [...row].forEach((ch, x) => {
        const t = room.tiles[ch];
        if (!t) throw new Error(`interiors: ${c.interior} has no tile "${ch}"`);
        if (t.tile) layers.push({ src: room.tileSource, x: t.tile[0] * T, y: t.tile[1] * T, w: T, h: T, at: [x * T, y * T] });
        for (const l of t.layers || []) layers.push({ src: room.tileSource, x: l.x, y: l.y, w: l.w, h: l.h, at: [x * T + l.at[0], y * T + l.at[1]] });
      });
    });
    for (const s of room.sprites || []) layers.push({ src: s.src, x: s.x, y: s.y, w: s.w, h: s.h, at: s.at });
    manifest.composites[name] = { w: room.rows[0].length * T, h: room.rows.length * T, layers };
  }
  return manifest;
}

/** The cells of a room layout with no art, as [x, y]: drawn as the void around the room. */
export function interiorEmptyCells(room) {
  const out = [];
  room.rows.forEach((row, y) => [...row].forEach((ch, x) => {
    const t = room.tiles[ch];
    if (!t.tile && !(t.layers || []).length) out.push([x, y]);
  }));
  return out;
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
