// Generates the town map (data/town-map.js) and its sprite-sheet descriptions
// (data/animations/tiny-*.json) from the committed design. Needs no art pack: it uses only
// data/map/design.txt, data/map/objects.json, data/art/manifest.json and data/art/tables.json.
//
// Usage: npm run map            (writes the files)
//        npm run map -- --check (writes nothing; exits 1 if a generated file is out of date)
//
// Ported from the reference renderer that produced the agreed look (render.py, Tiny Farm RPG
// summer art). Random variant choices use a seeded PRNG, so output is stable run to run.
//
// Design cells (x = column, y = line): . grass  : dirt path  = paved road  ~ water
//   ^ raised ground (cliff plateau top)  T forest  * flowers  b bush
//   t cleared wood: grass. Its trees are still chosen, and not drawn, so that the random sequence
//     (and the look of every other tree, flower and bush) is as it was before the wood was cleared.
// objects.json: x, y is an object's bottom-left cell; bridge spans x0..x1 by y0..y1; fishingspot lists the
// `cells` one stands on to fish, each [x, y].
//
// bg layers (bgtiles[layer][x][y], -1 = empty):
//   0 grass        every cell, a random full-grass tile
//   1 water        water cells, and land cells next to water (the shoreline is drawn over water)
//   2 shore        shoreline edge tiles on land next to water; rock face with foam on water
//                  cells under a plateau
//   3 path         dirt path (:) and paved road (=) edge tiles
//   4 cliff        plateau tops (^), and rock faces on land cells under a plateau's south edge
//   5 bridge       bridge rails and deck
//   6+ props       flowers, bushes, rocks, signs, barrels, houses, the bakery and mill bodies as tile
//                  stamps, drawn back to front by bottom row; one layer per overlap depth
// Animated sprites (pixel positions): trees (tiny-trees.json), mill sails (tiny-windmill.json),
// the waterfall (tiny-waterfall.json), listed back to front by bottom row.
//
// Collision (objmap, one layer: 0 = blocked, drawn as the transparent tile; -1 = walkable):
//   blocked: water (~) except under the bridge; plateau tops (^) and the rock-face cells right
//   below a plateau; bushes (see below); houses and windmill bodies wherever they are drawn
//   (see below); the bottom row of barrels; rocks; signs; all 4x4 cells of the waterfall. Within
//   an object's blocking rows only cells its art covers are blocked (a fully transparent stamp
//   tile stays walkable).
//   Houses and the bakery block their whole drawn footprint, roof included: every cell of the
//   stamp (5x7 for Houses/10.png, 5x6 for the bakery) that has art. Players are drawn above the
//   map, so a walkable roof would show them standing on it. A house's empty cells (the top
//   corners, and the bottom row either side of the doorstep) stay walkable. A windmill blocks its body: the tower's cells,
//   roof to door (every cell of the mill body stamp with art, 3x5). The sails are a separate
//   sprite, and cells only the sails cover stay walkable.
//   Trees block by what is drawn, not by the forest cells (T) of the design: each 2x3 tree
//   blocks its bottom two rows (trunk and lower canopy, 2x2 cells), wherever they fall; its top
//   canopy row stays walkable (players pass behind the treetops). A forest cell with no tree
//   trunk or lower canopy over it looks like grass and is walkable. In a dense wood the trees'
//   bottom rows tile every cell (trees stand on every other row), so woods stay solid.
//   Each tree is also a thing (`things`, kind tree, town-8lk.2): its cells are those it alone blocks,
//   which are open ground while it is felled (convex/aiTown/trees.ts).
//   Bushes likewise block by what is drawn, not by the bush cells (b) of the design: a 3x2 bush
//   stands on a bush cell at every third column of every other row, never over a path, road,
//   water or bridge cell (shifted left one or two columns when that keeps it clear, else left
//   out). It blocks both of its rows wherever they fall: the same two-row band a tree blocks
//   (trunk and lower canopy), and a bush is low, with no top for players to pass behind. A bush
//   cell with no bush art over it looks like grass and is walkable.
//   walkable: grass, paths, roads, flowers, the bridge, bare forest and bush cells, treetops.
//   Rooms (town-4rn.4): a building in objects.json with "inside" has a room, laid out in
//   data/map/interiors.json and placed in a strip east of the town on the same grid (see that
//   file). In the strip only a room's walkable tiles are walkable, less its furniture and beds.
//   The town's own cells are x < the design's width; `areas` lists each room's cells, and its
//   doors are things: one on the building's doorstep leading in, one at the room's way out.
//   tools/tile-classes (npm run tile-classes) mirrors these rules in the tile classes: the tree
//   sprite's walk footprint and which stamp rows block (all bush rows); keep the two in step.
import fs from 'node:fs';
import { ROOT, TABLES_PATH, loadInteriors, loadManifest, manifestHash, pixiSheetJson } from '../art/manifest.mjs';

