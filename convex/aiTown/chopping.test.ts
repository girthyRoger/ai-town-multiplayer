// Cutting trees, and wood (town-8lk.2): the rules, and what the engine does with them. What the player API answers
// and shows is in convex/town.test.ts, and the engine and the API's replay agreeing in convex/commands.test.ts.
import * as map from '../../data/town-map.js';
import { BUYERS } from './buyers';
import { wholeFrom } from './chance';
import { CHOP_MS, YIELD } from './chopping';
import { DAY_MS } from './clock';
import { coinsTown, makeMap } from './coinsTown.forTests';
import { isWalkable } from './mapRefresh';
import { STACK_KINDS, WOOD, stackLimit } from './stacks';
import { storeHolds } from './stores';
import type { ThingDef, ThingState } from './things';
import { TREE_REGROW_MS, isTree, openedTiles, treeOf } from './trees';
import { WorldMap } from './worldMap';

// The town's map, as its cells are typed for the rest of the code.
const townMap = map as unknown as Omit<typeof map, 'things'> & { things: ThingDef[] };
const MINUTE = 60_000;
type Cells = Array<[number, number]>;
// p:1 and p:2 stand at (9, 5) and (10, 5), under it; the other is beside it, out of their reach.
const TREE = { id: 'tree:9,4', kind: 'tree', cells: [[9, 3], [10, 3], [9, 4], [10, 4]] as Cells };
const OTHER = { id: 'tree:11,4', kind: 'tree', cells: [[11, 3], [12, 3], [11, 4], [12, 4]] as Cells };

function wood(players: Parameters<typeof coinsTown>[0] = [{ id: 'p:1' }, { id: 'p:2' }], opts: Parameters<typeof coinsTown>[1] = {}) {
  const t = coinsTown(players, { things: [TREE], ...opts });
  const chop = (id = 'p:1', seed = 7) => t.attempt('chop', { playerId: id, seed });
  const chopping = (id = 'p:1') => t.p(id).crafting?.doing === 'chopping';
  const felled = (id = TREE.id) => t.game.world.things.get(id)?.felledFor !== undefined;
  const open = (x: number, y: number) => isWalkable(t.game.worldMap, { x, y });
  const run = (ms: number) => {
    for (let past = 0; past < ms; past += 1000) {
      for (const p of t.game.world.players.values()) {
        if (p.hunger) p.hunger.value = 90;
        if (p.energy && !p.sleep) p.energy.value = 90;
      }
      t.pass(1000);
    }
  };
  const lying = () => [...t.game.world.stacks.values()].map(({ kind, count, x, y }) => ({ kind, count, x, y }));
  const ended = () => t.events('chopped').map((e) => [(e.data as any).count, (e.data as any).reason]);
  const regrow = (id = TREE.id, ms = 1) => {
    t.game.world.things.get(id)!.felledFor = ms;
    t.pass(ms);
  };
  return { ...t, chop, chopping, felled, open, run, lying, ended, regrow };
}

