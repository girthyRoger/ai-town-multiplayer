// Carrying (town-ryd.1): the rules of stacks, and what the engine does with them. What players are
// told by their commands is in convex/town.test.ts.
import { Game } from './game';
import { tellEvent } from './eventLog';
import { SerializedPlayer } from './player';
import { SerializedWorld } from './world';
import { SerializedWorldMap } from './worldMap';
import { DAY_MS } from './clock';
import { STACK_KINDS, Carrying, Stack, aged, applyDrop, applyGrab, checkCount, freshness, planDrop, planGrab, settle, shown, spoiledIn, stackId, stackKindOf, stacksInReach, together, told } from './stacks';
import { Stores, applyDeposit, applyWithdraw, planDeposit, planWithdraw, setStored, storedIn } from './stores';
import { applyCollect, keepGoods, keptItems, loadKept, planCollect } from './kept';
import { FARMING_CONTRACT, REST_CONTRACT } from '../contract';
import { HUMAN_IDLE_TOO_LONG } from '../constants';

const stack = (kind: string, count: number, x: number, y: number, area?: string): Stack => ({ id: stackId(x, y), kind, count, x, y, ...(area ? { area } : {}) });
const ground = (...list: Stack[]) => new Map(list.map((s) => [s.id, s]));
const at = (x: number, y: number, carrying?: Carrying, inside?: string) => ({ position: { x, y }, carrying, inside });
const lying = (stacks: Map<string, Stack>) => [...stacks.values()].map((s) => `${s.count} ${s.kind} (${s.x}, ${s.y})`).sort();

describe('grab (criteria 4 to 6)', () => {
  test('reaches my tile and the 8 around it in the same area, nearest first, ties north first; a kind picks among its stacks', () => {
    const all = [stack('bread', 1, 5, 6), stack('wheat', 2, 5, 4), stack('flour', 3, 6, 6), stack('wheat', 9, 7, 5), stack('wheat', 4, 4, 5, 'house')];
    expect(stacksInReach(all, at(5, 5)).map((s) => s.kind)).toEqual(['wheat', 'bread', 'flour']);
    expect(planGrab(all, at(5, 5))).toMatchObject({ ok: true, holding: { kind: 'wheat', count: 2 } });
    expect(planGrab(all, at(5, 5), 'flour')).toMatchObject({ ok: true, holding: { kind: 'flour', count: 3 } });
    // Part way between tiles, the tile is the nearest one.
    expect(stacksInReach(all, at(5.6, 5)).map((s) => s.count)).toContain(9);
  });

  test('takes the whole stack, or count of it, or as much as fits on top of the same kind; the rest stays', () => {
    const stacks = ground(stack('wheat', 12, 5, 5));
    const me = at(5, 5);
    const grab = (count?: number) => {
      const plan = planGrab(stacks.values(), me, undefined, count);
      if (plan.ok) applyGrab(stacks, me, plan);
      return plan;
    };
    expect(grab(5)).toMatchObject({ taken: 5, left: 7 });
    expect(grab()).toMatchObject({ taken: 7, left: 0, holding: { kind: 'wheat', count: 12 } });
    expect(stacks.size).toBe(0);
    stacks.set('stack:5,5', stack('wheat', 20, 5, 5));
    expect(grab()).toMatchObject({ taken: 13, left: 7, holding: { count: 25 } });
    expect(me.carrying).toEqual({ kind: 'wheat', count: 25 });
    expect(lying(stacks)).toEqual(['7 wheat (5, 5)']);
  });

  test('is refused with another kind in the arms, full arms, nothing in reach, or more than there is', () => {
    const wheat = [stack('wheat', 3, 5, 5)];
    expect(planGrab(wheat, at(5, 5, { kind: 'bread', count: 1 }))).toMatchObject({ ok: false, reason: 'otherKind' });
    expect(planGrab(wheat, at(5, 5, { kind: 'wheat', count: 25 }))).toMatchObject({ ok: false, reason: 'full' });
    expect(planGrab(wheat, at(8, 5))).toMatchObject({ ok: false, reason: 'none' });
    expect(planGrab(wheat, at(5, 5), 'bread')).toMatchObject({ ok: false, reason: 'none', kind: 'bread' });
    expect(planGrab(wheat, at(5, 5), undefined, 4)).toMatchObject({ ok: false, reason: 'tooMany', there: 3 });
    for (const bad of [0, -1, 1.5, NaN]) expect(checkCount(bad)).toHaveProperty('problem');
    expect([stackKindOf('the Wheat'), stackKindOf('loaves'), stackKindOf('constructor')]).toEqual(['wheat', 'bread', null]);
  });
});

