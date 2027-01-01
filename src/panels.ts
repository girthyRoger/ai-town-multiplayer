import { buildingOf } from '../convex/aiTown/areas';
import { BOARD, BOOKSHELF } from '../convex/aiTown/board';
import { BUILDING_SITE, BUILDS, LEAN_TO, STRAW_BED, WORKBENCH } from '../convex/aiTown/builds';
import { PICKLING_BARREL, SALTING_BARREL } from '../convex/aiTown/curing';
import { STAND } from '../convex/aiTown/buyers';
import { WINDMILL } from '../convex/aiTown/crafting';
import { FIRE_PIT, OVEN, STOVE } from '../convex/aiTown/fires';
import { ANVIL, COUNTER, FIREPLACE, FITTINGS, FURNACE, MILLSTONE, SAW_BENCH } from '../convex/aiTown/fittings';
import { MERCHANT, MERCHANT_HORSE, MERCHANT_NAME } from '../convex/aiTown/merchantPlace';
import { capital } from '../convex/aiTown/names';
import type { Placed } from '../convex/aiTown/placed';
import { STAIRS, ThingDef, ThingState } from '../convex/aiTown/things';
import { COPPER_ROCK, IRON_ROCK } from '../convex/aiTown/toldKinds';
import type { Place } from '../convex/aiTown/worldMap';
import type { Point } from '../convex/util/types';
import { isBuilding } from './buildings';
import { FURNITURE, TABLE, isBed, isChest } from '../convex/aiTown/furniture';
import type { Selected } from './components/Player.tsx';
import { PUBLIC_HOUSE_ID } from '../convex/aiTown/publicHouse';
import { FIRE_PICTURES, THING_PICTURES } from './pictures';

// The things a tap opens a panel for (town-3fb.9, town-8lk.17), and where on the map each is tapped. What is in the panels is in
// components/ThingPanels.tsx. A panel is of one thing, by its id: there can be many of a kind (town-beo).

type Box = { x: number; y: number; w: number; h: number };
/** The parts that panels are put together from, each of them one block that answers one question, or nothing where there is nothing to tell. */
export type PanelPart = 'stand' | 'board' | 'books' | 'owner' | 'abandoned' | 'progress' | 'materials' | 'wear' | 'fire' | 'holds' | 'food' | 'fee' | 'sleeper' | 'stored' | 'counter' | 'rock' | 'bench' | 'curing' | 'straw' | 'home' | 'wares';
type Panel = {
  title: string;
  /** From the top down. Whose it is comes first, wherever it can be someone's. */
  shows: PanelPart[];
  /** It opens only while its thing is so; absent: always. */
  while?: (state: ThingState | undefined) => boolean;
  /** How many rows it is drawn on above the cells it blocks. */
  rowsAbove?: number;
  /** Where it is drawn, px from the corner of its cell, if that is not on whole cells and it is in the picture of a room: as data/map/interiors.json places it. */
  drawn?: Box;
};
// What is fitted into a building, each of which has the building's owner, called as players are told it.
const FITTED: Record<string, PanelPart[]> = {
  [FURNACE]: ['owner', 'holds', 'fee', 'wear'],
  [ANVIL]: ['owner', 'holds', 'fee', 'wear'],
  [SAW_BENCH]: ['owner', 'holds', 'fee', 'wear'],
  [MILLSTONE]: ['owner', 'fee', 'wear'],
  [OVEN]: ['owner', 'fire', 'holds', 'fee', 'wear'],
  [FIREPLACE]: ['owner', 'fire', 'holds'],
  [COUNTER]: ['owner', 'counter'],
  ...Object.fromEntries(Object.keys(FURNITURE).map((kind) => [kind, isBed(kind) ? ['owner', 'sleeper', 'fee', 'wear'] : isChest(kind) ? ['owner', 'stored', 'wear'] : kind === TABLE ? ['owner', 'food', 'wear'] : ['owner', 'wear']])),
};
// With its ore in it there is nothing to say of one that is not to be seen.
const rock = (kind: string): Panel => ({ title: capital(kind), shows: ['rock'], while: (state) => state?.minedFor !== undefined });
export const PANELS: Record<string, Panel> = {
  [STAND]: { title: 'Stand', shows: ['stand'], rowsAbove: 2 },
  [BOARD]: { title: 'Notice board', shows: ['board'], rowsAbove: 1 },
  [FIRE_PIT]: { title: 'Campfire', shows: ['fire', 'holds'], rowsAbove: 1 },
  [STOVE]: { title: 'Stove', shows: ['fire', 'holds', 'wear'] },
  [BOOKSHELF]: { title: 'Bookshelf', shows: ['books'], drawn: { x: -8, y: -12, w: 24, h: 26 } },
  [WINDMILL]: { title: 'Windmill', shows: ['fee'] },
  [COPPER_ROCK]: rock(COPPER_ROCK),
  [IRON_ROCK]: rock(IRON_ROCK),
  [WORKBENCH]: { title: 'Workbench', shows: ['owner', 'bench', 'holds', 'wear'] },
  // Short titles: the whole name does not fit on a phone.
  [SALTING_BARREL]: { title: 'Salting', shows: ['owner', 'curing'], rowsAbove: 1 },
  [PICKLING_BARREL]: { title: 'Pickling', shows: ['owner', 'curing'], rowsAbove: 1 },
  [STRAW_BED]: { title: 'Straw bed', shows: ['owner', 'abandoned', 'sleeper', 'straw'] },
  [LEAN_TO]: { title: 'Lean-to', shows: ['owner', 'abandoned', 'sleeper', 'fee', 'straw'], rowsAbove: 2 },
  // The two of them show the same: what there is to buy is in the saddlebags.
  [MERCHANT]: { title: MERCHANT_NAME, shows: ['wares'], drawn: { x: 0, y: -10, w: 16, h: 26 } },
  [MERCHANT_HORSE]: { title: MERCHANT_NAME, shows: ['wares'], drawn: { x: 0, y: -16, w: 32, h: 32 } },
  // Its title is what it is to be (`titleOf`).
  [BUILDING_SITE]: { title: capital(BUILDING_SITE), shows: ['owner', 'progress', 'materials'] },
  ...Object.fromEntries(Object.entries(FITTED).map(([kind, shows]): [string, Panel] => [kind, { title: capital(FITTINGS[kind].names[0]), shows }])),
  ...Object.fromEntries(Object.entries(BUILDS).flatMap(([kind, { names, classId }]): Array<[string, Panel]> => (classId ? [[kind, { title: capital(names[0]), shows: ['owner', 'abandoned', 'home', 'wear'] }]] : []))),
};

