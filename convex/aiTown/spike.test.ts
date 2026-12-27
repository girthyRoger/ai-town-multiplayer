// SPIKE (FND-0): blockers and rooms joined to the map while the town runs. Throwaway; the verdicts are in SPIKE-RESULT.md.
import { jest } from '@jest/globals';
import { defaultWorldMap } from '../map';
import { ISOLATION, areaAt, areaName } from './areas';
import { arrivalSpot } from './entrance';
import { visionEvents } from './eventLog';
import { Game } from './game';
import { applyMapRefresh, clearBlocked, inMainArea, isWalkable, worldMapsEqual } from './mapRefresh';
import { CLOSED, Placed, ROOMS_X, closedInPlace, fittingCorners, footprint, mapNow, openPatches, slotCorner, templateOf } from './mapNow';
import { SerializedPlayer } from './player';
import { thingWithinReach, thingsInView } from './things';
import { waterEdge } from './water';
import { pathPosition } from '../util/geometry';
import { SerializedWorldMap, WorldMap } from './worldMap';
import { walkTarget } from './vision';

const map = defaultWorldMap();
const templates = { bakery: templateOf(map, 'bakery'), 'west-house': templateOf(map, 'west-house') };
const NONE = new Map();
const TOWN = { x0: 0, y0: 0, x1: map.townWidth! - 1, y1: map.height - 1 };
const rows = (...placed: Placed[]) => new Map(placed.map((p) => [p.id, p]));
const key = (x: number, y: number) => `${x},${y}`;
const spots = fittingCorners(map, TOWN);
// A place with open ground two cells deep all round it, so that walks can be laid across it.
const [X, Y] = spots.find(([x, y]) => [-2, 6].every((dx) => [0, 1, 2, 3, 4, 5].every((dy) => inMainArea(map, { x: x + dx, y: y + dy }))))!;
const SMITHY: Placed = { id: `smithy:${X},${Y}`, kind: 'smithy', x: X, y: Y };
const covered = new Set(footprint(SMITHY).map(([x, y]) => key(x, y)));
const on = ({ x, y }: { x: number; y: number }) => covered.has(key(Math.floor(x), Math.floor(y)));

const person = (id: string, x: number, y: number, extra: Partial<SerializedPlayer> = {}): SerializedPlayer => ({
  id, human: `key-${id}`, lastInput: 0, position: { x, y }, facing: { dx: 1, dy: 0 }, speed: 0,
  hunger: { value: 100 }, social: { value: 100 }, energy: { value: 90 }, ...extra,
});

function town(players: SerializedPlayer[], world: object = {}, worldMap: SerializedWorldMap = map) {
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const game = new Game(engine, 'world' as any, {
    world: { nextId: 100, players, conversations: [], agents: [], ...world }, playerDescriptions: [], agentDescriptions: [], worldMap,
  });
  let now = 1000;
  const events: any[] = [];
  const p = (id: string) => game.world.players.get(id as any)!;
  const onOpenGround = () => {
    for (const q of game.world.players.values()) if (!isWalkable(game.worldMap, q.position)) throw new Error(`${q.id} is on blocked ground at ${JSON.stringify(q.position)}`);
  };
  const t = {
    game, p, events, now: () => now,
    input: (name: any, args: any) => game.handleInput(now, name, args),
    /** As the engine: a step a second, ticks of 16 ms; nobody is ever on blocked ground. */
    pass: (seconds: number, each: () => void = onOpenGround) => {
      for (let s = 0; s < seconds; s++) {
        game.beginStep(now);
        for (const end = now + 1000; now < end; ) {
          game.tick((now += 16));
          each();
        }
        events.push(...game.events.splice(0).map((e) => e.data));
      }
    },
    /** What the engine's `rejoin` would do: join, then clear the ground. */
    rejoin: (placed: Map<string, Placed>) => {
      game.worldMap.rejoin(placed, game.world.things, templates);
      return clearBlocked(game, now);
    },
  };
  return t;
}
const told = (events: any[], id: string) => events.filter((e) => e.playerId === id).map((e) => e.kind);

