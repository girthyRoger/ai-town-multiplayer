import { LEAN_TO, STRAW_BED, WORKBENCH } from '../convex/aiTown/builds';
import { PICKLING_BARREL, SALTING_BARREL } from '../convex/aiTown/curing';
import { FIRE_PIT, OVEN, STOVE } from '../convex/aiTown/fires';
import { ANVIL, COUNTER, FIREPLACE, FURNACE, MILLSTONE, SAW_BENCH } from '../convex/aiTown/fittings';
import type { Faces } from '../convex/aiTown/fittings';
import { isChair } from '../convex/aiTown/furniture';
import { CropStage } from '../convex/aiTown/soil';
import { Carrying, WATER } from '../convex/aiTown/stacks';
import { CHEST } from '../convex/aiTown/stores';
import { BED, STAIRS, ThingDef, ThingState } from '../convex/aiTown/things';
import { COPPER_ROCK, IRON_ROCK, RUBBLE } from '../convex/aiTown/toldKinds';

// Which of the page's pictures (data/art/manifest.json, `ui.images`) shows what.

// Furniture that is too large to be carried as it stands has a small picture of its own.
const DRAWN_SMALL = new Set(['bed', 'iron bed', 'table', 'chair', 'cushioned chair']);
/**
 * The picture of a kind of goods: named as the kind is, so a new kind needs only its picture in the manifest, and one
 * of it `-stale` if it spoils. Until it has them it is drawn as a plain marker.
 */
export const goodsPicture = (kind: string, stale = false) => (kind === WATER ? 'bucket' : DRAWN_SMALL.has(kind) ? `${kind.replaceAll(' ', '-')}-carried` : kind.replaceAll(' ', '-') + (stale ? '-stale' : ''));

// Those that are cut to their own pixels: a bucket hangs from a hand, and furniture is as it stands.
const SIZES: Record<string, { w: number; h: number }> = { [WATER]: { w: 7, h: 9 }, candlestick: { w: 9, h: 13 }, 'potted plant': { w: 11, h: 14 }, 'iron lantern': { w: 11, h: 17 }, 'copper hen': { w: 15, h: 18 } };
/** How big it is, px. */
export const goodsSize = (kind: string) => SIZES[kind] ?? { w: 16, h: 16 };

/** How a building is drawn: as its site is worked on, standing, and once it is abandoned. */
export type BuildingStage = 'marked' | 'frame' | 'walls' | 'standing' | 'overgrown';

/** The picture of a building, named as its kind is. Each is as big as the building's cells, so it is drawn from the top left one. */
export const buildingPicture = (kind: string, stage: BuildingStage) => kind.replaceAll(' ', '-') + (stage === 'standing' ? '' : `-${stage}`);

/** A picture and where it is drawn: px from the top left of a thing's first cell. */
export type Drawn = { name: string; x: number; y: number; w: number; h: number };
/**
 * The pictures of things that are no building and have no fire: what players put up or fit into a building, and the map's own
 * that it leaves to the page (components/Placed.tsx).
 */