const CHECK = process.argv.includes('--check');
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');

// ---- inputs ----
const rows = read('data/map/design.txt').split(/\r?\n/).map((r) => r.trimEnd()).filter((r) => r.length);
const objects = JSON.parse(read('data/map/objects.json'));
const { manifest, index, atlas, sheets } = loadManifest();
const tables = JSON.parse(fs.readFileSync(TABLES_PATH, 'utf8'));
if (tables.manifestHash !== manifestHash(manifest)) {
  fail('data/art/tables.json was built from a different data/art/manifest.json: run npm run art (needs the pack).');
}
const H = rows.length;
const W = rows[0].length;
for (const [y, r] of rows.entries()) {
  if (r.length !== W) fail(`design.txt line ${y + 1} has ${r.length} cells, expected ${W}`);
  const bad = r.replace(/[.:=~^Tt*b]/g, '');
  if (bad) fail(`design.txt line ${y + 1}: unknown cell characters "${bad}"`);
}
const T = manifest.tileSize;

// ---- rooms: where each building's inside sits in the strip east of the town ----
// One below the other, then the next column (interiors.json): a room keeps its cells while the order
// in objects.json is kept and new buildings come after the old.
const interiors = loadInteriors();
const next = { x: W + interiors.gap, y: 0, w: 0 };
const rooms = objects
  .filter((o) => o.inside)
  .map((o) => {
    const room = interiors.layouts[o.inside];
    if (!room) fail(`objects.json: ${o.id} has the inside ${o.inside}, which data/map/interiors.json does not have`);
    if (!o.id || !o.name) fail(`objects.json: a ${o.kind} with an inside needs an id and a name`);
    const w = room.rows[0].length, h = room.rows.length;
    if (next.y + h > H) Object.assign(next, { x: next.x + next.w + interiors.gap, y: 0, w: 0 });
    const x0 = next.x, y0 = next.y;
    if (y0 + h > H) fail(`interiors.json: ${o.inside} is taller than the map`);
    next.y += interiors.spacing;
    next.w = Math.max(next.w, w);
    return { object: o, layout: o.inside, room, w, h, x0, y0 };
  });
// The whole grid: the town, then the strip.
const GW = Math.max(W, ...rooms.map((r) => r.x0 + r.w));
// The rooms of the buildings players put up are no part of the map: the game joins them to it as it runs
// (convex/aiTown/mapNow.ts), from data/rooms.js, in slots two high from here on. It is a fixed column, so that such a
// room keeps its cells whatever the map's own strip is.
const ROOMS_X = 120;
const SLOTS_HIGH = 2;
const layouts = Object.entries(interiors.layouts);
const SLOT = { w: Math.max(...layouts.map(([, l]) => l.rows[0].length)) + interiors.gap, h: interiors.spacing };
// No cell where someone can be may be this near one of another room, or of the town (ISOLATION in convex/aiTown/areas.ts).
const ISOLATION = 12;
if (GW + ISOLATION > ROOMS_X) fail(`the map is ${GW} cells wide, which is too near the rooms of players' buildings at ${ROOMS_X}`);
if (SLOT.h * SLOTS_HIGH > H) fail(`the map is ${H} cells high, too low for ${SLOTS_HIGH} rooms ${SLOT.h} apart`);
const transparent = new Set(tables.transparent);

// ---- helpers ----
// Edges continue past the border, as in the reference renderer.
const cell = (x, y) => rows[Math.min(Math.max(y, 0), H - 1)][Math.min(Math.max(x, 0), W - 1)];
const is = (chars) => (x, y) => chars.includes(cell(x, y));
const inMap = (x, y) => x >= 0 && y >= 0 && x < GW && y < H;

// mulberry32: small seeded PRNG.
let seed = 7;
function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const choice = (list) => list[Math.floor(random() * list.length)];

// 47-tile edge sets: pick the tile whose signature best matches the neighbours (weighted
// Hamming distance; corners count only when both adjoining sides are inside). A full set has a
// tile for each of the 47 neighbourhoods this can ask for, so every pick should match exactly;
// one that does not means the set's signatures in data/art/tables.json are wrong (a near miss
// draws edges or corners the neighbours do not have, e.g. stray water corners on grass), so the
// map fails to generate.
const WEIGHT = [1, 3, 1, 3, 5, 3, 1, 3, 1];
const inexact = [];
function blob(name) {
  const sigs = tables.blobs[name];
  if (!sigs) fail(`data/art/tables.json has no edge set ${name}`);
  return (inside, x, y) => {
    const n = (dx, dy) => inside(x + dx, y + dy);
    const N = n(0, -1), S = n(0, 1), Wv = n(-1, 0), E = n(1, 0);
    const want = [N && Wv && n(-1, -1), N, N && E && n(1, -1), Wv, true, E, S && Wv && n(-1, 1), S, S && E && n(1, 1)];
    const cost = (sig) => want.reduce((sum, w, i) => sum + (w !== (sig[i] === '1') ? WEIGHT[i] : 0), 0);
    const best = Math.min(...sigs.map((s) => cost(s[2])));
    if (best > 0) inexact.push(`${name} at (${x}, ${y}) wants ${want.map(Number).join('')}`);
    const [c, r] = choice(sigs.filter((s) => cost(s[2]) === best));
    return index(name, c, r);
  };
}
const dirt = blob('dirt');
const shore = blob('shore');
const cliff = blob('cliff');
const road = blob('road');
const fullGrass = tables.blobs.grass.filter((s) => !s[2].includes('0')).map(([c, r]) => index('grass', c, r));