export const panelOf = (kind: string): Panel | undefined => (Object.hasOwn(PANELS, kind) ? PANELS[kind] : undefined);
/**
 * What a thing's panel is headed with: its kind; of a site, what it is to be; and of a building which of its owner's it is, as
 * it is called in the town ("Second smithy", mapNow.ts), without the owner, who is named under it.
 */
export function titleOf({ id, kind }: Pick<ThingDef, 'id' | 'kind'>, placed: ReadonlyMap<string, Placed>, places: Place[]): string | undefined {
  const put = placed.get(id);
  if (put?.site) return capital((BUILDS[put.kind] ?? FITTINGS[put.kind]).names[0]);
  const name = put?.owner && isBuilding(kind) ? places.find((p) => p.id === id)?.name : undefined;
  return name ? capital(name.slice(`${put!.owner!.name}'s `.length)) : panelOf(kind)?.title;
}

/** What the page shows: the town, or the room of a building, by its id; and the card that is open. */
export type Shown = { room?: string; card?: Selected };
/**
 * As a card is opened or closed, or another area shown. A card goes with the area that its thing or field is in; that of a
 * building is of its rooms too, on both floors, the first of which the same tap opens. A character's stays open: they go from area to area themselves.
 */
export function showing(shown: Shown, change: { card: Selected | undefined } | { room: string | undefined }): Shown {
  if ('card' in change) return { ...shown, card: change.card };
  const { room } = change;
  if (room === shown.room) return shown;
  const { card } = shown;
  return { room, card: card?.kind === 'player' || (card?.kind === 'thing' && card.id === buildingOf(room)) || (card?.kind === 'publicHouse' && room === PUBLIC_HOUSE_ID) ? card : undefined };
}

export const rowsAbove = (kind: string) => panelOf(kind)?.rowsAbove ?? 0;

type States = ReadonlyMap<string, ThingState>;
/** Whether a tap on a thing opens a panel, as the thing is now. */
export function opensPanel({ id, kind }: Pick<ThingDef, 'id' | 'kind'>, states: States) {
  const panel = panelOf(kind);
  return !!panel && (panel.while?.(states.get(id)) ?? true);
}
/** The things in an area (a room's id, or undefined for the town) that open a panel. */
export const withPanel = (things: ThingDef[], states: States, area: string | undefined) => things.filter((t) => t.area === area && opensPanel(t, states));

/** The stairs of an area, a tap on which shows the other floor (town-1cf.1). */
export const stairsIn = (things: ThingDef[], area: string | undefined) => things.filter((t) => t.kind === STAIRS && t.area === area);
/**
 * The floor that the page goes on to as the character whose sheet is open takes the stairs of the building that it shows: where they are
 * `now`, if they `were` on the floor it shows. Undefined: it stays as it is, as when they leave the building.
 */
export const followed = (shown: string | undefined, were: string | undefined, now: string | undefined) =>
  shown && were === shown && now !== were && buildingOf(now) === buildingOf(were) ? now : undefined;

/** What a thing covers as it is drawn, not only the cells it blocks: px of the map. */
export function boxOf({ kind, cells }: ThingDef, tileDim: number): Box {
  const xs = cells.map(([x]) => x);
  const ys = cells.map(([, y]) => y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const drawn = panelOf(kind)?.drawn ?? THING_PICTURES[kind] ?? FIRE_PICTURES[kind];
  if (drawn) return { x: left * tileDim + drawn.x, y: top * tileDim + drawn.y, w: drawn.w, h: drawn.h };
  const above = rowsAbove(kind);
  return { x: left * tileDim, y: (top - above) * tileDim, w: (Math.max(...xs) - left + 1) * tileDim, h: (Math.max(...ys) - top + 1 + above) * tileDim };
}

/** The thing whose panel opens at a point (px of the map). Where one is drawn over another it is the smaller: what stands under the roof of a sawmill. */
export function panelAt(things: ThingDef[], states: States, area: string | undefined, at: Point, tileDim: number): ThingDef | undefined {
  const there = withPanel(things, states, area).flatMap((thing) => {
    const { x, y, w, h } = boxOf(thing, tileDim);
    return at.x >= x && at.x < x + w && at.y >= y && at.y < y + h ? [{ thing, size: w * h }] : [];
  });
  return there.sort((a, b) => a.size - b.size)[0]?.thing;
}
