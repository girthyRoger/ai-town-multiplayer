// Felled trees, and what players build where they stood (town-beo): a tree does not grow back where it would be in the way.
import { BUILDS, footprint } from './builds';
import { LAPSES_AFTER } from './building';
import { Box, Cells, boxCells } from './cells';
import { DAY_MS } from './clock';
import { Game } from './game';
import { gapRound, treesInTheWay } from './gap';
import { GroundTown, misfits, openPatches } from './ground';
import { mapNow } from './mapNow';
import { applyMapRefresh, isWalkable } from './mapRefresh';
import { Placed, finishPlaced, removePlaced } from './placed';
import { NOW, map, person, placedTown, standing } from './placedTown.forTests';
import { FLOWERS, tileProps, topTile } from './tileClasses';
import { TREE_REGROW_MS, isFelled, isTree } from './trees';
import type { ThingState } from './things';

const NONE = new Map();
const trees = map.things!.filter(isTree);
const felled = (ids: Iterable<string>, felledFor = 5) => new Map<string, ThingState>([...ids].map((id) => [id, { id, felledFor }]));
const CLEARED = { map: mapNow(map, NONE, felled(trees.map((t) => t.id))), soil: NONE };
const HELD_GROUND = { brought: [], done: 0 };

// Parts of the town, for to ask of every corner in it takes long: the woods in the north-west, and the green in the east.
const WOODS = { x0: 0, y0: 0, x1: 17, y1: 16 };
const GREEN = { x0: 40, y0: 20, x1: 60, y1: 30 };
const cornersOf = (kind: string, on: GroundTown, box: Box) => boxCells(box).map(([x, y]) => ({ x, y })).filter((corner) => !misfits(kind, corner, on).length);
const treesOn = (cells: Cells) => trees.filter((t) => t.cells.some(([tx, ty]) => cells.some(([x, y]) => x === tx && y === ty))).map((t) => t.id);
/** Where something fits only once trees are felled, and the trees that have to be: some on its ground, and some only in the gap. */
const clearings = (kind: string) =>
  cornersOf(kind, CLEARED, WOODS).flatMap(({ x, y }) => {
    const under = treesOn(footprint({ kind, x, y }));
    const inGap = treesOn(gapRound({ kind, x, y })).filter((id) => !under.includes(id));
    return under.length && inGap.length ? [{ x, y, under, inGap }] : [];
  });
const [LOT] = clearings('house');
const HOUSE = { kind: 'house', x: LOT.x, y: LOT.y };
const NEAR = [...LOT.under, ...LOT.inGap];
const FAR = trees.find((t) => !treesInTheWay(map.things!, standing(HOUSE)).has(t.id))!.id;

/** The town with these trees felled, for `left` of game time yet, and something there. */
function town(placed: Map<string, Placed> = new Map(), left = 1000, ids = [...NEAR, FAR]) {
  const t = placedTown([person('p:1', 40, 30)], { placed, world: { things: [...felled(ids, left).values()] } });
  return {
    ...t,
    down: () => ids.filter((id) => isFelled(t.game.world.things, id)),
    left: (id: string) => t.game.world.things.get(id)?.felledFor,
    /** Game time passes at once for all that has a time of its own. */
    skip: (ms: number) => t.game.happened(t.game.world.tickThings(ms, t.game.worldMap.heldTrees)),
  };
}

test('the trees held back are those that, standing, `misfits` would find in the way of what is there, and no others', () => {
  for (const kind of ['house', 'smithy', 'sawmill', 'fire pit']) {
    for (const { x, y } of clearings(kind).filter((_, i) => i % 9 === 0)) {
      const held = treesInTheWay(map.things!, standing({ kind, x, y }));
      expect(held.size).toBeGreaterThan(0);
      for (const { id, cells: [[tx, ty]] } of trees) {
        // One further off is not asked about: there are many.
        if (!held.has(id) && (Math.abs(tx - x) > 9 || Math.abs(ty - y) > 9)) continue;
        const standsAgain = mapNow(map, NONE, felled(trees.filter((t) => t.id !== id).map((t) => t.id)));
        expect([kind, x, y, id, misfits(kind, { x, y }, { map: standsAgain, soil: NONE }).length > 0]).toEqual([kind, x, y, id, held.has(id)]);
      }
    }
  }
});