// ---- terrain ----
const L = { grass: 0, water: 1, shore: 2, path: 3, cliff: 4, bridge: 5, props: 6 };
const layer = () => Array.from({ length: GW }, () => new Array(H).fill(-1));
const bg = Array.from({ length: L.props }, layer);
const water = is('~');
const raised = is('^');
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const ch = cell(x, y);
    bg[L.grass][x][y] = choice(fullGrass);
    if (ch === '~') {
      bg[L.water][x][y] = index('water');
      if (raised(x, y - 1)) {
        // Rock face dropping into water, with foam (row 4): 1 left end, 2-3 middle, 4 right end.
        const l = raised(x - 1, y - 1), r = raised(x + 1, y - 1);
        bg[L.shore][x][y] = index('faces', l && r ? 2 + (x % 2) : r ? 1 : l ? 4 : 2, 0);
      }
      continue;
    }
    let nearWater = false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) nearWater ||= water(x + dx, y + dy);
    if (nearWater) {
      bg[L.water][x][y] = index('water');
      bg[L.shore][x][y] = shore((a, b) => !water(a, b), x, y);
    }
    if (ch === ':') bg[L.path][x][y] = dirt(is(':'), x, y);
    if (ch === '=') bg[L.path][x][y] = road(is('='), x, y);
    if (ch === '^') bg[L.cliff][x][y] = cliff(raised, x, y);
    else if (raised(x, y - 1)) {
      // Rock face below a plateau's south edge, ending on grass (row 4):
      // 8 left end, 9 middle, 11 right end, 0 a face one tile wide.
      const l = raised(x - 1, y - 1), r = raised(x + 1, y - 1);
      bg[L.cliff][x][y] = index('faces', l && r ? 9 : r ? 8 : l ? 11 : 0, 0);
    }
  }
}

if (inexact.length) {
  fail(`${inexact.length} edge tile(s) have no exact match in data/art/tables.json (check the set's signatures):\n  ${inexact.slice(0, 10).join('\n  ')}`);
}