describe('drop (criteria 7 to 9)', () => {
  test('makes a stack on my tile, adds to one of the same kind up to the limit, and keeps the rest; with a count it splits', () => {
    const stacks = ground();
    const me = at(5, 5, { kind: 'bread', count: 5 });
    const drop = (count?: number) => {
      const plan = planDrop(stacks, me, count);
      if (plan.ok) applyDrop(stacks, me, plan);
      return plan;
    };
    expect(drop(2)).toMatchObject({ put: 2, onTile: { count: 2 }, holding: { count: 3 } });
    expect(drop()).toMatchObject({ put: 3, onTile: { count: 5 } });
    expect(me.carrying).toBeUndefined();
    stacks.set('stack:5,5', stack('bread', 4, 5, 5));
    me.carrying = { kind: 'bread', count: 3 };
    expect(drop()).toMatchObject({ put: 1, onTile: { count: 5 }, holding: { kind: 'bread', count: 2 } });
  });

  test('is refused with empty arms, another kind on the tile, a full stack there, or more than I hold', () => {
    const stacks = ground(stack('wheat', 25, 5, 5));
    expect(planDrop(stacks, at(5, 5))).toEqual({ ok: false, reason: 'empty' });
    expect(planDrop(stacks, at(5, 5, { kind: 'bread', count: 1 }))).toMatchObject({ reason: 'otherKind' });
    expect(planDrop(stacks, at(5, 5, { kind: 'wheat', count: 1 }))).toMatchObject({ reason: 'tileFull' });
    expect(planDrop(stacks, at(6, 5, { kind: 'wheat', count: 1 }), 2)).toMatchObject({ reason: 'tooMany' });
  });
});

describe('settle: laying a stack down without choosing where (criterion 12)', () => {
  test('on the tile, then what does not fit on the nearest that can take it, north first', () => {
    const stacks = ground(stack('wheat', 20, 5, 5), stack('bread', 1, 5, 4));
    expect(settle(stacks, { kind: 'wheat', count: 12 }, { x: 5, y: 5 }, undefined, () => true)).toBe(12);
    expect(lying(stacks)).toEqual(['1 bread (5, 4)', '25 wheat (5, 5)', '7 wheat (4, 5)']);
  });

  test('never through a wall, nor diagonally between two; from a blocked tile it starts on the nearest ground', () => {
    // A room of two cells, (1, 1) and (1, 2), whose walls meet the open cell (2, 3) at a corner.
    const open = new Set(['1,1', '1,2', '2,3', '6,1']);
    const canLie = (x: number, y: number) => open.has(`${x},${y}`);
    const stacks = ground(stack('bread', 1, 1, 1, 'room'));
    expect(settle(stacks, { kind: 'wheat', count: 5 }, { x: 1, y: 1 }, 'room', canLie)).toBe(5);
    expect(stacks.get('stack:1,2')).toMatchObject({ count: 5, area: 'room' });
    // Full: nowhere to lay it, although (2, 3) is free.
    expect(settle(stacks, { kind: 'flour', count: 5 }, { x: 1, y: 1 }, 'room', canLie)).toBe(0);
    expect(settle(stacks, { kind: 'flour', count: 5 }, { x: 4, y: 3 }, undefined, canLie)).toBe(5);
    expect(stacks.get('stack:2,3')).toMatchObject({ kind: 'flour' });
  });
});

