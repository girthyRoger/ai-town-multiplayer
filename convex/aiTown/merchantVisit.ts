// How a visit of the merchant's goes (merchant.ts): they come as a morning does, walk to where they sell, stay the night, and walk out of
// the town. It is told in happenings.ts.
//
// They walk a cell at a time, and look for the way again at each, so whatever is built meanwhile is walked round. Nobody can walk
// into them, nor hold them up: a cell with someone on it is walked past where there is no other way, and after LONG_WALK as any other.
import { distance } from '../util/geometry';
import { MinHeap } from '../util/minheap';
import type { Point } from '../util/types';
import { townWidth } from './areas';
import { chance, wholeFrom } from './chance';
import { isStaple } from './treats';
import { dayOf, hasNutrition } from './chapter';
import { timeOfDay } from './clock';
import type { Town } from './command';
import { thingsByCell } from './farming';
import { canBeBuiltOn, isTaken } from './gap';
import { inMainArea } from './mapRefresh';
import { EVERY_DAYS, FLUTE_OUT, Merchant, MerchantHappened, PLAYS_FOR, Visit, comesIn, priceAfter, waresFor } from './merchant';
import { PAST_EDGE, STOP, WAY_IN, WAY_OUT, hasPlace, standOn } from './merchantPlace';
import { plotId } from './soil';
import { ROAD_CLASSES, tileProps, topTile } from './tileClasses';
import type { SerializedWorldMap } from './worldMap';

/** Cells a second, as anyone walks. */
const SPEED = 0.75;
/** Game time after which nobody on the way makes them go round any more. A walk is about a minute. */
const LONG_WALK = 180_000;

const MINUTE = 60_000;
/** How many minutes there are between two times by the horse with the flute: by day, and in the evening and at night. */
const PAUSE_BY_DAY = { least: 8, most: 14 };
const PAUSE_BY_NIGHT = { least: 3, most: 6 };

type VisitTown = Pick<Town, 'world' | 'map' | 'players' | 'rejoin'>;
/** Whoever is in the town now is one of those who have been there. */
function noteWhoIsHere(merchant: Merchant, town: Pick<Town, 'players'>) {
  for (const { human } of town.players()) if (human && !merchant.been.includes(human)) merchant.been.push(human);
}

// ---------------------------------------------------------------------------
// The visit
// ---------------------------------------------------------------------------

const pause = (seed: number, late: boolean) => wholeFrom(seed, late ? PAUSE_BY_NIGHT : PAUSE_BY_DAY) * MINUTE;

function begin(town: VisitTown, merchant: Merchant, day: number): MerchantHappened[] {
  noteWhoIsHere(merchant, town);
  const { at: { x, y }, out } = WAY_IN;
  const way = Array.from({ length: PAST_EDGE + 1 }, (_, i) => [x + out * (PAST_EDGE - i), y]);
  merchant.visit = { state: 'coming', way, walked: 0, walkedFor: 0, wares: waresFor(merchant.been.length, merchant.prices, hasNutrition(town.world.chapterNow)), flute: { left: 0, seed: day } };
  return [{ what: 'merchantComing' }];
}

/** They set off, from where they stand or are by then. What they come with next time is counted from now on. */
function setOff(town: VisitTown, merchant: Merchant): MerchantHappened[] {
  const visit = merchant.visit!;
  if (visit.state === 'leaving') return [];
  const stood = visit.state === 'selling';
  const { wares } = visit;
  // On a visit that was cut short before anything could be bought, nothing was left for being too dear.
  if (stood) merchant.prices = wares.map((ware) => ({ kind: ware.kind, price: priceAfter(ware) }));
  merchant.been = [];
  merchant.visit = { ...visit, state: 'leaving', walkedFor: 0, flute: { left: 0, seed: visit.flute.seed } };
  if (stood) town.rejoin('opened');
  return [{ what: 'merchantLeaves', wares }];
}

/** A morning has come, however it did (morning.ts): whoever stayed the night sets off, or they come. */
export function merchantMorning(town: VisitTown): MerchantHappened[] {
  const merchant = ofChapter(town);
  if (!merchant) return [];
  const { chapterNow: chapter, clock } = town.world;
  const left = merchant.visit ? setOff(town, merchant) : [];
  if (left.length || !comesIn(chapter) || !town.map || !hasPlace(town.map)) return left;
  const { day } = dayOf(chapter, clock);
  return day % EVERY_DAYS === 0 ? begin(town, merchant, day) : [];
}