// ---- bridge: top rail on the first path row, bottom rail on the second; posts on the banks ----
const bridges = objects.filter((o) => o.kind === 'bridge');
for (const b of bridges) {
  for (let x = b.x0; x <= b.x1; x++) {
    const c = x === b.x0 ? 1 : x === b.x1 ? 4 : 2 + ((x - b.x0 + 1) % 2);
    bg[L.bridge][x][b.y0] = index('bridge', c - 1, 0);
    bg[L.bridge][x][b.y1] = index('bridge', c - 1, 2);
  }
}
const underBridge = (x, y) => bridges.some((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);

// ---- sprites ----
// Each: bottom row, x/top in cells, w/h in cells, and either a stamp (atlas group + its top-left
// tile inside the group) or an animated sprite.
const sprites = [];
const blocked = layer().map((col) => col.map(() => false));
const TREES = [
  { animation: 'pine' },
  { animation: 'maple' },
  { animation: 'maple2' },
];
const PHASES = manifest.sheets['tiny-trees'].phases || 1;
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const ch = cell(x, y);
    // Keep trees off paths and water: the 2x3 tree must not cover any.
    let clear = true;
    for (const dx of [0, 1]) for (const dy of [0, 1, 2]) if (':=~'.includes(cell(x + dx, y - dy))) clear = false;
    if ('Tt'.includes(ch) && clear && (x + (Math.floor(y / 2) % 2)) % 2 === 0 && y % 2 === 1 && cell(x + 1, y) === ch) {
      const t = choice(TREES);
      const phase = Math.floor(random() * PHASES);
      if (ch === 'T') sprites.push({ kind: 'tree', bottom: y, x, top: y - 2, w: 2, h: 3, block: 2, anim: { sheet: 'tiny-trees', animation: `${t.animation}_${phase}` } });
    }
    if (ch === '*') {
      sprites.push({ kind: 'flower', bottom: y, x, top: y, w: 1, h: 1, stamp: { group: 'flowers', c: choice([1, 2, 3, 5, 6, 7]) - 1, r: choice([0, 1]) } });
    }
    if (ch === 'b' && x % 3 === 0 && y % 2 === 1) {
      // Keep bushes off paths, water and the bridge: the 3x2 bush must not cover any. If it would, shift
      // it left one, then two columns (it still covers this cell); if neither is clear, no bush here.
      // The variant is chosen either way, so the random sequence (and every later choice) is unchanged.
      const stamp = { group: 'bushes', c: choice([0, 3]), r: choice([0, 2, 4]) };
      // The plain green bush is the bare berry bush (town-3xm.2), so scenery never uses it: it becomes
      // the plain teal one. Remapped after both choices, so the random sequence is unchanged.
      if (stamp.c === 3 && stamp.r === 0) stamp.c = 0;
      const clearAt = (bx) => [0, 1, 2].every((dx) => [0, 1].every((dy) => !':=~'.includes(cell(bx + dx, y - dy)) && !underBridge(bx + dx, y - dy)));
      const bx = [x, x - 1, x - 2].find((c) => c >= 0 && clearAt(c));
      if (bx !== undefined) sprites.push({ kind: 'bush', bottom: y, x: bx, top: y - 1, w: 3, h: 2, block: 2, stamp });
    }
  }
}
// Objects: art (stamp and/or animation), size in cells, and how many bottom rows block (only the
// stamp's cells with art block: a house and a mill body block all their rows, so all their art).
const KINDS = {
  // door: the stamp's columns with the door, in its bottom row (the doorstep). The way out leads to
  // the cell in front of the first, which holds most of the bakery's door (town-ryd.7).
  house10: () => ({ w: 5, h: 7, block: 7, door: [3], stamp: { group: 'house10', c: 0, r: 0 } }),
  bakery: () => ({ w: 5, h: 6, block: 6, door: [1, 2], stamp: { group: 'bakery', c: 0, r: 0 } }),
  windmill: () => ({ w: 5, h: 7, block: 7, stamp: { group: 'millBody', c: 0, r: 0 }, anim: { sheet: 'tiny-windmill', animation: 'sails', dy: 6, w: 80, h: 80 } }),
  waterfall: () => ({ w: 4, h: 4, block: 4, anim: { sheet: 'tiny-waterfall', animation: 'fall' } }),
  rock: () => ({ w: 1, h: 1, block: 1, stamp: { group: 'rocks', c: choice([0, 1]), r: 0 } }),
  barrel: () => ({ w: 2, h: 2, block: 1, stamp: { group: 'barrels', c: choice([0, 2, 4]), r: 0 } }),
  sign: () => ({ w: 1, h: 1, block: 1, stamp: { group: 'sign', c: 0, r: 0 } }),
  // The stand and the board (town-3fb.9) block their bottom row only; the page draws the rows above it
  // over whoever stands behind (src/components/Market.tsx).
  stand: () => ({ w: 3, h: 3, block: 1, stamp: { group: 'stand', c: 0, r: 0 } }),
  board: () => ({ w: 2, h: 2, block: 1, stamp: { group: 'board', c: 0, r: 0 } }),
  // A berry bush (town-3xm.2) is drawn bare (the plain green bush); the page draws its berries over it
  // while it has some. It is a thing in the world (exported as `things`), not scenery.
  berrybush: () => ({ w: 3, h: 2, block: 2, stamp: { group: 'bushes', c: 3, r: 0 } }),
  // The fire pit (town-8lk.3): one tile, with nothing stamped on it. The page draws it, lit or out (src/components/Campfire.tsx).
  firepit: () => ({ w: 1, h: 1, block: 1 }),
};
const firepits = objects.filter((o) => o.kind === 'firepit');
if (firepits.length > 1) fail(`objects.json: there is one firepit at most, not ${firepits.length}`);
for (const o of objects) {
  // A fishing spot (town-8lk.1) is ground: nothing is stamped there, and it blocks nothing.
  if (o.kind === 'bridge' || o.kind === 'fishingspot') continue;
  const make = KINDS[o.kind];
  if (!make) fail(`objects.json: unknown kind ${o.kind}`);
  const k = make();
  sprites.push({ kind: o.kind, bottom: o.y, x: o.x, top: o.y - k.h + 1, w: k.w, h: k.h, stamp: k.stamp, anim: k.anim, block: k.block, door: k.door });
}
// No flower under a building with a door (the meadow has one where the bakery stands, town-ryd.7). It is
// dropped here, not in design.txt, so the random sequence (and every other choice) is unchanged.
// Nor under the fire pit.
const built = sprites.filter((s) => s.door || s.kind === 'firepit');
for (let i = sprites.length - 1; i >= 0; i--) {
  const f = sprites[i];
  if (f.kind === 'flower' && built.some((b) => f.x >= b.x && f.x < b.x + b.w && f.bottom >= b.top && f.bottom <= b.bottom)) sprites.splice(i, 1);
}
// A room is one stamp: its image is a group named after its layout.
for (const r of rooms) {
  sprites.push({ kind: 'interior', bottom: r.y0 + r.h - 1, x: r.x0, top: r.y0, w: r.w, h: r.h, stamp: { group: r.layout, c: 0, r: 0 } });
}
sprites.sort((a, b) => a.bottom - b.bottom); // stable: ties keep scan order, then objects