const SIZE = 20;
const makeMap = (blocked: Array<[number, number]> = [], extra: Partial<SerializedWorldMap> = {}): SerializedWorldMap => {
  const layer = () => Array.from({ length: SIZE }, () => Array(SIZE).fill(-1));
  const objects = layer();
  for (const [x, y] of blocked) objects[x][y] = 1;
  return { width: SIZE, height: SIZE, tileSetUrl: '', tileSetDimX: 32, tileSetDimY: 32, tileDim: 32, bgTiles: [layer()], objectTiles: [objects], animatedSprites: [], ...extra };
};

// A game with CLI players (and a built-in one, whose id is p:9).
function town(players: Array<Partial<SerializedPlayer> & { id: string; at: [number, number] }>, opts: { stacks?: Stack[]; map?: SerializedWorldMap } = {}) {
  const world: SerializedWorld = {
    nextId: 100,
    conversations: [],
    agents: [],
    players: players.map(({ at: [x, y], ...p }) => ({ ...(p.id === 'p:9' ? {} : { human: p.id }), lastInput: 0, position: { x, y }, facing: { dx: 1, dy: 0 }, speed: 0, ...p })),
    ...(opts.stacks ? { stacks: opts.stacks } : {}),
  };
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const game = new Game(engine, 'world' as any, { world, playerDescriptions: [], agentDescriptions: [], worldMap: opts.map ?? makeMap() });
  let now = 1000;
  const input = (name: any, args: any) => game.handleInput(now, name, args);
  const pass = (ms: number) => game.tick((now += ms));
  const p = (id: string) => game.world.players.get(id as any)!;
  // The events of a kind recorded so far, as a CLI on `contract` is told them.
  const told = (kind: string, contract = FARMING_CONTRACT) =>
    game.events
      .filter((e) => e.data.kind === kind)
      .map((e) => tellEvent(1, { at: 0, data: e.data } as any, e.to[0], (id) => ({ playerId: id, name: id }), 0, { bandsOnly: true, contract }) as any);
  pass(0);
  return { game, input, pass, p, told, stacks: () => lying(game.world.stacks) };
}
const twelve = { kind: 'wheat', count: 12 };