export const THING_PICTURES: Record<string, Drawn> = {
  [WORKBENCH]: { name: 'workbench', x: 0, y: -2, w: 16, h: 18 },
  // Where salt keeps food (town-0jt.7), each taller than its cell.
  [SALTING_BARREL]: { name: 'salting-barrel', x: 0, y: -16, w: 16, h: 32 },
  [PICKLING_BARREL]: { name: 'pickling-barrel', x: 0, y: -12, w: 16, h: 28 },
  [STRAW_BED]: { name: 'straw-bed', x: -1, y: 1, w: 34, h: 14 },
  // Its roof and posts: the straw under it, and whoever sleeps there, are drawn before it (components/LeanTos.tsx).
  [LEAN_TO]: { name: 'lean-to', x: -1, y: -26, w: 34, h: 42 },
  [ANVIL]: { name: 'anvil', x: -1, y: 3, w: 18, h: 12 },
  [MILLSTONE]: { name: 'millstone', x: 0, y: 1, w: 17, h: 15 },
  // Under a sawmill's roof, which is drawn without it.
  [SAW_BENCH]: { name: 'saw-bench', x: 0, y: 1, w: 17, h: 15 },
  [COUNTER]: { name: 'counter', x: -2, y: -3, w: 18, h: 19 },
  [BED]: { name: 'bed', x: -1, y: -2, w: 18, h: 34 },
  // The public building's is in the picture of its room as well, in the same place.
  [CHEST]: { name: 'chest', x: 1, y: -2, w: 16, h: 16 },
  table: { name: 'table', x: 0, y: -4, w: 32, h: 19 },
  // As it faces the room; by the way it is turned, in CHAIRS.
  chair: { name: 'chair-front', x: 2, y: -3, w: 11, h: 18 },
  'potted plant': { name: 'potted-plant', x: 2, y: 1, w: 11, h: 14 },
  // While it is not lit: LIGHTS has how it burns.
  candlestick: { name: 'candlestick', x: 3, y: 2, w: 9, h: 13 },
  // The better pieces (town-eno.28), each where the plain one would stand.
  'iron bed': { name: 'iron-bed', x: -1, y: -2, w: 18, h: 34 },
  'iron chest': { name: 'iron-chest', x: 1, y: -2, w: 16, h: 16 },
  'iron lantern': { name: 'iron-lantern', x: 2, y: -2, w: 11, h: 17 },
  'copper hen': { name: 'copper-hen', x: 0, y: -3, w: 15, h: 18 },
  'cushioned chair': { name: 'cushioned-chair-front', x: 2, y: -3, w: 11, h: 18 },
  // Those that lead up; by the floor they are on, in `thingPicture`.
  [STAIRS]: { name: 'stairs-up', x: 0, y: 0, w: 16, h: 32 },
  [COPPER_ROCK]: { name: 'copper-rock', x: 0, y: 0, w: 16, h: 16 },
  [IRON_ROCK]: { name: 'iron-rock', x: 0, y: 0, w: 16, h: 16 },
  [RUBBLE]: { name: 'mined-rock', x: 0, y: 0, w: 16, h: 16 },
};
/** The straw in a lean-to, what of it shows between the posts. */
export const STRAW_IN_LEAN_TO: Drawn = { name: 'straw-in-lean-to', x: 2, y: 1, w: 28, h: 14 };
/** The stairs as the floor above has them. */
const STAIRS_DOWN: Drawn = { ...THING_PICTURES[STAIRS], name: 'stairs-down' };
/** A chair by the way it faces: at the left end of a table, to the right. */
export const CHAIRS: Record<Faces, Drawn> = {
  down: THING_PICTURES.chair,
  up: { name: 'chair-back', x: 2, y: -1, w: 11, h: 16 },
  right: { name: 'chair-left', x: 3, y: -3, w: 10, h: 18 },
  left: { name: 'chair-right', x: 3, y: -3, w: 10, h: 18 },
};
/** A chair of a kind, turned so: each has the same four pictures, named after it. */
export const chairPicture = (kind: string, faces: Faces): Drawn => ({ ...CHAIRS[faces], name: CHAIRS[faces].name.replace(/^chair/, kind.replaceAll(' ', '-')) });
/** How one is drawn now: a rock that was mined is rubble until its ore is back (town-beo.6), a chair is turned to its table, and stairs lead up or down (`stairsOf`, mapNow.ts). */
export const thingPicture = ({ id, kind }: Pick<ThingDef, 'id' | 'kind'>, states: ReadonlyMap<string, ThingState>, faces?: Faces): Drawn | undefined =>
  isChair(kind) && faces ? chairPicture(kind, faces) : kind === STAIRS && id.endsWith(':down') ? STAIRS_DOWN : THING_PICTURES[states.get(id)?.minedFor === undefined ? kind : RUBBLE];