// Stamps into per-cell stacks (back to front), then one bg layer per stack depth.
const stacks = layer().map((col) => col.map(() => []));
const stampTile = (s, c, r) => index(s.stamp.group, s.stamp.c + c, s.stamp.r + r);
for (const s of sprites) {
  if (!s.stamp) continue;
  for (let r = 0; r < s.h; r++) {
    for (let c = 0; c < s.w; c++) {
      const t = stampTile(s, c, r);
      if (transparent.has(t) || !inMap(s.x + c, s.top + r)) continue;
      stacks[s.x + c][s.top + r].push(t);
    }
  }
}
const PROPS = bg.length; // the first layer of stamps
const depth = Math.max(0, ...stacks.flat().map((st) => st.length));
for (let d = 0; d < depth; d++) {
  const l = layer();
  for (let x = 0; x < GW; x++) for (let y = 0; y < H; y++) if (stacks[x][y][d] !== undefined) l[x][y] = stacks[x][y][d];
  bg.push(l);
}

// Animated sprites, back to front.
const animatedsprites = [];
for (const s of sprites) {
  if (!s.anim) continue;
  const sheet = sheets[s.anim.sheet];
  if (!sheet.animations[s.anim.animation]) fail(`sheet ${s.anim.sheet} has no animation ${s.anim.animation}`);
  animatedsprites.push({
    x: s.x * T + (s.anim.dx || 0),
    y: s.top * T + (s.anim.dy || 0),
    w: sheet.w,
    h: sheet.h,
    layer: 1,
    sheet: `${s.anim.sheet}.json`,
    animation: s.anim.animation,
  });
}

// ---- collision ----
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const ch = cell(x, y);
    if (ch === '~' && !underBridge(x, y)) blocked[x][y] = true;
    if (ch === '^') blocked[x][y] = true;
    if (ch !== '^' && raised(x, y - 1) && y > 0) blocked[x][y] = true; // rock face below a plateau
  }
}
const isTree = (s) => s.kind === 'tree';
/** The cells of the map that a sprite blocks: its bottom rows, where a stamp has art. */
function footOf(s) {
  const cells = [];
  for (let r = s.h - (s.block || 0); r < s.h; r++) {
    for (let c = 0; c < s.w; c++) {
      const x = s.x + c, y = s.top + r;
      if (inMap(x, y) && !(s.stamp && transparent.has(stampTile(s, c, r)))) cells.push([x, y]);
    }
  }
  return cells;
}
const block = (cells) => cells.forEach(([x, y]) => (blocked[x][y] = true));
for (const s of sprites) if (!isTree(s) && s.kind !== 'firepit') block(footOf(s));
// Trees last (town-8lk.2): the cells of each that nothing else blocks are its own, and open once it is felled.
const trees = sprites.filter(isTree).map((s) => ({ x: s.x, y: s.bottom, cells: footOf(s).filter(([x, y]) => !blocked[x][y]) }));
for (const { cells } of trees) block(cells);
// The fire pit stands on ground that is open but for it.
for (const { x, y } of firepits) {
  if (!(x >= 0 && x < W && y >= 0 && y < H) || blocked[x][y]) fail(`objects.json: the firepit cell (${x}, ${y}) is no open ground`);
  block([[x, y]]);
}
// The furniture of a room that players use: its list in the layout, and the kind of thing it is.
const FURNITURE = { beds: 'bed', barrels: 'barrel', ovens: 'oven', draughtsTables: 'draughts table', chests: 'chest', bookshelves: 'bookshelf' };
// A room's own furniture: its layout's, and what this building alone has (`furniture` in
// objects.json, cells counted as the layout's), which the page draws over the shared room.
const furnitureOf = (r, list) => [...(r.room[list] || []), ...(r.object.furniture?.[list] || [])];
// The strip: blocked, except a room's walkable tiles without furniture on them.
for (let x = W; x < GW; x++) for (let y = 0; y < H; y++) blocked[x][y] = true;
for (const r of rooms) {
  const furniture = Object.keys(FURNITURE).flatMap((f) => furnitureOf(r, f).flat());
  const taken = new Set([...(r.room.blocked || []), ...furniture].map(([x, y]) => `${x},${y}`));
  r.room.rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (r.room.tiles[ch].walk && !taken.has(`${x},${y}`)) blocked[r.x0 + x][r.y0 + y] = false;
  }));
  for (const [x, y] of [r.room.entry, r.room.exit]) {
    if (blocked[r.x0 + x][r.y0 + y]) fail(`interiors.json: ${r.layout}'s entry and exit must be walkable`);
  }
}
const objmap = [blocked.map((col) => col.map((b) => (b ? 0 : -1)))];