describe('carrying in the engine', () => {
  test('grab and drop end no walk, wait, meal or conversation, and one who carries goes through a door (criteria 2, 10, 11)', () => {
    const map = makeMap([], {
      things: [
        { id: 'bush:1', kind: 'berry bush', cells: [[9, 9]] },
        { id: 'door:in', kind: 'door', cells: [[2, 2]], to: [15, 15], leads: 'house' },
      ],
      areas: [{ id: 'house', name: 'the house', rect: [14, 14, 16, 16] }],
    });
    const t = town(
      [{ id: 'p:1', at: [2, 3] }, { id: 'p:2', at: [9, 8], hunger: { value: 30 } }, { id: 'p:3', at: [5, 12] }, { id: 'p:4', at: [6, 12] }],
      { map, stacks: [stack('wheat', 20, 3, 3), stack('bread', 5, 9, 8), stack('flour', 5, 5, 12)] },
    );
    const grabAndDrop = (id: string) => {
      t.input('grab', { playerId: id, count: 3 });
      expect(t.p(id).carrying).toMatchObject({ count: 3 });
      t.input('drop', { playerId: id, count: 1 });
      expect(t.p(id).carrying).toMatchObject({ count: 2 });
    };
    t.input('wait', { playerId: 'p:1', condition: { kind: 'while' } });
    grabAndDrop('p:1');
    expect(t.p('p:1').commitment).toMatchObject({ kind: 'wait' });
    t.input('drop', { playerId: 'p:1' });
    // Walking over the stack at (3, 3): it blocks nobody.
    t.input('moveTo', { playerId: 'p:1', destination: { x: 5, y: 3 } });
    t.pass(16);
    grabAndDrop('p:1');
    expect(t.p('p:1')).toMatchObject({ commitment: { kind: 'walk' }, pathfinding: { destination: { x: 5, y: 3 } } });
    for (let i = 0; i < 600 && t.p('p:1').pathfinding; i++) t.pass(16);
    expect(t.p('p:1')).toMatchObject({ position: { x: 5, y: 3 }, carrying: { kind: 'wheat', count: 2 } });
    // Eating.
    t.input('eat', { playerId: 'p:2', thingId: 'bush:1' });
    grabAndDrop('p:2');
    expect(t.p('p:2')).toMatchObject({ eating: { thingId: 'bush:1' }, commitment: { kind: 'eat' } });
    // Talking.
    t.input('startConversation', { playerId: 'p:3', invitee: 'p:4' });
    t.input('acceptInvite', { playerId: 'p:4', conversationId: [...t.game.world.conversations.keys()][0] });
    t.pass(16);
    grabAndDrop('p:3');
    expect(t.game.world.activeConversation('p:3' as any)).toBeDefined();
    // Through a door: the stack goes along, and dropped there it lies in the room.
    t.p('p:1').position = { x: 2, y: 3 };
    t.input('useDoor', { playerId: 'p:1' });
    expect(t.p('p:1')).toMatchObject({ inside: 'house', carrying: { count: 2 } });
    t.input('drop', { playerId: 'p:1' });
    expect(t.game.world.stacks.get('stack:15,15')).toMatchObject({ kind: 'wheat', count: 2, area: 'house' });
  });

  test('two grabs of one stack: the second gets what is left, or is refused; built-in characters and players out cold cannot (criteria 3, 20, 22)', () => {
    const t = town([{ id: 'p:1', at: [4, 5] }, { id: 'p:2', at: [6, 5] }, { id: 'p:9', at: [5, 6] }, { id: 'p:4', at: [5, 4], energy: { value: 20, level: 2 }, sleep: { on: 'ground', since: 0 } }], { stacks: [stack('wheat', 12, 5, 5)] });
    expect(() => t.input('grab', { playerId: 'p:9' })).toThrow('No CLI player');
    expect(() => t.input('grab', { playerId: 'p:4' })).toThrow('asleep');
    t.input('grab', { playerId: 'p:1', count: 8 });
    expect(() => t.input('grab', { playerId: 'p:2', count: 8 })).toThrow('tooMany');
    t.input('grab', { playerId: 'p:2' });
    expect(t.p('p:2').carrying).toEqual({ kind: 'wheat', count: 4 });
    expect(() => t.input('grab', { playerId: 'p:2' })).toThrow('none');
  });

  test('stacks stay in the world while nobody is there, and nobody is told of a grab or a drop (criteria 18, 19)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }, { id: 'p:2', at: [6, 5] }], { stacks: [stack('wheat', 12, 5, 5)] });
    t.game.beginStep(1000);
    t.input('grab', { playerId: 'p:1' });
    t.input('drop', { playerId: 'p:1', count: 5 });
    expect(t.game.takeDiff().events!.filter((e) => e.to.length)).toEqual([]);
    for (const playerId of ['p:1', 'p:2']) t.input('leave', { playerId });
    const saved = t.game.world.serialize();
    expect(saved.players).toEqual([]);
    expect(saved.stacks).toEqual([stack('wheat', 12, 5, 5)]);
  });
});