// The food on a table: each piece is drawn, in one row, or, of more than five, in two, the nearer over the further. Px from the top
// left of its first cell to the bottom middle of a piece.
const ROW = 5;
const PIECES_APART = 6;
const [ONE_ROW, TWO_ROWS] = [[5], [1, 7]];
/** At half its size, or ten of them would hide whoever sits behind the table (approved by the owner on 28 Dec 2026). */
export const ON_TABLE_SCALE = 0.5;
/** Where each piece of the food on a table lies. */
export function onTable(food: Carrying[]): Array<{ item: Pick<Carrying, 'kind' | 'age'>; x: number; y: number }> {
  const pieces = food.flatMap(({ count, ...item }) => Array.from({ length: count }, () => item));
  const rows = pieces.length > ROW ? [pieces.slice(0, Math.floor(pieces.length / 2)), pieces.slice(Math.floor(pieces.length / 2))] : [pieces];
  const { x, w } = THING_PICTURES.table;
  return rows.flatMap((row, r) => row.map((item, i) => ({ item, x: x + w / 2 + (i - (row.length - 1) / 2) * PIECES_APART, y: (rows.length > 1 ? TWO_ROWS : ONE_ROW)[r] })));
}

/** What gives light where it is placed, and is always lit there: a picture whose `frames` are side by side, each `w` wide. */
export const LIGHTS: Record<string, Drawn & { frames: number }> = { candlestick: { name: 'candlestick-lit', frames: 4, x: 1, y: -17, w: 16, h: 32 }, 'iron lantern': { name: 'iron-lantern-lit', frames: 1, x: 2, y: -2, w: 11, h: 17 } };

/** The picture of a thing with a fire while it is out, and the one while it burns, whose `frames` are side by side. */
export type FirePicture = Drawn & { lit: string; frames: number };
const OF_STONE: FirePicture = { name: 'oven', lit: 'oven-lit', frames: 4, x: -8, y: -18, w: 32, h: 32 };
// Every kind of FIRES has a row, and the furnace, which burns only while someone smelts (fires.ts).
export const FIRE_PICTURES: Record<string, FirePicture> = {
  [FIRE_PIT]: { name: 'campfire', lit: 'campfire-lit', frames: 6, x: 0, y: -16, w: 16, h: 32 },
  [STOVE]: { name: 'stove', lit: 'stove-lit', frames: 4, x: 0, y: -16, w: 32, h: 32 },
  [OVEN]: OF_STONE,
  [FURNACE]: OF_STONE,
  [FIREPLACE]: { name: 'fireplace', lit: 'fireplace-lit', frames: 4, x: 0, y: -32, w: 32, h: 48 },
};

/** A crop's picture: 16x16 ones side by side, and which of them, from 0, shows each of its stages. */
export type CropPicture = { name: string; shows: Partial<Record<CropStage, number>> };
// Another crop is a row here, with every stage of its row in CROPS.
export const CROP_PICTURES: Record<string, CropPicture> = {
  wheat: { name: 'wheat-crop', shows: { sown: 0, sprouting: 1, growing: 2, 'tall and green': 3, 'turning gold': 4, ripe: 5 } },
  // The pack's second is a seed as the first is, and it has none in flower.
  potato: { name: 'potato-crop', shows: { sown: 0, sprouting: 2, growing: 3, bushy: 4, 'in flower': 4, ripe: 5 } },
  beans: { name: 'beans-crop', shows: { sown: 0, sprouting: 2, growing: 3, bushy: 4, 'in flower': 5, ripe: 6 } },
  cabbage: { name: 'cabbage-crop', shows: { sown: 0, sprouting: 2, growing: 3, bushy: 5, ripe: 6 } },
  // The pack's second is empty.
  pumpkin: { name: 'pumpkin-crop', shows: { sown: 0, sprouting: 2, spreading: 3, 'in flower': 4, ripe: 5 } },
};
