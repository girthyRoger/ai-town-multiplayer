// What a player saw a moment ago (town-9uw): anything that went out of their view is remembered for a little while,
// where they last saw it, so that `town move` finds it by name still. Nothing of how it is now is told from it.
//
// Only what is no longer in view is kept, noted as it goes out of view at the end of an engine step (Game.perceive);
// what is in view is found as it always was. It goes with the player when they leave the town, or die.
import { Infer, v } from 'convex/values';
import type { Point } from '../util/types';
import { DOOR, SOIL, STAIRS, ThingDef, ThingState, placeBy, theThing, thingDistance, thingRange } from './things';
import { Soil, fieldsInView } from './fields';
import { Stack, WATER } from './stacks';
import { STUMP, TREE, isFelled, isTree } from './trees';
import { waterInView } from './water';
import { canSeePlace, inSight, matchName } from './vision';
import { areaName, buildingOf, isUpstairs } from './areas';
import { kindFor } from './toldKinds';
import type { AreaDef, Place, SerializedWorldMap } from './worldMap';

/** For how long something is remembered from when it went out of view (the user's choice of 25 Dec 2026). */
export const REMEMBERED_MS = 60_000;

export const latelyValidator = v.object({
  what: v.union(v.literal('thing'), v.literal('place'), v.literal('player')),
  id: v.string(),
  // A thing: its kind.
  kind: v.optional(v.string()),
  // Where it was; a place's are the map's.
  cells: v.optional(v.array(v.array(v.number()))),
  // The room it was in; absent: out in the town.
  area: v.optional(v.string()),
  // When it was last in view.
  at: v.number(),
});
export type Lately = Infer<typeof latelyValidator>;

type Spot = { position: Point; inside?: string };
type Seen = {
  things: ThingDef[];
  states: Map<string, ThingState>;
  stacks: Iterable<Stack>;
  soil: Soil;
  places: Place[];
  map: SerializedWorldMap;
};

const thingSeen = (t: ThingDef, from: Spot) => t.area === from.inside && thingDistance(t, from.position).distance <= thingRange(t);

/** What went out of the viewer's view as they went from `was` to `now`: not what was taken or used up in view. */
function wentOut(was: Spot, now: Spot, seen: Seen, at: number): Lately[] {
  const out: Lately[] = [];
  const lost = (t: ThingDef) => thingSeen(t, was) && !thingSeen(t, now);
  const thing = (t: ThingDef, id = t.id) => out.push({ what: 'thing', id, kind: t.kind, cells: t.cells, ...(t.area ? { area: t.area } : {}), at });
  // Of the trees, and of the stumps, the nearest alone, as they are told (things.ts).
  const trees = new Map<string, ThingDef>();
  for (const t of seen.things) {
    if (!lost(t)) continue;
    if (!isTree(t)) {
      thing(t);
      continue;
    }
    const kind = isFelled(seen.states, t.id) ? STUMP : TREE;
    const known = trees.get(kind);
    if (!known || thingDistance(t, was.position).distance < thingDistance(known, was.position).distance) trees.set(kind, { ...t, kind });
  }
  for (const [kind, t] of trees) thing(t, kind);
  for (const s of seen.stacks) {
    const t: ThingDef = { id: s.id, kind: s.kind, cells: [[s.x, s.y]], area: s.area };
    if (lost(t)) thing(t);
  }
  // A field is seen whole with any of it in view, so one is out of view when none of it is.
  if (seen.soil.size) {
    const still = new Set(fieldsInView(seen.soil, now).flatMap((f) => f.plots.map((p) => p.id)));
    for (const { id, plots } of fieldsInView(seen.soil, was)) {
      if (!plots.some((p) => still.has(p.id))) thing({ id, kind: SOIL, cells: plots.map((p) => [p.x, p.y]) });
    }
  }
  const water = waterInView(seen.map, was);
  if (water && !waterInView(seen.map, now)) thing({ id: WATER, kind: WATER, cells: [[water.x, water.y]] });
  for (const p of seen.places) {
    if (!was.inside && canSeePlace(was.position, p) && (now.inside || !canSeePlace(now.position, p))) out.push({ what: 'place', id: p.id, at });
  }
  return out;
}