describe('dropping without choosing to (criterion 12)', () => {
  test('falling asleep from exhaustion drops it where they stand, the rest on the nearest tile; an older faint is still told with what it dropped', () => {
    const t = town([{ id: 'p:1', at: [5, 5], energy: { value: 0.001 }, carrying: twelve }], { stacks: [stack('wheat', 20, 5, 5)] });
    t.pass(100);
    expect(t.p('p:1').carrying).toBeUndefined();
    expect(t.stacks()).toEqual(['25 wheat (5, 5)', '7 wheat (5, 4)']);
    // Nobody faints since town-eno.2, but a log may hold it.
    t.game.recordEvent({ kind: 'fainted', playerId: 'p:1', wakesIn: 120, dropped: twelve }, ['p:1']);
    expect(t.told('fainted')).toEqual([{ seq: 1, at: 0, kind: 'fainted', dropped: twelve, droppedText: 'You dropped 12 wheat.' }]);
    // An older CLI is told what it always was (criterion 22).
    expect(t.told('fainted', REST_CONTRACT)).toEqual([{ seq: 1, at: 0, kind: 'fainted' }]);
  });

  test('falling asleep from exhaustion drops it, in its sentence', () => {
    const t = town([{ id: 'p:1', at: [5, 5], energy: { value: 0.001 }, carrying: twelve }]);
    t.pass(100);
    expect(t.stacks()).toEqual(['12 wheat (5, 5)']);
    expect(t.told('fellAsleep')).toMatchObject([{ dropped: twelve, text: 'You are exhausted and fall asleep where you stand. You dropped 12 wheat.' }]);
    expect(t.told('fellAsleep', REST_CONTRACT)).toEqual([{ seq: 1, at: 0, kind: 'fellAsleep', on: 'ground', text: 'You are exhausted and fall asleep where you stand.' }]);
  });

  test('going to sleep in a bed drops it beside the bed, where they stood', () => {
    const map = makeMap([[5, 4]], { things: [{ id: 'bed:1', kind: 'bed', cells: [[5, 4]] }] });
    const t = town([{ id: 'p:1', at: [5, 5], energy: { value: 30, level: 1 }, carrying: twelve }], { map });
    t.input('sleep', { playerId: 'p:1' });
    expect(t.p('p:1')).toMatchObject({ sleep: { on: 'bed' }, position: { x: 5, y: 4 } });
    expect(t.p('p:1').carrying).toBeUndefined();
    expect(t.stacks()).toEqual(['12 wheat (5, 5)']);
  });

  test('leaving, and being removed as idle, drop it; the one removed is told', () => {
    const t = town([{ id: 'p:1', at: [5, 5], carrying: twelve }, { id: 'p:2', at: [8, 8], carrying: { kind: 'bread', count: 2 } }]);
    t.input('leave', { playerId: 'p:1' });
    expect(t.stacks()).toEqual(['12 wheat (5, 5)']);
    t.pass(HUMAN_IDLE_TOO_LONG + 1000);
    expect(t.game.world.players.size).toBe(0);
    expect(t.stacks()).toEqual(['12 wheat (5, 5)', '2 bread (8, 8)']);
    expect(t.told('removed')).toMatchObject([{ reason: 'idle', dropped: { kind: 'bread', count: 2 }, droppedText: 'You dropped 2 bread.' }]);
    expect(t.told('removed', REST_CONTRACT)).toEqual([{ seq: 1, at: 0, kind: 'removed', reason: 'idle' }]);
  });

  test('nothing is destroyed: with no ground to take it, it stays in the arms', () => {
    const walls: Array<[number, number]> = [];
    for (let x = 0; x < SIZE; x++) for (let y = 0; y < SIZE; y++) if (x !== 5 || y !== 5) walls.push([x, y]);
    const t = town([{ id: 'p:1', at: [5, 5], energy: { value: 0.001 }, carrying: twelve }], { map: makeMap(walls), stacks: [stack('wheat', 20, 5, 5)] });
    t.pass(100);
    expect(t.stacks()).toEqual(['25 wheat (5, 5)']);
    expect(t.p('p:1').carrying).toEqual({ kind: 'wheat', count: 7 });
    expect(t.told('fellAsleep')).toMatchObject([{ dropped: { kind: 'wheat', count: 5 } }]);
  });
});

test('a map refresh moves a stack off a tile it blocks to the nearest walkable one, and leaves the others (criterion 19)', () => {
  const t = town([], { stacks: [stack('wheat', 12, 5, 5), stack('bread', 2, 12, 12)] });
  // A building over (3, 4) to (7, 7): the stack is two tiles inside it, nearest the north side.
  const building: Array<[number, number]> = [];
  for (let x = 3; x <= 7; x++) for (let y = 4; y <= 7; y++) building.push([x, y]);
  t.input('refreshMap', { map: makeMap(building) });
  expect(t.stacks()).toEqual(['12 wheat (5, 3)', '2 bread (12, 12)']);
});