test('nothing fits there while the trees stand; with them felled, whoever felled them, the ground is held, and is told of as open', () => {
  const uncut = placedTown([person('p:1', LOT.x - 1, LOT.y - 1)]);
  expect(() => uncut.input('placeSite', { playerId: 'p:1', ...HOUSE })).toThrow("Can't placeSite: misfit");
  const t = placedTown([person('p:1', LOT.x - 1, LOT.y - 1)], { world: { things: [...felled(NEAR).values()] } });
  const here = { x0: LOT.x, y0: LOT.y, x1: LOT.x, y1: LOT.y };
  expect([uncut, t].map(({ game }) => openPatches(here, { map: game.worldMap, soil: NONE }).length)).toEqual([0, 1]);
  t.input('placeSite', { playerId: 'p:1', ...HOUSE });
  expect([...t.game.world.placed.values()]).toMatchObject([{ ...HOUSE, site: HELD_GROUND }]);
  expect(openPatches(here, { map: t.game.worldMap, soil: NONE })).toEqual([]);
});

describe.each([['stands', undefined], ['is being built', HELD_GROUND]])('while something %s', (_what, site) => {
  const built = () => standing({ ...HOUSE, site });

  test('no tree grows back on its ground or in the gap round it, and one further off does', () => {
    const t = town(built());
    t.pass(2);
    expect(t.down()).toEqual(NEAR);
    // The way to its door, and all round it, is open.
    for (const [x, y] of gapRound(HOUSE)) expect([x, y, isWalkable(t.game.worldMap, { x, y })]).toEqual([x, y, true]);
  });

  test('once it is gone they grow back as they would from then on: 14 town days later, and no sooner', () => {
    const t = town(built());
    t.pass(1);
    removePlaced(t.game.world, `house:${LOT.x},${LOT.y}`);
    t.game.rejoin('opened');
    expect(NEAR.map(t.left)).toEqual(NEAR.map(() => TREE_REGROW_MS));
    t.skip(TREE_REGROW_MS - 1);
    expect(t.down()).toEqual(NEAR);
    t.skip(1);
    expect(t.down()).toEqual([]);
    expect(isWalkable(t.game.worldMap, { x: LOT.x, y: LOT.y })).toBe(isWalkable(map, { x: LOT.x, y: LOT.y }));
  });

  test('a host cannot have one stand again there', () => {
    const t = town(built());
    for (const id of NEAR) expect(() => t.input('setTree', { thingId: id, felled: false })).toThrow(/No tree|Something was built in the way of/);
    t.input('setTree', { thingId: FAR, felled: false });
    expect(t.down()).toEqual(NEAR);
  });

  test('a new map leaves it there; one with a tree of its own on that ground does not', () => {
    const t = town(built());
    const renamed = { ...map, places: map.places!.slice(1) };
    expect(applyMapRefresh(t.game, NOW, renamed)).toMatchObject({ changed: true, takenDown: [] });
    t.pass(2);
    expect([t.game.world.placed.size > 0, t.down()]).toEqual([true, NEAR]);
    const u = town(built(), 1000, NEAR.filter((id) => id !== LOT.under[0]));
    expect(applyMapRefresh(u.game, NOW, renamed).takenDown).toEqual([`house:${LOT.x},${LOT.y}`]);
  });
});

test('a new map leaves what stands on flowers', () => {
  const isFlowery = ([x, y]: readonly number[]) => tileProps(topTile(map, x, y))?.classId === FLOWERS;
  const lot = cornersOf('house', { map, soil: NONE }, GREEN).find((at) => footprint({ kind: 'house', ...at }).some(isFlowery))!;
  const t = placedTown([], { placed: standing({ kind: 'house', ...lot }) });
  expect(applyMapRefresh(t.game, NOW, { ...map, places: map.places!.slice(1) }).takenDown).toEqual([]);
});

test('a site that nobody works on is gone after a day, and only then does the time of the trees begin', () => {
  const t = town(standing({ ...HOUSE, site: HELD_GROUND }), 1000, NEAR);
  t.skip(LAPSES_AFTER);
  expect([t.game.world.placed.size, t.down()]).toEqual([0, NEAR]);
  t.skip(TREE_REGROW_MS - DAY_MS);
  expect(t.down()).toEqual(NEAR);
  t.skip(DAY_MS);
  expect(t.down()).toEqual([]);
});