// Trees are drawn after every bg layer; report stamps that should cover part of a tree.
const overlaps = [];
for (const t of sprites.filter((s) => s.kind === 'tree')) {
  for (const s of sprites) {
    if (!s.stamp || s.bottom <= t.bottom) continue;
    for (let r = 0; r < s.h; r++) for (let c = 0; c < s.w; c++) {
      const x = s.x + c, y = s.top + r;
      if (!transparent.has(stampTile(s, c, r)) && x >= t.x && x < t.x + t.w && y >= t.top && y <= t.bottom) {
        overlaps.push(`${s.kind} at (${s.x}, ${s.bottom}) in front of tree at (${t.x}, ${t.bottom})`);
        r = s.h;
        break;
      }
    }
  }
}

// Things: each berry bush, the stand (town-3fb.3), the board (town-3fb.6), each fishing spot (town-8lk.1) and the fire pit (town-8lk.3), in
// objects.json (the chest, town-3fb.4, is a room's furniture), in order (ids are stable while the order is kept).
// Its cells are those of the rows that block, or, of a fishing spot, those given.
const THING_KINDS = {
  berrybush: { kind: 'berry bush', prefix: 'bush' },
  stand: { kind: 'stand', prefix: 'stand' },
  board: { kind: 'board', prefix: 'board' },
  fishingspot: { kind: 'fishing spot', prefix: 'fishing-spot' },
  firepit: { kind: 'fire pit', prefix: 'fire-pit' },
};
// A fishing spot's cells: one or more, side by side (the owner chose single cells: someone asleep on one holds it);
// each open ground with open water (`~`) next to it.
const isOpenWater = (x, y) => cell(x, y) === '~' && !underBridge(x, y);
function spotCells({ cells = [] }) {
  const at = JSON.stringify(cells);
  if (cells.length < 1) fail(`objects.json: a fishingspot needs at least one cell: ${at}`);
  for (const [x, y] of cells) {
    if (!(x >= 0 && x < W && y >= 0 && y < H) || blocked[x][y]) fail(`objects.json: the fishingspot cell (${x}, ${y}) is no open ground`);
    if (![[0, -1], [0, 1], [-1, 0], [1, 0]].some(([dx, dy]) => isOpenWater(x + dx, y + dy))) fail(`objects.json: the fishingspot cell (${x}, ${y}) has no open water to its north, south, west or east`);
    if (cells.length > 1 && !cells.some(([cx, cy]) => Math.abs(cx - x) + Math.abs(cy - y) === 1)) fail(`objects.json: the fishingspot cells ${at} are not side by side`);
  }
  return cells;
}
const things = [];
for (const o of objects) {
  const t = THING_KINDS[o.kind];
  if (!t) continue;
  const n = things.filter((x) => x.kind === t.kind).length + 1;
  let cells = [];
  if (o.kind === 'fishingspot') cells = spotCells(o);
  else {
    const k = KINDS[o.kind]();
    for (let c = 0; c < k.w; c++) for (let r = k.h - k.block; r < k.h; r++) cells.push([o.x + c, o.y - k.h + 1 + r]);
  }
  // `near`: the place it is said to be by, when that is not simply the nearest one (town-hld.42).
  things.push({ id: `${t.prefix}:${n}`, kind: t.kind, cells, ...(o.near ? { near: o.near } : {}) });
}

// Rooms: their furniture and doors are things, and each room is an area of its own.
const areas = [];
for (const r of rooms) {
  const o = r.object;
  const k = KINDS[o.kind]();
  if (k.door === undefined) fail(`objects.json: a ${o.kind} has no door, so no inside`);
  const at = ([x, y]) => [r.x0 + x, r.y0 + y];
  const doorstep = k.door.map((c) => [o.x + c, o.y]);
  const outside = [o.x + k.door[0], o.y + 1];
  if (blocked[outside[0]][outside[1]]) fail(`objects.json: the cell in front of ${o.id}'s door is blocked`);
  areas.push({ id: o.id, name: o.name, rect: [r.x0, r.y0, r.x0 + r.w - 1, r.y0 + r.h - 1], void: interiors.void });
  // The way in: on the doorstep, leading to the room's entry. The way out: leading to the cell
  // in front of the doorstep.
  things.push({ id: `door:${o.id}:in`, kind: 'door', cells: doorstep, to: at(r.room.entry), leads: o.id });
  things.push({ id: `door:${o.id}:out`, kind: "door", cells: [at(r.room.exit)], to: outside, area: o.id });
  for (const [list, kind] of Object.entries(FURNITURE)) {
    furnitureOf(r, list).forEach((cells, i) => things.push({ id: `${kind.replace(' ', '-')}:${o.id}:${i + 1}`, kind, cells: cells.map(at), area: o.id }));
  }
}