test('how long each food keeps, in a room and out in the town, in town days; what grows never spoils (town-eno.9 criterion 11)', () => {
  const days = Object.fromEntries(Object.entries(STACK_KINDS).flatMap(([kind, { keepsMs, keepsOutdoorsMs }]) => (keepsMs ? [[kind, [keepsMs / DAY_MS, keepsOutdoorsMs! / DAY_MS]]] : [])));
  expect(days).toEqual({
    bread: [7, 2], 'raw fish': [2, 2], 'cooked fish': [4, 2], berries: [3, 2], 'baked potato': [4, 2], 'pumpkin soup': [3, 2], 'fish stew': [5, 2], 'fish tacos': [3, 2], 'blueberry muffin': [7, 2], 'pumpkin pie': [10, 3], 'gutted fish': [6, 6], 'bean hotpot': [3, 2],
  });
  // Half its life out in the town, and then half of it in a room.
  const half = aged({ kind: 'pumpkin pie', count: 1 }, 1.5 * DAY_MS, false)!;
  expect([aged(half, 5 * DAY_MS - 1, true), aged(half, 5 * DAY_MS, true)]).toEqual([expect.any(Object), undefined]);
});

test('each kind of goods is called by names of its own', () => {
  const names = Object.values(STACK_KINDS).flatMap((k) => k.names);
  expect(new Set(names).size).toBe(names.length);
  expect([told({ kind: 'nails', count: 1 }), told({ kind: 'plank', count: 2 }), told({ kind: 'copper', count: 3 }), told({ kind: 'iron knife', count: 2 }), told({ kind: 'mallet', count: 1 })]).toEqual(['1 nail', '2 planks', '3 copper', '2 iron knives', '1 mallet']);
  expect(['tacos', 'Pumpkin pies', 'potatoes', 'a pumpkin'].map(stackKindOf)).toEqual(['fish tacos', 'pumpkin pie', 'potato', 'pumpkin']);
});