/** What a player remembers at the end of an engine step, given where everyone was at its start. */
export function rememberSeen(
  me: { id: string; position: Point; inside?: string; lately?: Lately[] },
  others: Array<{ id: string; position: Point; inside?: string }>,
  before: Map<string, Spot>,
  seen: Seen,
  at: number,
): Lately[] {
  const was = before.get(me.id);
  if (!was) return [];
  const moved = was.inside !== me.inside || was.position.x !== me.position.x || was.position.y !== me.position.y;
  const fresh = moved ? wentOut(was, me, seen, at) : [];
  const viewer = { ...me, position: was.position, inside: was.inside };
  for (const p of others) {
    const then = before.get(p.id);
    if (p.id === me.id || !then || !inSight(viewer, { id: p.id, ...then }) || inSight(me, p)) continue;
    fresh.push({ what: 'player', id: p.id, cells: [[Math.round(then.position.x), Math.round(then.position.y)]], ...(then.inside ? { area: then.inside } : {}), at });
  }
  // Back in view, it is found there; and goods whose spot is in view again and that are gone are not looked for there.
  const inViewAgain = (l: Lately) => {
    if (l.what === 'player') return others.some((p) => p.id === l.id && inSight(me, p));
    if (l.what === 'place') return !me.inside && seen.places.some((p) => p.id === l.id && canSeePlace(me.position, p));
    return thingSeen({ id: l.id, kind: l.kind!, cells: l.cells!, area: l.area }, me);
  };
  const isNew = new Set(fresh.map((l) => `${l.what} ${l.id}`));
  const kept = (me.lately ?? []).filter((l) => at - l.at < REMEMBERED_MS && !isNew.has(`${l.what} ${l.id}`) && !(moved || l.what === 'player' ? inViewAgain(l) : false));
  return [...kept, ...fresh];
}

export type Remembered = {
  what: Lately['what'];
  id: string;
  // Where the walk goes, in words, with how long ago it was seen; and as it is told while they walk, to them and on the page to anyone.
  name: string;
  label: string;
  cells: Array<{ x: number; y: number }>;
  // The kind of thing walked to, a door included.
  kind?: string;
};

/**
 * What a player saw lately by this name (`kind`: the kind of thing it names), and where to walk to for it: where it
 * was, or, when that is in another room or out in the town, the door on the way there. Of several, the nearest that is
 * in their own area; a name that fits two of them is asked about, as for what is in view.
 */
export function findRemembered(opts: {
  me: { position: Point; inside?: string; lately?: Lately[] };
  query: string;
  kind: string | null;
  now: number;
  nameOf: (playerId: string) => string | undefined;
  things: ThingDef[];
  places: Place[];
  areas?: AreaDef[];
  /** The contract of their CLI, for what it calls a thing. */
  contract?: string;
}): Remembered | { error: string } | undefined {
  const { me, now, things, places } = opts;
  const known = (me.lately ?? [])
    .filter((l) => now - l.at < REMEMBERED_MS && (opts.kind ? l.what === 'thing' && l.kind === opts.kind : l.what !== 'thing'))
    .flatMap((l) => {
      const cells = l.cells ?? places.find((p) => p.id === l.id)?.cells;
      const name = l.what === 'player' ? opts.nameOf(l.id) : l.what === 'place' ? places.find((p) => p.id === l.id)?.name : l.kind;
      return cells && name ? [{ l, cells, name }] : [];
    });
  const far = ({ l, cells }: (typeof known)[number]) => (l.area === me.inside ? thingDistance({ id: l.id, kind: '', cells }, me.position).distance : Infinity);
  const found = opts.kind ? known.sort((a, b) => (far(a) === far(b) ? b.l.at - a.l.at : far(a) - far(b))).slice(0, 1) : matchName(known, opts.query);
  if (found.length > 1) return { error: `"${opts.query.trim()}" could be ${found.map((f) => f.name).join(', ')}.` };
  if (!found.length) return undefined;
  const [{ l, cells, name }] = found;
  const seconds = Math.max(1, Math.round((now - l.at) / 1000));
  const ago = `${seconds} second${seconds === 1 ? '' : 's'} ago`;
  const asThing = { kind: l.kind!, near: placeBy({ cells, area: l.area }, places) };
  const it = l.what === 'thing' ? theThing(asThing, opts.contract) : name;
  if (l.area === me.inside) {
    const seen = l.what === 'player' ? `where you saw ${it}` : `${it} you saw`;
    return { what: l.what, id: l.id, name: `${seen} ${ago}`, label: l.what === 'player' ? `where ${it} was` : it, cells: cells.map(([x, y]) => ({ x, y })), kind: l.kind };
  }
  // From a room the way is out, or by the stairs, which are the only way from an upper floor; from the town, into the building it was in.
  const byStairs = isUpstairs(me.inside) || (!!me.inside && isUpstairs(l.area) && buildingOf(l.area) === me.inside);
  const door = things.find((t) => t.kind === (byStairs ? STAIRS : DOOR) && (me.inside ? t.area === me.inside : !t.area && t.leads === buildingOf(l.area)));
  if (!door) return undefined;
  // An older CLI knows the stairs as a door.
  const called = kindFor(opts.contract, door.kind) ?? DOOR;
  const label = `the ${called} to ${areaName(opts.areas, door.leads)}`;
  return {
    what: 'thing',
    id: door.id,
    name: `${label}: town ${called} ${called === STAIRS ? 'takes them' : 'goes through it'}, on the way to ${l.what === 'player' ? `where you saw ${it}` : `${it} you saw`} ${ago}`,
    label,
    cells: door.cells.map(([x, y]) => ({ x, y })),
    kind: door.kind,
  };
}