describe('cutting trees (town-8lk.2)', () => {
  test('it takes 2 town hours, 5 minutes, needs no tool, and occupies them until the tree is down (criterion 1)', () => {
    expect([CHOP_MS, CHOP_MS / (DAY_MS / 24)]).toEqual([5 * MINUTE, 2]);
    const t = wood();
    expect([t.p('p:1').carrying, t.chop(), t.chopping(), t.p('p:1').commitment?.kind]).toEqual([undefined, 'done', true, 'chop']);
    expect(t.p('p:1').facing).toEqual({ dx: 0, dy: -1 });
    t.run(CHOP_MS - 1000);
    expect([t.chopping(), t.felled(), t.lying()]).toEqual([true, false, []]);
    t.run(1000);
    expect([t.chopping(), t.felled(), t.p('p:1').commitment]).toEqual([false, true, undefined]);
  });

  test('any tree can be cut, from any of the cells around those it stands on, and from no farther (criterion 1)', () => {
    for (const [x, y, answer] of [[9, 5, 'done'], [8, 2, 'done'], [11, 5, 'done'], [10, 2, 'done'], [9, 6, "Can't chop: none"], [7, 4, "Can't chop: none"]] as const) {
      expect([x, y, wood([{ id: 'p:1', position: { x, y } }]).chop()]).toEqual([x, y, answer]);
    }
    // Every tree drawn on the town's map is such a thing, by the id its sprite gives it, on ground it alone blocks.
    const trees = townMap.things.filter(isTree);
    const drawn = townMap.animatedsprites.filter((s: { sheet: string }) => s.sheet === 'tiny-trees.json').map((s: any) => treeOf(s, townMap.tiledim));
    expect(trees.map((t) => t.id).sort()).toEqual(drawn.sort());
    const cells = trees.flatMap((t) => t.cells.map(String));
    expect([trees.length > 100, new Set(cells).size]).toEqual([true, cells.length]);
    expect(trees.every((t) => t.cells.every(([x, y]) => townMap.objmap[0][x][y] !== -1))).toBe(true);
  });

  test('a felled tree leaves 6 to 14 wood, each as likely, in one stack where it stood, for anyone (criterion 2)', () => {
    const count = new Map<number, number>();
    for (let seed = 0; seed < 90_000; seed++) {
      const n = wholeFrom(seed * 47_717, YIELD);
      count.set(n, (count.get(n) ?? 0) + 1);
    }
    expect([...count.keys()].sort((a, b) => a - b)).toEqual([6, 7, 8, 9, 10, 11, 12, 13, 14]);
    for (const n of count.values()) expect(Math.abs(n - 10_000)).toBeLessThan(500);
    // What chance gives at its least and its most.
    expect([YIELD.least, YIELD.most, YIELD.most <= stackLimit(WOOD)]).toEqual([6, 14, true]);

    const t = wood([{ id: 'p:1', carrying: { kind: 'wheat', count: 3 } }, { id: 'p:2' }]);
    t.chop('p:1', 7);
    t.run(CHOP_MS);
    // On its cell nearest to who cut it. Their arms are as they were.
    expect(t.lying()).toEqual([{ kind: WOOD, count: wholeFrom(7, YIELD), x: 9, y: 4 }]);
    expect(t.p('p:1').carrying).toEqual({ kind: 'wheat', count: 3 });
    expect(t.ended()).toEqual([[wholeFrom(7, YIELD), 'done']]);
    t.input('grab', { playerId: 'p:2', kind: WOOD });
    expect([t.p('p:2').carrying, t.lying()]).toEqual([{ kind: WOOD, count: wholeFrom(7, YIELD) }, []]);
  });

  test('a stump cannot be cut, and is a tree again 14 town days later (criterion 3)', () => {
    expect(TREE_REGROW_MS / DAY_MS).toBe(14);
    const t = wood();
    t.chop();
    t.run(CHOP_MS);
    expect([t.chop(), t.game.world.things.get(TREE.id)]).toEqual(["Can't chop: none", { id: TREE.id, felledFor: TREE_REGROW_MS }]);
    t.pass(TREE_REGROW_MS - 1);
    expect([t.felled(), t.open(9, 4)]).toEqual([true, true]);
    t.pass(1);
    // And has no state any more.
    expect([t.felled(), t.open(9, 4), t.game.world.things.size]).toEqual([false, false, 0]);
    t.p('p:1').sleep = undefined;
    t.p('p:1').energy!.value = t.p('p:1').hunger!.value = 90;
    expect(t.chop()).toBe('done');
  });

  test('wood is goods: 15 carried, 15 to a stack, dropped, picked up, traded, stored (45); it never spoils, and the stand buys it (criterion 4)', () => {
    expect([stackLimit(WOOD), STACK_KINDS[WOOD].tradeable, STACK_KINDS[WOOD].keepsMs, storeHolds('chest', WOOD), Object.keys(BUYERS.stand.buys).includes(WOOD)]).toEqual([15, true, undefined, 45, true]);
    const t = wood([{ id: 'p:1', carrying: { kind: WOOD, count: 15 } }, { id: 'p:2' }], { things: [{ id: 'chest:1', kind: 'chest', cells: [[9, 4]] }] });
    t.input('drop', { playerId: 'p:1', count: 6 });
    t.input('grab', { playerId: 'p:2', kind: WOOD });
    expect([t.p('p:1').carrying?.count, t.p('p:2').carrying?.count]).toEqual([9, 6]);
    t.input('offerTrade', { playerId: 'p:1', to: 'p:2', offer: 'offer 1', give: [{ what: WOOD, count: 1, when: 'now' }], want: [], at: 1 });
    t.input('answerTrade', { playerId: 'p:2', offer: 'offer 1', what: 'accept', done: true });
    expect(t.p('p:2').carrying).toEqual({ kind: WOOD, count: 7 });
    t.input('deposit', { playerId: 'p:1', store: 'chest' });
    expect(t.game.world.stores.get('chest|human p:1')?.items).toEqual([{ kind: WOOD, count: 8 }]);
    t.input('withdraw', { playerId: 'p:1', store: 'chest', kind: WOOD, count: 2 });
    t.pass(20 * DAY_MS);
    expect(t.lying().concat(t.game.world.stores.get('chest|human p:1')!.items as any)).toEqual(expect.arrayContaining([{ kind: WOOD, count: 6 }]));
  });

  test('a stump does not block: they walk across it. A standing tree blocks (criterion 5)', () => {
    // A row of trees across the whole town, but for this one.
    const wall = Array.from({ length: 20 }, (_, x) => x).filter((x) => x < 9 || x > 10).map((x) => ({ id: `barrel:${x}`, kind: 'barrel', cells: [[x, 4]] as Cells }));
    const t = wood(undefined, { things: [TREE, ...wall] });
    const walk = () => {
      t.input('moveTo', { playerId: 'p:1', destination: { x: 9, y: 1 } });
      t.run(20_000);
      return t.p('p:1').position;
    };
    // As near as they can get.
    expect(walk().y).toBeGreaterThanOrEqual(5);
    expect(TREE.cells.map(([x, y]) => t.open(x, y))).toEqual([false, false, false, false]);
    t.input('setTree', { thingId: TREE.id, felled: true });
    expect(TREE.cells.map(([x, y]) => t.open(x, y))).toEqual([true, true, true, true]);
    expect(walk()).toEqual({ x: 9, y: 1 });
  });

  test('as it grows back, who is on its stump and what lies there go to the nearest free cell; those moved are told, and nobody else (criterion 6)', () => {
    const t = wood(
      [{ id: 'p:1', position: { x: 9, y: 4 } }, { id: 'p:2', position: { x: 10, y: 3 }, sleep: { on: 'ground', since: 0 }, energy: { value: 20 } }, { id: 'p:3', position: { x: 9, y: 5 } }],
      { world: { things: [{ id: TREE.id, felledFor: 1000 }], stacks: [{ id: 'stack:10,4', kind: WOOD, count: 9, x: 10, y: 4 }] } },
    );
    t.pass(999);
    expect([t.p('p:1').position, t.p('p:2').position, t.lying()[0]]).toMatchObject([{ x: 9, y: 4 }, { x: 10, y: 3 }, { x: 10, y: 4 }]);
    t.events();
    t.pass(1);
    expect(t.felled()).toBe(false);
    const at = [t.p('p:1').position, t.p('p:2').position];
    for (const [i, from] of [{ x: 9, y: 4 }, { x: 10, y: 3 }].entries()) {
      expect(t.open(at[i].x, at[i].y)).toBe(true);
      expect(Math.max(Math.abs(at[i].x - from.x), Math.abs(at[i].y - from.y))).toBeLessThanOrEqual(1);
    }
    expect(at).not.toContainEqual({ x: 9, y: 5 });
    expect(t.p('p:2').sleep).toBeDefined();
    expect(t.lying()).toMatchObject([{ kind: WOOD, count: 9 }]);
    expect(t.open(t.lying()[0].x, t.lying()[0].y)).toBe(true);
    expect(t.events('treeGrew').map((e) => (e.data as any).playerId)).toEqual(['p:1', 'p:2']);
  });

  test('who eats or cuts on a stump that grows back is no longer at it; whoever walks across finds another way (criterion 6)', () => {
    const t = wood([{ id: 'p:1', position: { x: 10, y: 4 } }, { id: 'p:2', position: { x: 9, y: 6 } }], { things: [TREE, OTHER], world: { things: [{ id: TREE.id, felledFor: 5000 }] } });
    expect(t.chop('p:1')).toBe('done');
    t.input('moveTo', { playerId: 'p:2', destination: { x: 9, y: 1 } });
    t.run(1000);
    t.events();
    t.regrow();
    expect([t.chopping(), t.ended()]).toEqual([false, [[0, 'moved']]]);
    t.run(20_000);
    expect(t.p('p:2').position).toEqual({ x: 9, y: 1 });
  });

  test('stopping, walking and falling asleep each end it, the tree stands, and nothing of the work is kept', () => {
    const ways: Array<[string, (t: ReturnType<typeof wood>) => void]> = [
      ['stopped', (t) => t.input('moveTo', { playerId: 'p:1', destination: null })],
      ['moved', (t) => t.input('moveTo', { playerId: 'p:1', destination: { x: 3, y: 9 } })],
      ['asleep', (t) => (t.p('p:1').energy!.value = 0)],
      ['gone', (t) => (t.game.worldMap.things = [])],
    ];
    for (const [reason, end] of ways) {
      const t = wood();
      t.chop();
      t.run(CHOP_MS - 2000);
      t.events();
      end(t);
      t.pass(1000);
      expect([reason, t.ended(), t.chopping(), t.felled(), t.lying()]).toEqual([reason, [[0, reason]], false, false, []]);
      if (reason !== 'stopped') continue;
      t.chop();
      t.run(CHOP_MS - 1000);
      expect(t.felled()).toBe(false);
      t.run(1000);
      expect(t.felled()).toBe(true);
    }
  });

  test('an invite does not end it; accepting one does', () => {
    const t = wood([{ id: 'p:1' }, { id: 'p:2', position: { x: 15, y: 9 } }]);
    t.chop();
    t.input('startConversation', { playerId: 'p:2', invitee: 'p:1' });
    t.pass(1000);
    expect(t.chopping()).toBe(true);
    const [conversation] = [...t.game.world.conversations.values()];
    t.input('acceptInvite', { playerId: 'p:1', conversationId: conversation.id });
    t.pass(1000);
    expect([t.chopping(), t.felled()]).toEqual([true, false]);
    t.pass(CHOP_MS);
    expect([t.chopping(), t.felled()]).toEqual([false, true]);
  });

  test('one cuts a tree at a time; another beside it takes the next tree, if one is in reach', () => {
    const t = wood();
    expect([t.chop('p:1'), t.chop('p:2'), t.chop('p:1')]).toEqual(['done', "Can't chop: taken", "Can't chop: already"]);
    t.input('moveTo', { playerId: 'p:1', destination: null });
    expect(t.chop('p:2')).toBe('done');
    const two = wood(undefined, { things: [TREE, OTHER] });
    expect([two.chop('p:1'), two.chop('p:2')]).toEqual(['done', 'done']);
    expect([two.p('p:1').crafting, two.p('p:2').crafting]).toMatchObject([{ thingId: TREE.id }, { thingId: OTHER.id }]);
  });

  test('a new map keeps a felled tree so where it still has it, and drops the state of one it has no more', () => {
    const t = wood(undefined, { things: [TREE, OTHER], world: { things: [{ id: TREE.id, felledFor: 5000 }, { id: OTHER.id, felledFor: 5000 }] } });
    expect([t.open(9, 4), t.open(11, 4)]).toEqual([true, true]);
    const elsewhere = { id: 'tree:3,9', kind: 'tree', cells: [[3, 9]] as Cells };
    t.input('refreshMap', { map: makeMap([TREE, elsewhere]) });
    expect([...t.game.world.things.keys()]).toEqual([TREE.id]);
    expect([t.open(9, 4), t.open(11, 4), t.open(3, 9)]).toEqual([true, true, false]);
  });

  test('the map that is saved has every tree standing; the world keeps a state for felled trees alone', () => {
    const t = wood(undefined, { things: [TREE, OTHER] });
    const saved = JSON.stringify(t.game.worldMap.serialize());
    expect(t.game.world.serialize().things ?? []).toEqual([]);
    t.input('setTree', { thingId: TREE.id, felled: true, wood: 9 });
    expect(JSON.stringify(t.game.worldMap.serialize())).toBe(saved);
    expect(t.game.world.serialize().things).toEqual([{ id: TREE.id, felledFor: TREE_REGROW_MS }]);
    expect(t.lying()).toMatchObject([{ kind: WOOD, count: 9 }]);
    // Loaded again, it is as it was; the layers are copied only where they differ.
    const map = new WorldMap(t.game.worldMap.serialize());
    const layers = map.objectTiles;
    map.rejoin(new Map(), new Map());
    expect(map.objectTiles).toBe(layers);
    const states = new Map<string, ThingState>([[TREE.id, { id: TREE.id, felledFor: 1 }]]);
    const opened = openedTiles(layers, map.things, states);
    expect([opened[0][9][4], layers[0][9][4], opened[0][3] === layers[0][3]]).toEqual([-1, 0, true]);
    // A host has it stand again, and what lies there is moved.
    t.input('setTree', { thingId: TREE.id, felled: false });
    expect([t.felled(), t.open(9, 4), t.open(t.lying()[0].x, t.lying()[0].y)]).toEqual([false, false, true]);
  });
});