describe('the age of goods put together (town-8lk.8)', () => {
  const HOUR = 60 * 60_000;
  const SPOILS = Object.keys(STACK_KINDS).filter((kind) => STACK_KINDS[kind].keepsMs);

  test('is the average of the ages joined, weighted by how many of each; with nothing there, their own (criterion 1)', () => {
    expect(together('bread', { count: 4, age: 100 }, { count: 1, age: 600 })).toEqual({ kind: 'bread', count: 5, age: 200 });
    expect(together('bread', { count: 1, age: 100 }, { count: 4, age: 600 })).toEqual({ kind: 'bread', count: 5, age: 500 });
    // One just made counts as of no age.
    expect(together('bread', { count: 3, age: 800 }, { count: 1 })).toEqual({ kind: 'bread', count: 4, age: 600 });
    expect(together('bread', undefined, { count: 2, age: 0.1 })).toEqual({ kind: 'bread', count: 2, age: 0.1 });
    // Of one age, whatever the counts: exactly that.
    expect(together('bread', { count: 3, age: 0.1 }, { count: 7, age: 0.1 }, { count: 1, age: 0.1 }).age).toBe(0.1);
    expect(together('wheat', { count: 3 }, { count: 4 })).toEqual({ kind: 'wheat', count: 7 });
  });

  test.each(SPOILS)('%s: grabbed, dropped, settled, stored, taken out, kept, and collected (criteria 1, 2)', (kind) => {
    const [OLD, NEW] = [{ kind, count: 1, age: 5 * HOUR }, { kind, count: 3, age: HOUR }];
    const joined = { kind, count: 4, age: 2 * HOUR };
    const me = () => ({ ...at(5, 5, { ...NEW }), human: 'rosa' }) as any;
    const lies = () => ground({ ...stack(kind, 1, 5, 5), age: OLD.age });

    const grabbing = me();
    const from = lies();
    applyGrab(from, grabbing, planGrab(from.values(), grabbing) as any);
    expect(grabbing.carrying).toEqual(joined);

    const onto = lies();
    const dropping = me();
    applyDrop(onto, dropping, planDrop(onto, dropping) as any);
    expect(onto.get('stack:5,5')).toMatchObject(joined);

    const under = lies();
    settle(under, NEW, { x: 5, y: 5 }, undefined, () => true);
    expect(under.get('stack:5,5')).toMatchObject(joined);

    const stores: Stores = new Map();
    const storing = me();
    setStored(stores, 'chest', 'rosa', kind, OLD);
    applyDeposit(stores, storing, planDeposit(['chest'], stores, storing) as any);
    expect(storedIn(stores, 'chest', 'rosa', kind)).toEqual(joined);

    const taking = me();
    setStored(stores, 'chest', 'rosa', kind, OLD);
    applyWithdraw(stores, taking, planWithdraw(['chest'], stores, taking, kind) as any);
    expect(taking.carrying).toEqual(joined);

    const kept = loadKept([]);
    keepGoods(kept, 'rosa', OLD);
    keepGoods(kept, 'rosa', NEW);
    expect(keptItems(kept, 'rosa')).toEqual([joined]);
    const board: any = { id: 'board:1', kind: 'board', cells: [[5, 4]] };
    const collecting = { ...me(), carrying: { kind, count: 1, age: 7 * HOUR } };
    applyCollect(kept, collecting, planCollect([board], kept, collecting, kind) as any);
    expect(collecting.carrying).toEqual({ kind, count: 5, age: 3 * HOUR });
  });

  test('part of a stack, joined to another, counts for as many as are joined, not the whole stack (criteria 1, 3)', () => {
    const stacks = ground({ ...stack('bread', 5, 5, 5), age: 400 });
    const me = at(5, 5, { kind: 'bread', count: 3 });
    applyGrab(stacks, me, planGrab(stacks.values(), me, undefined, 1) as any);
    expect([me.carrying, stacks.get('stack:5,5')]).toMatchObject([{ count: 4, age: 100 }, { count: 4, age: 400 }]);
  });

  test('taking part of a stack leaves both parts with its age (criterion 3)', () => {
    const stacks = ground({ ...stack('raw fish', 5, 5, 5), age: 400 });
    const me = at(5, 5);
    applyGrab(stacks, me, planGrab(stacks.values(), me, undefined, 2) as any);
    expect([me.carrying, stacks.get('stack:5,5')]).toMatchObject([{ count: 2, age: 400 }, { count: 3, age: 400 }]);
    applyDrop(stacks, { ...me, position: { x: 7, y: 7 } }, planDrop(stacks, { ...me, position: { x: 7, y: 7 } }, 1) as any);
    expect(stacks.get('stack:7,7')).toMatchObject({ count: 1, age: 400 });
  });

  test('fresh and stale are told from that age: enough fresh ones make a stale one fresh, and enough stale ones a fresh one stale (criterion 4)', () => {
    const { keepsMs } = STACK_KINDS.bread;
    const old = 0.9 * keepsMs!;
    expect(freshness({ kind: 'bread', age: old })).toBe('stale');
    expect(shown(together('bread', { count: 1, age: old }, { count: 1 }))).toEqual({ kind: 'bread', count: 2, freshness: 'fresh' });
    expect(shown(together('bread', { count: 9, age: old }, { count: 1 }))).toEqual({ kind: 'bread', count: 10, freshness: 'stale' });
  });
});

test('a count of goods is worded by the names of its row', () => {
  const words = (kind: string) => [1, 18, 0].map((count) => told({ kind, count }));
  expect(words('potato')).toEqual(['1 potato', '18 potatoes', '0 potatoes']);
  expect(words('berries')).toEqual(['1 berry', '18 berries', '0 berries']);
  expect(words('fish tacos')).toEqual(['1 fish taco', '18 fish tacos', '0 fish tacos']);
  expect(words('bread')).toEqual(['1 bread', '18 bread', '0 bread']);
  expect(['pumpkin', 'baked potato', 'pumpkin soup', 'fish stew', 'blueberry muffin', 'pumpkin pie', 'cooked fish', 'wood'].map((kind) => told({ kind, count: 2 }, 'fresh')))
    .toEqual(['2 fresh pumpkins', '2 fresh baked potatoes', '2 fresh pumpkin soups', '2 fresh fish stews', '2 fresh blueberry muffins', '2 fresh pumpkin pies', '2 fresh cooked fish', '2 fresh wood']);
  expect([spoiledIn('in your store', 'pumpkin pie', 2), spoiledIn('in your store', 'pumpkin pie', 1), spoiledIn('in your store', 'bread', 2)])
    .toEqual(['2 pumpkin pies in your store have spoiled.', '1 pumpkin pie in your store has spoiled.', '2 bread in your store has spoiled.']);
});
