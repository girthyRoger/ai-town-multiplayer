// The layout of a character's sprite sheet (one per look), shared by npm run art (which needs the
// art pack) and npm run art:characters (which writes only the frame rects, and needs no pack).
//
// Rows: each directed kind (KINDS below) the manifest has frames of has a row per direction (down, up, right, left;
// left = right mirrored); then one row per pose, which has one direction only (sleep: the head and
// hands over a bed's blanket, head towards the top). A new kind or pose is one name here and its
// frame count and files in data/art/manifest.json ("characters"). A kind in `characters.big` has bigger frames,
// with the character in the middle.
export const DIRS = ['down', 'up', 'right', 'left'];
export const KINDS = ['walk', 'idle', 'dead', 'carry', 'carrywalk', 'lift', 'hoe', 'sickle', 'sit', 'fish', 'axe', 'cast', 'reel', 'catch', 'water', 'pickaxe', 'hammer'];
export const POSES = ['sleep'];
// No row is wider: a kind with many big frames goes on below, so the sheets stay small.
const ROW = 320;

export function characterLayout(manifest) {
  const C = manifest.characters;
  const S = C.size;
  const count = Object.fromEntries([...KINDS, ...POSES].map((k) => [k, C[`${k}Frames`] ?? 0]));
  // A kind without frames in the manifest yet has no rows; the page then draws the character standing.
  const kinds = KINDS.filter((k) => count[k] > 0);
  const size = (kind) => C.big?.[kind] ?? S;
  const frames = [];
  let y = 0;
  kinds.forEach((kind) => {
    const s = size(kind);
    const across = Math.floor(ROW / s);
    DIRS.forEach((dir) => {
      for (let i = 0; i < count[kind]; i++) {
        const anim = kind === 'walk' ? dir : `${kind}_${dir}`;
        frames.push({ kind, dir, i, anim, name: `${anim}${i}`, x: (i % across) * s, y: y + Math.floor(i / across) * s, s });
      }
      y += Math.ceil(count[kind] / across) * s;
    });
  });
  POSES.forEach((kind) => {
    for (let i = 0; i < count[kind]; i++) frames.push({ kind, dir: null, i, anim: kind, name: `${kind}${i}`, x: i * S, y, s: S });
    y += S;
  });
  return { S, count, kinds: [...kinds, ...POSES], frames, pxw: Math.max(...frames.map((f) => f.x + f.s)), pxh: y };
}

/**
 * The pack files one kind of a look is drawn from, in order, each with the size of its frames and where frame i
 * (facing dir, or a pose's one direction when dir is null) sits in it as [column, row]. Premade looks have one
 * file per kind, a row per direction; modular looks one file per layer, a block of frames per
 * direction. `modular.renames[kind]` names a layer differently for that kind, and
 * `modular.without[kind]` lists the layers (by the start of their path) that kind has no art for,
 * and `modular.with[kind]` the layers drawn last for that kind alone (a tool). `characters.held[kind]` is a tool of our
 * own for every look, laid out as a modular layer is and drawn last, or first (behind) in the directions
 * it lists in `behind`. A premade look's `inLayers[kind]` draws it from the modular layers it is made of (`swap`: colours
 * for others), for a kind whose premade file has the wrong tool drawn in. An entry with `dirs` is for those directions only. Some premade files
 * have bigger frames with the character in the middle (`premade.frame[kind]`; for a layer, `modular.frame[layer]`), some have the
 * directions side by side instead of below each other (`premade.across`), and a look can name a file
 * of its own (`files[kind]`).
 */
export function characterFiles(manifest, look, kind) {
  const C = manifest.characters;
  const { count } = characterLayout(manifest);
  const inBlocks = (dir, i) => [(dir ? C.modular.blocks[dir] * count[kind] : 0) + i, 0];
  const tool = C.held?.[kind];
  const held = (dirs) => (tool && dirs.length ? [{ rel: tool.file, size: C.size, at: inBlocks, dirs }] : []);
  const behind = held(DIRS.filter((d) => tool?.behind?.includes(d)));
  const inFront = held(DIRS.filter((d) => !tool?.behind?.includes(d)));
  const own = look.inLayers?.[kind];
  if (own) {
    const layers = own.map(({ layer, swap }) => ({ rel: C.modular[kind].replace('{layer}', layer), size: C.size, at: inBlocks, swap }));
    return [...behind, ...layers, ...inFront];
  }
  if (look.premade) {
    const rel = look.files?.[kind] ?? C.premade[kind].replace('{name}', look.premade);
    const across = C.premade.across?.includes(kind);
    const size = C.premade.frame?.[kind] ?? C.size;
    return [...behind, { rel, size, at: (dir, i) => (across ? [C.premade.rows[dir] * count[kind] + i, 0] : [i, dir ? C.premade.rows[dir] : 0]) }, ...inFront];
  }
  const renames = C.modular.renames?.[kind] ?? {};
  const without = C.modular.without?.[kind] ?? [];
  const layers = [...look.layers, ...(C.modular.with?.[kind] ?? [])]
    .filter((l) => !without.some((start) => l.startsWith(start)))
    .map((l) => ({
      rel: C.modular[kind].replace('{layer}', renames[l] ?? l),
      size: C.modular.frame?.[l] ?? C.size,
      at: inBlocks,
    }));
  return [...behind, ...layers, ...inFront];
}

/** data/spritesheets/<look>.ts: frame rects only, never pixels. */
export function characterTs(manifest, name, look) {
  const { frames } = characterLayout(manifest);
  const what = look.premade ? `the pack's premade ${look.premade}` : `modular layers ${look.layers.join(', ')}`;
  const anims = {};
  for (const f of frames) (anims[f.anim] ||= []).push(f.name);
  const lines = [
    '// Generated by npm run art (tools/art/build.mjs) from data/art/manifest.json: frame rects only.',
    `// Look ${name}: ${what}.`,
    `// The image, public/assets/tiny/characters/${name}.png, is built from the licensed pack and not committed.`,
    "import { SpritesheetData } from './types';",
    '',
    'export const data: SpritesheetData = {',
    '  frames: {',
    ...frames.map(
      (f) =>
        `    ${f.name}: { frame: { x: ${f.x}, y: ${f.y}, w: ${f.s}, h: ${f.s} }, sourceSize: { w: ${f.s}, h: ${f.s} }, spriteSourceSize: { x: 0, y: 0 } },`,
    ),
    '  },',
    "  meta: { scale: '1' },",
    '  animations: {',
    ...Object.entries(anims).map(([a, names]) => `    ${a}: [${names.map((n) => `'${n}'`).join(', ')}],`),
    '  },',
    '};',
    '',
  ];
  return lines.join('\n');
}