/** What is kept of the merchant, in the chapter that runs: another begins with the first prices, and sends off who is there. */
function ofChapter(town: VisitTown): Merchant | undefined {
  const { world } = town;
  const { chapterNow: chapter, merchant } = world;
  if (!comesIn(chapter)) {
    // Whoever is there when a chapter ends stays the night.
    if (merchant && !merchant.visit) delete world.merchant;
    return world.merchant;
  }
  if (merchant?.chapter === chapter.id) return merchant;
  if (merchant?.visit) setOff(town, merchant);
  world.merchant = { chapter: chapter.id, been: [], prices: [], ...(merchant?.visit ? { visit: merchant.visit } : {}) };
  return world.merchant;
}

/** `dt` of game time passes. */
export function tickMerchant(town: VisitTown, dt: number): MerchantHappened[] {
  const merchant = ofChapter(town);
  if (!merchant) return [];
  noteWhoIsHere(merchant, town);
  const { visit } = merchant;
  if (!visit || !town.map) return [];
  if (visit.state === 'selling') return tickStanding(town, visit, dt);
  const there = walk(town, town.map, visit, dt);
  if (!there) return [];
  if (visit.state === 'leaving') {
    delete merchant.visit;
    return [];
  }
  visit.state = 'selling';
  const late = isLate(town);
  visit.flute.left = pause(visit.flute.seed, late);
  town.rejoin('merchantStops');
  const also = visit.wares.filter(({ kind }) => isStaple(kind)).map(({ kind }) => kind);
  return [{ what: 'merchantSelling', at: visit.at!, ...(also.length ? { also } : {}) }, ...nightFalls(town, visit)];
}

const isLate = ({ world: { clock } }: Pick<Town, 'world'>) => ['evening', 'night'].includes(timeOfDay(clock).phase);

function nightFalls({ world: { clock } }: Pick<Town, 'world'>, visit: Visit): MerchantHappened[] {
  if (visit.night || !timeOfDay(clock).dark) return [];
  visit.night = true;
  return [{ what: 'merchantNight', at: visit.at! }];
}

function tickStanding(town: VisitTown, visit: Visit, dt: number): MerchantHappened[] {
  const night = nightFalls(town, visit);
  const { flute } = visit;
  const late = isLate(town);
  flute.left -= dt;
  // As evening comes, it is not long until the next.
  if (!flute.playing && late) flute.left = Math.min(flute.left, PAUSE_BY_NIGHT.most * MINUTE);
  if (flute.left > 0) return night;
  const { seed } = chance(flute.seed);
  visit.flute = flute.playing ? { left: pause(seed, late), seed } : { playing: true, left: 2 * FLUTE_OUT + PLAYS_FOR, seed };
  return visit.flute.playing ? [...night, { what: 'merchantPlays', at: visit.at! }] : night;
}

// ---------------------------------------------------------------------------
// The way
// ---------------------------------------------------------------------------

// What a cell of the way costs: a road is kept to where there is one, and a person passed only where nothing else is left.
const ROAD = 1;
const GROUND = 4;
const PERSON = 1000;
/** Where there is no way at all, which nothing that is built brings about, they walk on all the same. */
const CLOSED = 100_000;
/** How near a cell's middle someone is on it. */
const ON_CELL = 0.75;

type Way = { map: SerializedWorldMap; people: Point[]; /** Cells that are not theirs to walk on. */ not: Array<readonly number[]> };
const isOn = (people: Point[], x: number, y: number) => people.some((p) => distance(p, { x, y }) < ON_CELL);

function costOf({ map, people, not }: Way, x: number, y: number): number {
  if (map.objectTiles.some((layer) => layer[x][y] !== -1) || not.some(([nx, ny]) => nx === x && ny === y)) return CLOSED;
  return (ROAD_CLASSES.includes(tileProps(topTile(map, x, y))?.classId ?? '') ? ROAD : GROUND) + (isOn(people, x, y) ? PERSON : 0);
}