beforeEach(() => {
  for (const how of ['log', 'warn', 'debug'] as const) jest.spyOn(console, how).mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('Q1: a walk planned before a blocker stood', () => {
  test('is planned again: across, into and out of the footprint; nobody is on it at any tick, nobody is stuck, and all arrive', () => {
    const mid = Y + 2;
    const t = town([person('p:1', X - 2, mid), person('p:2', X + 1, mid + 1), person('p:3', X + 6, mid), person('p:4', X + 6, Y + 5)]);
    t.input('moveTo', { playerId: 'p:1', destination: { x: X + 6, y: Y } });
    t.input('moveTo', { playerId: 'p:2', destination: { x: X - 2, y: Y + 5 } });
    t.input('moveTo', { playerId: 'p:3', destination: { x: X + 2, y: mid } });
    t.pass(1, () => {});
    // p:1 is still short of it, p:2 and p:3 are under way.
    expect([1, 2, 3].map((n) => t.p(`p:${n}`).pathfinding?.state.kind)).toEqual(['moving', 'moving', 'moving']);
    const plan = t.rejoin(rows(SMITHY));
    expect(plan.replan).toEqual(['p:1', 'p:2', 'p:3']);
    t.pass(40);
    expect([1, 2, 3, 4].map((n) => t.p(`p:${n}`).pathfinding)).toEqual([undefined, undefined, undefined, undefined]);
    expect(t.p('p:1').position).toEqual({ x: X + 6, y: Y });
    expect(t.p('p:2').position).toEqual({ x: X - 2, y: Y + 5 });
    // Sent to a cell that is under it now: at the open cell nearest to it, and told that they arrived, there.
    expect(on(t.p('p:3').position)).toBe(false);
    const at = t.events.filter((e) => e.playerId === 'p:3');
    expect(at.map((e) => e.kind)).toEqual(['arrived']);
    expect(at[0].destination).toEqual(t.p('p:3').position);
    expect(at[0].destination).not.toEqual({ x: X + 2, y: mid });
    expect(told(t.events, 'p:1')).toEqual(['arrived']);
  });

  test('without the clearing, the walker stops at the wall and plans again by themselves; who stood inside gets out only if they walk', () => {
    const t = town([person('p:1', X - 2, Y + 2), person('p:2', X + 2, Y + 2)]);
    t.input('moveTo', { playerId: 'p:1', destination: { x: X + 6, y: Y + 2 } });
    t.pass(1, () => {});
    t.game.worldMap.rejoin(rows(SMITHY), t.game.world.things, templates);
    t.pass(40, () => { if (on(t.p('p:1').position)) throw new Error('walked through it'); });
    expect(t.p('p:1').position).toEqual({ x: X + 6, y: Y + 2 });
    expect(on(t.p('p:2').position)).toBe(true);
  });

  test('a crowd crossing it (measured): nobody is ever on blocked ground; it goes no worse built as they walk than built before; some dance in its one-cell gaps', () => {
    const free: Array<{ x: number; y: number }> = [];
    for (let x = X - 6; x < X + 11; x++) for (let y = Y - 6; y < Y + 12; y++) if (inMainArea(map, { x, y }) && !covered.has(key(x, y))) free.push({ x, y });
    const crowd = (n: number, seed0: number, how: 'never' | 'before' | 'midway') => {
      let seed = seed0 * 7919;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const cells = [...free].map((c) => ({ c, r: random() })).sort((p, q) => p.r - q.r).map(({ c }) => c).slice(0, 2 * n);
      jest.spyOn(Math, 'random').mockImplementation(random);
      const t = town(cells.slice(0, n).map((c, i) => person(`p:${i + 1}`, c.x, c.y)));
      if (how === 'before') t.rejoin(rows(SMITHY));
      for (let i = 0; i < n; i++) t.input('moveTo', { playerId: `p:${i + 1}`, destination: cells[n + i] });
      t.pass(2, () => {});
      if (how === 'midway') t.rejoin(rows(SMITHY));
      let seconds = 2;
      // The engine itself can stop: see 'a route of next to no length'.
      let crashed = 0;
      try {
        for (; seconds < 200 && [...t.game.world.players.values()].some((p) => p.pathfinding); seconds++) t.pass(1);
      } catch (e: any) {
        if (!e.message.startsWith('NaN position')) throw e;
        crashed = 1;
      }
      const ends = t.events.filter((e) => ['arrived', 'stopped'].includes(e.kind));
      const there = cells.slice(0, n).filter((_, i) => { const at = t.p(`p:${i + 1}`).position; return at.x === cells[n + i].x && at.y === cells[n + i].y; }).length;
      return { crashed, walking: crashed ? 0 : [...t.game.world.players.values()].filter((p) => p.pathfinding).length, told: ends.length, there, blocked: ends.filter((e) => e.reason === 'blocked').length, unreachable: ends.filter((e) => e.reason === 'unreachable').length, seconds };
    };
    for (const n of [4, 16])
      for (const how of ['never', 'before', 'midway'] as const) {
        const runs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((seed) => crowd(n, seed, how));
        const sum = (k: keyof (typeof runs)[number]) => runs.reduce((total, r) => total + r[k], 0);
        report('crowd', { n, how, runs: 10, crashed: sum('crashed'), walks: 10 * n, stillWalking: sum('walking'), told: sum('told'), there: sum('there'), blocked: sum('blocked'), unreachable: sum('unreachable'), longest: Math.max(...runs.map((r) => r.seconds)) });
        if (how === 'never') expect(sum('walking')).toBe(0);
      }
  });

  test('BREAKS, and could before: a route that takes no time has no position, and the engine throws on it', () => {
    // As it came up in the crowd: re-planned from a rounding error short of the cell they end at.
    const path: any = [[8, 2.9999999999999987, 0, 1, 16888], [8, 3, 0, 1, 16888]];
    expect(pathPosition(path, 16888).position.x).toBeNaN();
    const t = town([person('p:1', X, Y)]);
    t.p('p:1').pathfinding = { destination: { x: X + 2, y: Y }, started: 1000, state: { kind: 'moving', path: [[X, Y, 0, 1, 1016], [X, Y, 0, 1, 1016]] } } as any;
    t.game.beginStep(1000);
    expect(() => t.game.tick(1016)).toThrow('NaN position');
  });

  test('the ring rule keeps the town whole: at every place where a building fits, only its own cells leave the main area; without the ring some places cut the town', () => {
    const main = (m: SerializedWorldMap) => {
      const out = new Set<string>();
      for (let x = 0; x <= TOWN.x1; x++) for (let y = 0; y <= TOWN.y1; y++) if (inMainArea(m, { x, y })) out.add(key(x, y));
      return out;
    };
    const before = main(map);
    const cut = ([x, y]: number[]) => {
      const p: Placed = { id: 'b', kind: 'smithy', x, y };
      const after = main(mapNow(map, rows(p), NONE));
      const own = new Set(footprint(p).map(([cx, cy]) => key(cx, cy)));
      return [...before].some((c) => !own.has(c) && !after.has(c));
    };
    const outside = spots.filter(([x, y]) => !before.has(key(x, y)));
    expect(spots.filter(cut)).toEqual([]);
    // Walkable footprints whose ring is broken.
    const noRing: number[][] = [];
    for (let x = 0; x < 60; x++) for (let y = 0; y < 43; y++)
      if (!spots.some(([a, b]) => a === x && b === y) && footprint({ kind: 'smithy', x, y }).every(([a, b]) => before.has(key(a, b)))) noRing.push([x, y]);
    report('ring', { fitting: spots.length, fittingOutsideMainArea: outside.length, noRing: noRing.length, noRingThatCut: noRing.filter(cut).length });
    expect(outside).toEqual([]);
    expect(noRing.filter(cut).length).toBeGreaterThan(0);
  });
});

describe('Q2: the caches keyed on objectTiles', () => {
  const fresh = (m: SerializedWorldMap) => ({ ...m, objectTiles: structuredClone(m.objectTiles) });
  const town64 = (m: SerializedWorldMap) => Array.from({ length: 64 * 48 }, (_, i) => inMainArea(m, { x: Math.floor(i / 48), y: i % 48 }));

  test('are right after adding and after removing, whichever was asked first; the outer array is new when a blocker comes and the committed one when the last goes', () => {
    const w = new WorldMap(map);
    const committed = w.objectTiles;
    // By the pond, on ground its edge is reached from: it takes bank away.
    const wet = waterEdge(w);
    town64(w);
    const near = spots.map((s) => ({ s, d: Math.min(...wet.map((e) => Math.hypot(e.x - s[0] - 2, e.y - s[1] - 3))) })).sort((a, b) => a.d - b.d)[0].s;
    const p: Placed = { id: 'b', kind: 'smithy', x: near[0], y: near[1] };
    w.rejoin(rows(p), NONE);
    expect(w.objectTiles).not.toBe(committed);
    expect(w.objectTiles[0].filter((c, x) => c !== committed[0][x])).toHaveLength(5);
    expect(town64(w)).toEqual(town64(fresh(w)));
    expect(waterEdge(w)).toEqual(waterEdge(fresh(w)));
    expect(inMainArea(w, { x: near[0], y: near[1] })).toBe(false);
    w.rejoin(new Map(), NONE);
    expect(w.objectTiles).toBe(committed);
    expect(waterEdge(w)).toBe(wet);
    expect(town64(w)).toEqual(town64(fresh(w)));
    // The committed map is untouched by all of it.
    expect(worldMapsEqual(w.serialize(), defaultWorldMap())).toBe(true);
  });

  test('are wrong if a column is changed in place, or if only a column is new: it is the outer array that counts', () => {
    const m = fresh(map);
    town64(m);
    closedInPlace(m.objectTiles, footprint(SMITHY));
    expect(isWalkable(m, { x: X, y: Y })).toBe(false);
    expect(inMainArea(m, { x: X, y: Y })).toBe(true);
    const n = fresh(map);
    town64(n);
    n.objectTiles[0][X] = n.objectTiles[0][X].map(() => CLOSED);
    expect(inMainArea(n, { x: X, y: Y })).toBe(true);
    expect(inMainArea({ ...n, objectTiles: [...n.objectTiles] }, { x: X, y: Y })).toBe(false);
  });

  test('a site blocks nothing: the same layers, a thing on its cells', () => {
    const m = mapNow(map, rows({ ...SMITHY, site: true }), NONE);
    expect(m.objectTiles).toBe(map.objectTiles);
    expect(m.bgTiles).toBe(map.bgTiles);
    expect(m.things!.at(-1)).toMatchObject({ kind: 'building site' });
  });

  test('a tree felled and a building standing at once: both count, and each goes without the other', () => {
    const tree = map.things!.find((t) => t.kind === 'tree' && t.cells.every(([x, y]) => !covered.has(key(x, y))))!;
    const [tx, ty] = tree.cells[0];
    const states = new Map([[tree.id, { id: tree.id, felledFor: 5 }]]);
    const w = new WorldMap(map);
    const at = () => [isWalkable(w, { x: tx, y: ty }), isWalkable(w, { x: X, y: Y })];
    w.rejoin(rows(SMITHY), states);
    expect(at()).toEqual([true, false]);
    w.setFelled(new Map());
    expect(at()).toEqual([false, false]);
    w.rejoin(new Map(), states);
    expect(at()).toEqual([true, true]);
  });
});

describe('Q3: what clearBlocked does as it stands', () => {
  test('players and stacks go to the nearest free cells; nobody is told, and what they were at goes on unless the caller ends it', () => {
    const stack = (kind: string, count: number, x: number, y: number) => ({ id: `stack:${x},${y}`, kind, count, x, y });
    const t = town(
      [
        person('p:1', X + 2, Y + 2),
        person('p:2', X + 2, Y + 3, { sleep: { on: 'ground', since: 0 }, energy: { value: 20 } }),
        person('p:3', X, Y + 4, { eating: { breadLeft: 5000 } }),
        person('p:4', X + 3, Y + 3),
      ],
      { stacks: [stack('wood', 10, X + 1, Y + 1), stack('wheat', 3, X + 4, Y + 5)] },
    );
    t.input('till', { playerId: 'p:4', count: 3 });
    expect(t.p('p:4').tilling).toBeDefined();
    const plan = t.rejoin(rows(SMITHY));
    expect(plan.relocations.map((r) => r.playerId)).toEqual(['p:1', 'p:2', 'p:3', 'p:4']);
    for (const p of t.game.world.players.values()) expect([p.id, isWalkable(t.game.worldMap, p.position)]).toEqual([p.id, true]);
    const lying = [...t.game.world.stacks.values()];
    expect(lying.map(({ kind, count }) => [kind, count]).sort()).toEqual([['wheat', 3], ['wood', 10]]);
    for (const s of lying) expect([s.id, isWalkable(t.game.worldMap, s)]).toEqual([`stack:${s.x},${s.y}`, true]);
    expect(t.game.events).toEqual([]);
    // Still at all of it: forest.ts `treesStand` ends eating and work for those it moves; clearBlocked does not.
    expect([!!t.p('p:2').sleep, !!t.p('p:3').eating, !!t.p('p:4').tilling]).toEqual([true, true, true]);
    report('moved', plan.relocations.map((r) => Math.hypot(r.to.x - r.from.x, r.to.y - r.from.y)));
    // The run of tilling passes over cells that are under the building now.
    t.pass(30);
    expect([...t.game.world.soil.values()].filter((s) => covered.has(key(s.x, s.y)))).toEqual([]);
  });

  test('two who talk on it can be put on two sides of it, too far apart to talk, and they talk on: nothing ends it', () => {
    const apart = (a: number[], b: number[]) => {
      const t = town([person('p:1', a[0], a[1]), person('p:2', b[0], b[1])], {
        conversations: [{ id: 'c:1', creator: 'p:1', created: 0, numMessages: 0, participants: ['p:1', 'p:2'].map((playerId) => ({ playerId, invited: 0, status: { kind: 'participating', started: 1000 } })) }],
      });
      t.rejoin(rows(SMITHY));
      const [p, q] = [t.p('p:1').position, t.p('p:2').position];
      return { t, far: Math.hypot(p.x - q.x, p.y - q.y) };
    };
    const cells = footprint(SMITHY);
    const pairs = cells.flatMap((a) => cells.filter((b) => b[0] - a[0] + b[1] - a[1] === 1 && b[0] >= a[0] && b[1] >= a[1]).map((b) => apart(a, b)));
    const worst = pairs.sort((a, b) => b.far - a.far)[0];
    report('talkers', { pairs: pairs.length, tooFar: pairs.filter((p) => p.far > 1.5).length, worst: worst.far });
    expect(worst.far).toBeGreaterThan(1.5);
    worst.t.pass(5);
    expect(worst.t.game.world.conversations.size).toBe(1);
  });
});

describe('Q4: a room joined in memory', () => {
  const far = spots.filter(([x, y]) => Math.abs(x - X) > 7 || Math.abs(y - Y) > 9);
  const [hx, hy] = far.find(([x, y]) => footprint({ kind: 'house', x, y }).every(([a, b]) => isWalkable(map, { x: a, y: b })) && isWalkable(map, { x: x + 3, y: y + 7 }))!;
  const A: Placed = { ...SMITHY, room: 0 };
  const B: Placed = { id: `house:${hx},${hy}`, kind: 'house', x: hx, y: hy, room: 1 };
  const placed = rows(A, B);
  const joined = mapNow(map, placed, NONE, templates);
  const door = (id: string) => joined.things!.find((t) => t.id === id)!;
  const outside = { x: X + 1, y: Y + 6 };

  test('is the room it was made from, tile by tile, in every layer, at x >= 120; nothing between is walkable', () => {
    expect(joined.width).toBe(133);
    for (const [area, from] of [[A.id, 'bakery'], [B.id, 'west-house']]) {
      const [[x0, y0, x1, y1], [fx, fy]] = [joined.areas!.find((a) => a.id === area)!.rect, map.areas!.find((a) => a.id === from)!.rect];
      expect(x0).toBeGreaterThanOrEqual(ROOMS_X);
      for (const layers of ['bgTiles', 'objectTiles'] as const)
        for (const [l, layer] of joined[layers].entries())
          for (let x = x0; x <= x1; x++) expect(layer[x].slice(y0, y1 + 1)).toEqual(map[layers][l][x - x0 + fx].slice(fy, fy + y1 - y0 + 1));
    }
    for (const layers of [joined.bgTiles, joined.objectTiles]) for (const layer of layers) expect([layer.length, new Set(layer.map((c) => c.length)).size]).toEqual([133, 1]);
    for (let x = 64; x < joined.width; x++) for (let y = 0; y < 48; y++) if (isWalkable(joined, { x, y })) expect([x, y, !!areaAt(joined.areas, { x, y })]).toEqual([x, y, true]);
  });

  test('its door leads in and out; inside, walks find their way and end at the wall; only that room is seen; another, and the town, are apart', () => {
    const t = town([person('p:1', outside.x, outside.y), person('p:2', hx + 3, hy + 7), person('p:3', outside.x + 1, outside.y + 1)]);
    t.rejoin(placed);
    const saves = [t.game.world.serialize()];
    t.input('useDoor', { playerId: 'p:1' });
    t.input('useDoor', { playerId: 'p:2' });
    expect(t.p('p:1')).toMatchObject({ inside: A.id, position: { x: door(`door:${A.id}:in`).to![0], y: door(`door:${A.id}:in`).to![1] } });
    expect(t.p('p:2')).toMatchObject({ inside: B.id });
    // p:3 saw them go: told by the building's name.
    expect(t.game.events.map((e) => e.data)).toMatchObject([{ kind: 'door', viewer: 'p:3', other: 'p:1', way: 'in', seen: 'leaving', place: A.id }]);
    saves.push(t.game.world.serialize());
    // Out of view of who stayed outside, and never in view of each other.
    expect(visionEvents(saves[0], saves[1]).map((e) => e.data)).toMatchObject([{ kind: 'outOfView', viewer: 'p:1', other: 'p:3' }, { kind: 'outOfView', viewer: 'p:3', other: 'p:1' }]);
    // To the far corner of the room.
    const [x0, y0, x1, y1] = joined.areas!.find((a) => a.id === A.id)!.rect;
    const floor: Array<{ x: number; y: number }> = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (isWalkable(joined, { x, y })) floor.push({ x, y });
    expect(walkTarget(joined, t.p('p:1').position, floor[0])).toEqual({ ...floor[0], reachable: true });
    t.input('moveTo', { playerId: 'p:1', destination: floor[0] });
    t.pass(15);
    expect(t.p('p:1').position).toEqual(floor[0]);
    // To the town, without the door: no way.
    t.input('moveTo', { playerId: 'p:1', destination: { x: 30, y: 28 } });
    t.pass(15);
    expect([areaAt(joined.areas, t.p('p:1').position)?.id, t.p('p:1').inside]).toEqual([A.id, A.id]);
    const sees = (id: string) =>
      thingsInView({
        from: t.p(id).position, inside: t.p(id).inside, things: t.game.worldMap.things, states: new Map(), places: t.game.worldMap.places, eaterOf: () => undefined,
        nameOf: (q) => q, canSeePlayer: () => false, areaName: (a) => areaName(t.game.worldMap.areas, a),
      });
    expect(new Set(sees('p:1').map((s) => t.game.worldMap.things.find((x) => x.id === s.id)!.area))).toEqual(new Set([A.id]));
    expect(sees('p:1').map((s) => s.kind).sort()).toEqual(['barrel', 'barrel', 'bookshelf', 'chest', 'door', 'oven']);
    expect(sees('p:2').map((s) => s.kind).sort()).toEqual(['bed', 'bed', 'bed', 'door']);
    expect(sees('p:3').find((s) => s.kind === 'door')).toMatchObject({ state: 'in', leadsTo: A.id });
    // And out again.
    t.p('p:1').position = { x: door(`door:${A.id}:in`).to![0], y: door(`door:${A.id}:in`).to![1] };
    t.input('useDoor', { playerId: 'p:1' });
    expect([t.p('p:1').inside, t.p('p:1').position]).toEqual([undefined, outside]);
  });

  test('goods dropped, a stack placed and a bed slept in: all in the room', () => {
    const bed = joined.things!.find((t) => t.kind === 'bed' && t.area === B.id)!;
    const at = { x: bed.cells[1][0] + 1, y: bed.cells[1][1] };
    const t = town([person('p:1', at.x, at.y, { inside: B.id, energy: { value: 30 }, carrying: { kind: 'wheat', count: 4 } })]);
    t.rejoin(placed);
    t.input('sleep', { playerId: 'p:1' });
    expect(t.p('p:1').sleep).toMatchObject({ on: 'bed', thingId: bed.id });
    expect([...t.game.world.stacks.values()]).toMatchObject([{ kind: 'wheat', count: 4, area: B.id }]);
  });

  test('rooms lie further apart than anyone sees, whichever layout is in which of slots 0 to 40, and so do the committed strip and the town', () => {
    const cellsOf = (x0: number, y0: number, w: number, h: number, m = map) => {
      const out: number[][] = [];
      for (let x = x0; x < x0 + w; x++) for (let y = y0; y < y0 + h; y++) if (isWalkable(m, { x, y })) out.push([x, y]);
      return out;
    };
    const layout = (id: string) => {
      const [x0, y0, x1, y1] = map.areas!.find((a) => a.id === id)!.rect;
      // Beds too: a sleeper lies on one.
      const beds = map.things!.filter((t) => t.area === id && ['bed', 'draughts table'].includes(t.kind)).flatMap((t) => t.cells);
      return [...cellsOf(x0, y0, x1 - x0 + 1, y1 - y0 + 1), ...beds].map(([x, y]) => [x - x0, y - y0]);
    };
    const layouts = ['bakery', 'west-house', 'east-house'].map(layout);
    const gap = (a: number[][], b: number[][]) => Math.min(...a.flatMap(([x, y]) => b.map(([p, q]) => Math.hypot(x - p, y - q))));
    const place = (cells: number[][], slot: number) => cells.map(([x, y]) => [x + slotCorner(slot).x, y + slotCorner(slot).y]);
    let nearest = Infinity;
    for (let s = 0; s <= 40; s++) for (let r = s + 1; r <= Math.min(40, s + 4); r++) for (const a of layouts) for (const b of layouts) nearest = Math.min(nearest, gap(place(a, s), place(b, r)));
    const strip = cellsOf(64, 0, 44, 48);
    const toStrip = Math.min(...layouts.flatMap((a) => [0, 1].map((s) => gap(place(a, s), strip))));
    const spread = layouts.map((l) => [Math.max(...l.map(([x]) => x)) - Math.min(...l.map(([x]) => x)) + 1, Math.max(...l.map(([, y]) => y)) - Math.min(...l.map(([, y]) => y)) + 1]);
    report('isolation', { ISOLATION, nearest, toStrip, spread });
    expect(nearest).toBeGreaterThan(ISOLATION);
    expect(toStrip).toBeGreaterThan(ISOLATION);
  });

  test('BREAKS: who comes in is put by the width of the grid: with forty rooms most arrive at one end of the town', () => {
    const many = new Map(Array.from({ length: 40 }, (_, i) => [`r${i}`, { id: `r${i}`, kind: 'smithy', x: X, y: Y, room: i }] as const));
    let seed = 7;
    jest.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
    const arrivals = (placedNow: Map<string, Placed>, shown?: number) => {
      const t = town([]);
      t.rejoin(placedNow);
      if (shown) t.game.worldMap.width = shown;
      return Array.from({ length: 300 }, () => arrivalSpot(t.game, 1000)!);
    };
    const most = (cells: Array<{ x: number; y: number }>) => Math.max(...[...cells.reduce((n, c) => n.set(key(c.x, c.y), (n.get(key(c.x, c.y)) ?? 0) + 1), new Map<string, number>()).values()]) / cells.length;
    const [today, wide, fixed] = [most(arrivals(new Map())), most(arrivals(many)), most(arrivals(many, 64))];
    report('arrivals on the commonest cell', { today, wide, fixed });
    expect(today).toBeLessThan(0.1);
    expect(wide).toBeGreaterThan(0.2);
    expect(fixed).toBeLessThan(0.05);
  });

  test('BREAKS: a building goes with someone, a sleeper and goods in it: put out first, or they are left in nowhere, and a new room on the slot takes the goods over', () => {
    const [ex, ey] = door(`door:${B.id}:in`).to!;
    const bed = joined.things!.find((t) => t.kind === 'bed' && t.area === B.id)!;
    const t = town(
      [person('p:1', ex, ey, { inside: B.id }), person('p:2', bed.cells[0][0], bed.cells[0][1], { inside: B.id, energy: { value: 20 }, sleep: { on: 'bed', thingId: bed.id, since: 0, from: { x: ex, y: ey } } })],
      { stacks: [{ id: `stack:${ex - 1},${ey}`, kind: 'wheat', count: 2, x: ex - 1, y: ey, area: B.id }] },
    );
    t.rejoin(placed);
    const plan = t.rejoin(rows(A));
    // Nothing can be found for them in an area that is no more.
    expect(plan.relocations).toEqual([]);
    expect([t.p('p:1').inside, isWalkable(t.game.worldMap, t.p('p:1').position)]).toEqual([B.id, false]);
    expect(() => t.input('useDoor', { playerId: 'p:1' })).toThrow('No door within reach');
    expect([...t.game.world.stacks.values()]).toMatchObject([{ area: B.id, count: 2 }]);
    // The slot is given to another building: the goods lie on its floor, by cell, but in no area anyone is in.
    const C: Placed = { id: 'house:new', kind: 'house', x: 1, y: 1, room: 1 };
    t.rejoin(rows(A, C));
    expect(areaAt(t.game.worldMap.areas, { x: ex - 1, y: ey })?.id).toBe(C.id);
    expect([...t.game.world.stacks.values()][0].area).toBe(B.id);
  });

  test('BREAKS: a map refresh makes a new WorldMap: with nothing joined, who is in a room is out of bounds; joined before the ground is cleared, they stay', () => {
    const [ex, ey] = door(`door:${A.id}:in`).to!;
    const refreshed = { ...map, places: map.places!.slice(1) };
    const t = town([person('p:1', ex, ey, { inside: A.id })]);
    t.rejoin(placed);
    applyMapRefresh(t.game, 1000, refreshed);
    expect([t.game.worldMap.width, isWalkable(t.game.worldMap, t.p('p:1').position)]).toEqual([108, false]);
    // As it has to be: joined where `setFelled` is called now (mapRefresh.ts), before clearBlocked.
    const u = town([person('p:1', ex, ey, { inside: A.id })]);
    u.rejoin(placed);
    const next = new WorldMap(refreshed);
    next.rejoin(placed, u.game.world.things, templates);
    u.game.worldMap = next;
    expect(clearBlocked(u.game, 1000)).toEqual({ relocations: [], replan: [] });
    expect(isWalkable(next, u.p('p:1').position)).toBe(true);
  });

  test('what is saved is the committed map, whatever is joined, so a refresh to it is no change', () => {
    const t = town([]);
    t.rejoin(placed);
    expect(worldMapsEqual(t.game.worldMap.serialize(), defaultWorldMap())).toBe(true);
    expect(applyMapRefresh(t.game, 1000, defaultWorldMap())).toMatchObject({ changed: false });
    t.game.descriptionsModified = true;
    expect(t.game.takeDiff().worldMap!.width).toBe(108);
  });

  test('columns shared by the empty strip stay shared in a structuredClone: a write to one is a write to all', () => {
    const copy = structuredClone(joined.objectTiles);
    copy[0][110][3] = -1;
    expect(copy[0][111][3]).toBe(-1);
  });

  test('two doors within reach at once: the nearest is used', () => {
    expect(thingWithinReach(joined.things!, 'door', { position: outside })?.id).toBe(`door:${A.id}:in`);
  });
});

describe('openPatches', () => {
  const plain = (cells: number[][]) => cells.map(([x, y]) => key(x, y)).sort();
  test('agrees with groundProblem on the whole town, and tells rectangles that hold only fitting ground', async () => {
    const { groundProblem } = await import('./farming');
    const view = { ...TOWN };
    expect(plain(fittingCorners(map, view, new Set(), [5, 6], (x, y) => !!groundProblem(map, x, y)))).toEqual(plain(spots));
    const patches = openPatches(map, { x0: X - 12, y0: Y - 12, x1: X + 12, y1: Y + 12 });
    expect(patches.length).toBeGreaterThan(0);
    for (const { x0, y0, x1, y1 } of patches) {
      expect(x1 - x0).toBeGreaterThanOrEqual(4);
      expect(y1 - y0).toBeGreaterThanOrEqual(5);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) expect(groundProblem(map, x, y)).toBeUndefined();
    }
    // Told in a patch, is every corner in it a place that fits?
    const fits = new Set(plain(spots));
    const wrong = patches.flatMap(({ x0, y0, x1, y1 }) => {
      const out: string[] = [];
      for (let x = x0; x + 4 <= x1; x++) for (let y = y0; y + 5 <= y1; y++) if (!fits.has(key(x, y))) out.push(key(x, y));
      return out;
    });
    report('corners in patches that do not fit', wrong.length);
  });
});

function report(what: string, value: unknown) {
  process.stdout.write(`SPIKE ${what}: ${JSON.stringify(value)}\n`);
}