// The layouts by themselves, for data/rooms.js. The furniture that players use has its places in `spots`, by the kind of thing:
// a building is given it, or they build it. What else stands there is part of the room, and in the way.
const FITTED = { beds: 'bed', ovens: 'oven', chests: 'chest' };
function layoutOf([name, room]) {
  const [w, h] = [room.rows[0].length, room.rows.length];
  const inTheWay = Object.keys(FURNITURE).filter((list) => !FITTED[list]).flatMap((list) => (room[list] || []).flat());
  const taken = new Set([...(room.blocked || []), ...inTheWay].map(String));
  const isFloor = ([x, y]) => !!room.tiles[room.rows[y]?.[x]]?.walk && !taken.has(String([x, y]));
  const places = [...Object.entries(FITTED).flatMap(([list, kind]) => (room[list] || []).map((cells) => [kind, cells])), ...Object.entries(room.spots || {}).flatMap(([kind, all]) => all.map((cells) => [kind, cells]))];
  const held = places.flatMap(([, cells]) => cells).map(String);
  if (new Set(held).size < held.length || !places.every(([, cells]) => cells.every(isFloor))) fail(`interiors.json: the spots of ${name} must be floor, each cell of one alone`);
  for (const cell of [room.entry, room.exit]) if (!isFloor(cell) || held.includes(String(cell))) fail(`interiors.json: ${name}'s entry and exit must be open floor`);
  const tiles = Array.from({ length: w }, (_, x) => Array.from({ length: h }, (_, y) => index(name, x, y)).map((t) => (transparent.has(t) ? -1 : t)));
  return {
    name, w, h, entry: room.entry, exit: room.exit,
    tiles,
    floor: tiles.flatMap((column, x) => column.map((_, y) => [x, y])).filter(isFloor),
    spots: places.map(([kind, [at]]) => ({ kind, at })),
  };
}
const roomLayouts = layouts.map(layoutOf);
for (const a of roomLayouts) {
  for (const b of roomLayouts) {
    for (const [dx, dy] of [[0, SLOT.h], [SLOT.w, 0], [SLOT.w, SLOT.h], [SLOT.w, -SLOT.h]]) {
      const nearest = Math.min(...a.floor.flatMap(([ax, ay]) => b.floor.map(([bx, by]) => Math.hypot(bx + dx - ax, by + dy - ay))));
      if (nearest <= ISOLATION) fail(`interiors.json: ${a.name} and ${b.name} next to each other are ${nearest.toFixed(1)} cells apart; more than ${ISOLATION} are needed`);
    }
  }
}

// Windmills (town-ryd.5): each is a named place and a thing, whose cells are its body, so a player
// next to any side of it is within reach. `id`: that of its place (tools/tile-classes/places.json).
for (const s of sprites.filter((s) => s.kind === 'windmill')) {
  const { id } = objects.find((o) => o.kind === 'windmill' && o.x === s.x && o.y === s.bottom);
  if (!id) fail('objects.json: a windmill needs an id');
  const cells = [];
  for (let c = 0; c < s.w; c++) for (let r = 0; r < s.h; r++) if (!transparent.has(stampTile(s, c, r))) cells.push([s.x + c, s.top + r]);
  things.push({ id: `windmill:${id}`, kind: 'windmill', cells });
}

// Trees (town-8lk.2), each by the cell at the left of its trunk's row, so that an id stays with its tree when the
// others change, and names its sprite: that whose bottom left cell it is (src/components/Trees.tsx).
for (const { x, y, cells } of trees) {
  if (!cells.length) fail(`the tree at (${x}, ${y}) stands on no ground of its own`);
  things.push({ id: `tree:${x},${y}`, kind: 'tree', cells });
}

// ---- output ----
const grid = (layers) =>
  '[\n' + layers.map((l) => '  [\n' + l.map((col) => `    [${col.join(',')}],`).join('\n') + '\n  ],').join('\n') + '\n]';