/** The next cell of the cheapest way from one to another, in the town; undefined: it is there. */
export function nextCell(way: Way, from: Point, to: Point): Point | undefined {
  if (from.x === to.x && from.y === to.y) return undefined;
  const { map } = way;
  const [width, height] = [townWidth(map), map.height];
  // From the end back: what the rest of the way costs from each cell, up to where they are.
  const rest = new Float64Array(width * height).fill(Infinity);
  const queue = MinHeap<{ x: number; y: number; cost: number }>((a, b) => a.cost > b.cost);
  rest[to.x * height + to.y] = 0;
  queue.push({ ...to, cost: 0 });
  const around = ({ x, y }: Point) => [{ x: x + 1, y }, { x: x - 1, y }, { x, y: y - 1 }, { x, y: y + 1 }].filter((c) => c.x >= 0 && c.y >= 0 && c.x < width && c.y < height);
  for (let cell = queue.pop(); cell; cell = queue.pop()) {
    if (cell.x === from.x && cell.y === from.y) break;
    if (cell.cost > rest[cell.x * height + cell.y]) continue;
    const cost = cell.cost + costOf(way, cell.x, cell.y);
    for (const { x, y } of around(cell)) {
      if (cost >= rest[x * height + y]) continue;
      rest[x * height + y] = cost;
      queue.push({ x, y, cost });
    }
  }
  const costs = around(from).map((c) => ({ c, cost: rest[c.x * height + c.y] + costOf(way, c.x, c.y) }));
  return costs.reduce((a, b) => (b.cost < a.cost ? b : a)).c;
}

/** Where they stop: the place kept for them, or, with someone or something on it, the nearest that is free, and closes no way. */
export function stopIn({ world: { stacks, soil } }: Pick<Town, 'world'>, map: SerializedWorldMap, people: Point[]): Point {
  const thingAt = thingsByCell(map);
  const lying = new Set([...stacks.values()].filter((s) => s.area === undefined).map(({ x, y }) => plotId(x, y)));
  const free = (x: number, y: number) => canBeBuiltOn(map, x, y, thingAt.get(plotId(x, y))) && !soil.has(plotId(x, y)) && !lying.has(plotId(x, y)) && !isOn(people, x, y);
  const allFree = (at: Point) => standOn(at).every(([x, y]) => free(x, y));
  if (allFree(STOP)) return STOP;
  // All round it the ground is open, so that it can be walked round.
  const roundIt = ({ x, y }: Point) => Array.from({ length: 5 }, (_, i) => x - 1 + i).flatMap((cx) => [[cx, y - 1], [cx, y + 1]]).concat([[x - 1, y], [x + 3, y]]);
  const fits = (at: Point) => allFree(at) && inMainArea(map, at) && roundIt(at).every(([x, y]) => !isTaken(map, x, y, thingAt.get(plotId(x, y))));
  let best: Point | undefined;
  for (let x = 1; x + 3 < townWidth(map); x++) {
    for (let y = 1; y + 1 < map.height; y++) if ((!best || distance({ x, y }, STOP) < distance(best, STOP)) && fits({ x, y })) best = { x, y };
  }
  return best ?? STOP;
}

/** The cell to walk to next, `from` the last one; undefined: they are where they go. */
function nextOf(town: VisitTown, map: SerializedWorldMap, visit: Visit, from: Point): Point | undefined {
  const people = visit.walkedFor > LONG_WALK ? [] : [...town.players()].filter((p) => !p.inside).map((p) => p.position);
  if (visit.state === 'coming') {
    const { at } = visit;
    // Past where the horse will stand, so that it has followed them there.
    if (at && from.y === at.y && from.x > at.x && from.x <= at.x + 2) return { x: from.x - 1, y: from.y };
    if (at && from.x === at.x && from.y === at.y) return undefined;
    if (from.x < 0) return { x: from.x + 1, y: from.y };
    const stop = stopIn(town, map, people);
    visit.at = stop;
    return nextCell({ map, people, not: standOn(stop).slice(0, 2) }, from, { x: stop.x + 2, y: stop.y });
  }
  const { at, out } = WAY_OUT;
  if (from.x === at.x + out * PAST_EDGE) return undefined;
  if (from.x < 0 || from.x > at.x || (from.x === at.x && from.y === at.y)) return { x: from.x + 1, y: from.y };
  // Round the horse, which is where they came from.
  return nextCell({ map, people, not: visit.way.slice(-3, -1) }, from, at);
}

/** They walk on for `dt`. Answers whether they are where they go. */
function walk(town: VisitTown, map: SerializedWorldMap, visit: Visit, dt: number): boolean {
  visit.walkedFor += dt;
  const to = visit.walked + (dt / 1000) * SPEED;
  while (to >= visit.way.length - 1) {
    const [x, y] = visit.way[visit.way.length - 1];
    const next = nextOf(town, map, visit, { x, y });
    if (!next) {
      visit.walked = visit.way.length - 1;
      return true;
    }
    visit.way.push([next.x, next.y]);
  }
  visit.walked = to;
  return false;
}