test('what was begun over stumps stands over them: whoever and whatever is there is moved off, and the way out is open', () => {
  const t = town(standing({ ...HOUSE, site: HELD_GROUND }), 1000, NEAR);
  t.p('p:1').position = { x: LOT.x + 1, y: LOT.y + 2 };
  finishPlaced(t.game.world, `house:${LOT.x},${LOT.y}`);
  t.game.rejoin('putUp');
  t.pass(2);
  expect(isWalkable(t.game.worldMap, t.p('p:1').position)).toBe(true);
  const { to } = t.game.worldMap.things.find((x) => x.leads)!;
  expect(to).toBeDefined();
  expect(isWalkable(t.game.worldMap, { x: LOT.x + BUILDS.house.door![0], y: LOT.y + BUILDS.house.size[1] })).toBe(true);
});

test('made up at random, with trees felled and growing back, sites put up and gone: what fits does so for all of its time, and a town saved and loaded in the middle goes on as the other', () => {
  let seed = 5;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const pick = <T,>(list: readonly T[]): T => list[random(list.length)];
  const near = trees.filter((t) => Math.hypot(t.cells[0][0] - LOT.x, t.cells[0][1] - LOT.y) < 12);
  const cut = near.map(({ id }) => ({ id, felledFor: 1 + random(TREE_REGROW_MS) }));
  const t = placedTown([person('p:1', 40, 30)], { world: { things: cut } });
  let [over, held, grown] = [0, 0, 0];
  const loaded = (game: Game) => {
    const { world, ...rows } = { world: game.world.serialize(), ...game.world.rows() };
    return new Game({ _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any, 'world' as any, { world: structuredClone(world), ...structuredClone(rows), playerDescriptions: [], agentDescriptions: [], worldMap: map });
  };
  const seen = ({ world, worldMap }: Game) => ({ down: [...world.things.values()].filter((s) => s.felledFor !== undefined).map((s) => [s.id, Math.round(s.felledFor!)]).sort(), placed: [...world.placed.keys()].sort(), objects: worldMap.objectTiles, bg: worldMap.bgTiles, things: worldMap.things });
  const pass = (game: Game, ms: number) => game.happened(game.world.tickThings(ms, game.worldMap.heldTrees));
  for (let round = 0; round < 150; round++) {
    const { game } = t;
    const p = game.world.players.get('p:1' as any)!;
    for (const { id } of near) if (!random(5) && !isFelled(game.world.things, id)) t.input('setTree', { thingId: id, felled: true });
    if (random(4)) {
      const site = { kind: pick(['house', 'smithy', 'workbench', 'fire pit']), x: LOT.x - 3 + random(7), y: LOT.y + random(7) };
      p.position = { x: Math.max(0, site.x - 1), y: site.y };
      const fits = !misfits(site.kind, site, { map: game.worldMap, soil: NONE }).length;
      const does = (() => {
        try {
          return t.input('placeSite', { playerId: 'p:1', ...site }), true;
        } catch {
          return false;
        }
      })();
      expect(does).toBe(fits);
      if (does && treesInTheWay(map.things!, new Map([['it', { id: 'it', idleFor: 0, ...site }]])).size) over++;
    }
    const twin = loaded(game);
    const down = new Set(near.filter(({ id }) => isFelled(game.world.things, id)).map(({ id }) => id));
    const ms = pick([1000, DAY_MS / 3, 2 * DAY_MS]);
    for (const g of [game, twin]) for (let i = 0; i < 3; i++) pass(g, ms);
    expect(seen(twin)).toEqual(seen(game));
    grown += near.filter(({ id }) => down.has(id) && !isFelled(game.world.things, id)).length;
    held += [...game.worldMap.heldTrees].filter((id) => isFelled(game.world.things, id)).length;
    // Each still fits where it is, as if it were begun now.
    for (const thing of game.world.placed.values()) {
      const others = new Map([...game.world.placed].filter(([id]) => id !== thing.id));
      expect(misfits(thing.kind, thing, { map: mapNow(map, others, game.world.things), soil: NONE })).toEqual([]);
    }
  }
  for (const often of [over, held, grown]) expect(often).toBeGreaterThan(10);
});