const mapJs = `// Generated by tools/map/generate.mjs (npm run map) from data/map/design.txt,
// data/map/objects.json, data/art/manifest.json and data/art/tables.json. Do not edit by hand.
// Art: Tiny Farm RPG by EmanuelleDev (emanuelledev.itch.io); the atlas and sprite sheets are built
// locally by npm run art and are not in the repo.
// bgtiles layers: 0 grass, 1 water, 2 shore, 3 path, 4 cliff, 5 bridge, 6+ props (see generate.mjs).

export const tilesetpath = "/ai-town/assets/tiny/tileset.png"
export const tiledim = ${T}
export const screenxtiles = ${GW}
export const screenytiles = ${H}
export const tilesetpxw = ${atlas.pxw}
export const tilesetpxh = ${atlas.pxh}

export const bgtiles = ${grid(bg)};

export const objmap = ${grid(objmap)};

export const animatedsprites = [
${animatedsprites.map((s) => `  { x: ${s.x}, y: ${s.y}, w: ${s.w}, h: ${s.h}, layer: ${s.layer}, sheet: "${s.sheet}", animation: "${s.animation}" },`).join('\n')}
];

// Things in the world (town-3xm.2): objects players act on, by kind; their state lives in the world.
export const things = [
${things.map((t) => `  { id: "${t.id}", kind: "${t.kind}", cells: ${JSON.stringify(t.cells)}${t.near ? `, near: "${t.near}"` : ''}${t.to ? `, to: ${JSON.stringify(t.to)}` : ''}${t.leads ? `, leads: "${t.leads}"` : ""}${t.area ? `, area: "${t.area}"` : ""} },`).join('\n')}
];

// Areas besides the town itself (town-4rn.4): the rooms inside buildings, each a pocket of this
// grid (rect: x0, y0, x1, y1). The town is every cell with x < townwidth.
export const townwidth = ${W}
export const areas = [
${areas.map((a) => `  { id: "${a.id}", name: "${a.name}", rect: ${JSON.stringify(a.rect)}, void: "${a.void}" },`).join('\n')}
];

export const mapwidth = bgtiles[0].length;
export const mapheight = bgtiles[0][0].length;
`;
const roomsJs = `// Generated by tools/map/generate.mjs (npm run map) from data/map/interiors.json. Do not edit by hand.
// The rooms of the buildings that players put up, each cell counted from its room's own top left one. They are joined to
// the map as the game runs, and never stored (convex/aiTown/mapNow.ts).

// Where they are: slot n has its corner at x = roomsx + slotwidth * floor(n / slotshigh), y = slotheight * (n % slotshigh).
export const roomsx = ${ROOMS_X}
export const slotshigh = ${SLOTS_HIGH}
export const slotwidth = ${SLOT.w}
export const slotheight = ${SLOT.h}
// The layer of the map's bgtiles that they are drawn in, and the colour the page draws around them.
export const roomlayer = ${PROPS}
export const roomvoid = "${interiors.void}"

// tiles: [x][y], -1 for none. floor: the cells where one can walk while nothing is fitted there. spots: the top left cell of
// each place for a fitting. entry: where one arrives. exit: the way out.
export const layouts = {
${roomLayouts.map((l) => `  ${l.name}: {
    w: ${l.w},
    h: ${l.h},
    entry: ${JSON.stringify(l.entry)},
    exit: ${JSON.stringify(l.exit)},
    tiles: [
${l.tiles.map((col) => `      [${col.join(',')}],`).join('\n')}
    ],
    floor: ${JSON.stringify(l.floor)},
    spots: [${l.spots.map(({ kind, at }) => `{ kind: "${kind}", at: ${JSON.stringify(at)} }`).join(', ')}],
  },`).join('\n')}
};
`;
const outputs = [['data/town-map.js', mapJs], ['data/rooms.js', roomsJs]];
for (const sheet of Object.values(sheets)) {
  outputs.push([`data/animations/${sheet.name}.json`, JSON.stringify(pixiSheetJson(sheet), null, 2) + '\n']);
}

const stale = [];
for (const [rel, text] of outputs) {
  const url = new URL(rel, ROOT);
  const old = fs.existsSync(url) ? fs.readFileSync(url, 'utf8').replace(/\r\n/g, '\n') : null;
  if (old === text) continue;
  stale.push(rel);
  if (!CHECK) fs.writeFileSync(url, text);
}
const blockedCount = blocked.flat().filter(Boolean).length;
console.log(
  `map ${GW}x${H} (town ${W}x${H}, ${rooms.length} rooms): ${bg.length} bg layers (${depth} prop layers), ${trees.length} trees, ` +
    `${animatedsprites.length} animated sprites, ${blockedCount} blocked cells`,
);
if (overlaps.length) console.log(`note: ${overlaps.length} stamp(s) drawn under a tree they stand in front of:\n  ${overlaps.join('\n  ')}`);
if (CHECK) {
  if (stale.length) {
    console.error(`Out of date: ${stale.join(', ')}. Run npm run map.`);
    process.exit(1);
  }
  console.log('Generated map files are up to date.');
} else {
  console.log(stale.length ? `wrote ${stale.join(', ')}` : 'no changes');
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
