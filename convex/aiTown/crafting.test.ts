// Water and barrels (town-ryd.4), milling (town-ryd.5), the oven and bread (town-ryd.6): the rules
// and what the engine does with them. What players are told by their commands is in convex/town.test.ts.
import { Game } from './game';
import { appendEvents, tellEvent } from './eventLog';
import { SerializedPlayer } from './player';
import { SerializedWorld } from './world';
import { SerializedWorldMap } from './worldMap';
import { BREAD, STACK_KINDS, STALE_FROM, Stack, freshness, stackId } from './stacks';
import { barrelWord, ovenWord } from './containers';
import { LOAF_MS, MILL_MS } from './crafting';
import { EAT_BREAD_MS } from './foods';
import { BUSH_MEAL } from './things';
import { waterInReach, waterInView } from './water';
import { SHIELDS, activityIn } from './commitment';
import { endsActivity } from './salience';
import { DAY_MS } from './clock';
import { feesPaid } from './coinsTown.forTests';
import { oldTown } from './oldTown.forTests';
import { memoryDb } from '../util/memoryDb.forTests';
import { TILE_CLASS } from '../../data/tileClasses';
import { FARMING_CONTRACT, FIRE_CONTRACT, REST_CONTRACT } from '../contract';

const SIZE = 30;
const WATER_TILE = Number(Object.entries(TILE_CLASS).find(([, c]) => c === 'water.open')![0]);
type Cell = [number, number];
const BARRELS = [
  { id: 'barrel:1', kind: 'barrel', cells: [[10, 4]] },
  { id: 'barrel:2', kind: 'barrel', cells: [[10, 6]] },
];
const OVEN = { id: 'oven:1', kind: 'oven', cells: [[15, 4]] };
const MILL = { id: 'windmill:1', kind: 'windmill', cells: [[20, 4], [20, 5]] };
const BUSH = { id: 'bush:1', kind: 'berry bush', cells: [[25, 4]] };
const THINGS = [...BARRELS, OVEN, MILL, BUSH];
// A meadow with those things on it, a pond (0, 0) to (2, 9), and a room from (0, 20) to (5, 25).
const makeMap = (things: SerializedWorldMap['things'] = THINGS): SerializedWorldMap => {
  const layer = (fill: number) => Array.from({ length: SIZE }, () => Array(SIZE).fill(fill));
  const ground = layer(1);
  const objects = layer(-1);
  for (let x = 0; x <= 2; x++) for (let y = 0; y <= 9; y++) [ground[x][y], objects[x][y]] = [WATER_TILE, 1];
  for (const [x, y] of THINGS.flatMap((t) => t.cells)) objects[x][y] = 1;
  const areas = [{ id: 'house', name: 'the house', rect: [0, 20, 5, 25] }];
  return { width: SIZE, height: SIZE, tileSetUrl: '', tileSetDimX: 32, tileSetDimY: 32, tileDim: 32, bgTiles: [ground], objectTiles: [objects], animatedSprites: [], things, areas };
};
const stack = (kind: string, count: number, x: number, y: number, extra: object = {}): Stack => ({ id: stackId(x, y), kind, count, x, y, ...extra });

// A game with CLI players (and a built-in one, whose id is p:9).
function town(players: Array<Partial<SerializedPlayer> & { id: string; at: Cell }>, opts: { things?: SerializedWorld['things']; stacks?: Stack[] } = {}) {
  const world: SerializedWorld = {
    nextId: 100,
    conversations: [],
    agents: [],
    rents: feesPaid(players.map((p) => p.id)),
    players: players.map(({ at: [x, y], ...p }) => ({
      ...(p.id === 'p:9' ? {} : { human: p.id, energy: { value: 90 }, hunger: { value: 90 } }),
      lastInput: 1e12,
      position: { x, y },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      ...p,
    })),
    ...opts,
  };
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const game = new Game(engine, 'world' as any, { world, playerDescriptions: [], agentDescriptions: [], worldMap: makeMap() });
  let now = 1000;
  const input = (name: any, args: any) => game.handleInput(now, name, args);
  const pass = (ms: number) => game.tick((now += ms));
  const p = (id: string) => game.world.players.get(id as any)!;
  // What they have been told since the last look, as sentences, and how events are told.
  const events = (contract = FARMING_CONTRACT) =>
    game.events
      .splice(0)
      // The town's own log is told to nobody.
      .filter((e) => e.to.length)
      .map((e) => tellEvent(1, { at: 0, data: e.data } as any, e.to[0], (id) => ({ playerId: id, name: id }), 0, { bandsOnly: true, contract }) as any);
  const told = () => events().map((e) => e.droppedText ?? e.text);
  const refusal = (name: string, args: any) => {
    try {
      input(name, args);
      return 'done';
    } catch (e) {
      return (e as Error).message;
    }
  };
  const doing = (id: string) => activityIn({ conversations: [] }, p(id), () => '');
  pass(0);
  // What a thing holds, but for its fire (fires.ts).
  const held = (id: string) => {
    const { burnsFor: _, ...rest } = game.world.things.get(id) ?? { id };
    return Object.keys(rest).length > 1 ? rest : undefined;
  };
  return { game, input, pass, p, events, told, refusal, doing, held };
}
const talk = (t: ReturnType<typeof town>, a: string, b: string) => {
  t.input('startConversation', { playerId: a, invitee: b });
  t.input('acceptInvite', { playerId: b, conversationId: [...t.game.world.conversations.keys()][0] });
};
const water = (count: number) => ({ kind: 'water', count });

describe('water (town-ryd.4)', () => {
  test('grab water at open water fills both buckets, or the other one, in no time; the pond never runs out (criteria 1 to 3)', () => {
    const t = town([{ id: 'p:1', at: [3, 5] }]);
    t.input('grab', { playerId: 'p:1', kind: 'water' });
    expect(t.p('p:1').carrying).toEqual(water(2));
    expect(t.refusal('grab', { playerId: 'p:1', kind: 'water' })).toBe("Can't grab water: full");
    t.p('p:1').carrying = water(1);
    t.input('grab', { playerId: 'p:1', kind: 'water' });
    expect(t.p('p:1').carrying).toEqual(water(2));
    delete t.p('p:1').carrying;
    t.input('grab', { playerId: 'p:1', kind: 'water', count: 1 });
    expect(t.p('p:1').carrying).toEqual(water(1));
    t.p('p:1').carrying = { kind: 'wheat', count: 1 };
    expect(t.refusal('grab', { playerId: 'p:1', kind: 'water' })).toBe("Can't grab water: otherKind");
    expect(t.game.world.things.size).toBe(0);
  });

  test('on the town map water is reached from the banks of the pond, the stream and the lake, and from the bridge; seen from as far as its place, never from a room (criteria 1, 4, 19)', () => {
    const map = oldTown();
    // On the bridge, the stream north of it.
    expect(waterInReach(map, { position: { x: 25, y: 26 } })).toEqual({ x: 25, y: 25 });
    expect(waterInReach(map, { position: { x: 21, y: 15 } })).toBeDefined();
    expect(waterInReach(map, { position: { x: 25, y: 36 } })).toBeDefined();
    expect(waterInReach(map, { position: { x: 45, y: 22 } })).toBeUndefined();
    expect(waterInView(map, { position: { x: 63, y: 0 } })).toBeUndefined();
    expect(waterInView(map, { position: { x: 21, y: 15 }, inside: 'bakery' })).toBeUndefined();
  });

  test('dropped, all of it is tipped out; one who falls asleep or is removed spills it and is told (criterion 6)', () => {
    const t = town([
      { id: 'p:1', at: [5, 5], carrying: water(2) },
      { id: 'p:3', at: [8, 12], carrying: water(1), energy: { value: 0.001 } },
      { id: 'p:4', at: [10, 12], carrying: water(2), lastInput: -1e9 },
    ], { stacks: [stack('wheat', 25, 5, 5)] });
    t.input('drop', { playerId: 'p:1', count: 1 });
    expect(t.p('p:1').carrying).toBeUndefined();
    t.pass(100);
    expect(t.events()).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'fellAsleep', text: 'You are exhausted and fall asleep where you stand. You spilled 1 water.' }),
      expect.objectContaining({ kind: 'removed', droppedText: 'You spilled 2 water.' }),
    ]));
    expect([...t.game.world.stacks.values()]).toEqual([stack('wheat', 25, 5, 5)]);
  });
});

describe('barrels (town-ryd.4)', () => {
  test('put pours in what is carried, what does not fit stays; the nearest that is not full, ties north first (criteria 8, 9, 11)', () => {
    const t = town([{ id: 'p:1', at: [11, 5], carrying: water(2) }], { things: [{ id: 'barrel:1', water: 24 }] });
    t.input('put', { playerId: 'p:1', into: 'barrel' });
    expect([t.held('barrel:1'), t.p('p:1').carrying]).toEqual([{ id: 'barrel:1', water: 25 }, water(1)]);
    t.input('put', { playerId: 'p:1', into: 'barrel' });
    expect([t.held('barrel:2'), t.p('p:1').carrying]).toEqual([{ id: 'barrel:2', water: 1 }, undefined]);
    expect(t.refusal('put', { playerId: 'p:1', into: 'barrel' })).toBe("Can't put: empty");
    t.p('p:1').carrying = { kind: 'flour', count: 3 };
    expect(t.refusal('put', { playerId: 'p:1', into: 'barrel' })).toBe("Can't put: wrongKind");
    // Nobody is told of any of it (criterion 20).
    expect(t.events()).toEqual([]);
  });

  test('two players in one step are served in order: the second gets what is left, or is refused; built-in characters do neither (criteria 10, 13, 22, 24)', () => {
    const t = town([{ id: 'p:1', at: [9, 4] }, { id: 'p:2', at: [11, 4] }, { id: 'p:9', at: [10, 3] }], { things: [{ id: 'barrel:1', water: 3 }] });
    t.input('grab', { playerId: 'p:1', kind: 'water' });
    t.input('grab', { playerId: 'p:2', kind: 'water' });
    expect([t.p('p:1').carrying, t.p('p:2').carrying]).toEqual([water(2), water(1)]);
    // Empty, it has no state.
    expect(t.held('barrel:1')).toBeUndefined();
    expect(t.refusal('grab', { playerId: 'p:2', kind: 'water' })).toBe("Can't grab water: none");
    for (const name of ['grab', 'put']) expect(t.refusal(name, { playerId: 'p:9', kind: 'water', into: 'barrel' })).toBe('No CLI player p:9');
    t.input('setContents', { thingId: 'barrel:1', water: 25 });
    expect(t.refusal('put', { playerId: 'p:1', into: 'barrel' })).toBe("Can't put: full");
  });

  test('what is in one stays, also with nobody in the town, and through a map refresh that keeps it; one off the map is gone (criteria 14, 21)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }], { things: [{ id: 'barrel:1', water: 7 }, { id: 'oven:1', flour: 2 }, { id: 'bush:1', berries: 20 }] });
    t.pass(30 * DAY_MS);
    t.game.world.players.clear();
    t.input('refreshMap', { map: makeMap([{ ...BARRELS[0], cells: [[12, 4]] }, BUSH]) });
    expect(t.game.world.serialize().things).toEqual([{ id: 'barrel:1', water: 7 }, { id: 'bush:1', berries: 20 }]);
  });

  test('how full it is, and what is in an oven, in words (criterion 15; town-ryd.6 criterion 4)', () => {
    const word = (n: number) => barrelWord(new Map([['b', { id: 'b', water: n }]]), 'b');
    expect([0, 1, 9, 10, 19, 20, 24, 25].map(word)).toEqual(['empty', 'some water', 'some water', 'half full', 'half full', 'nearly full', 'nearly full', 'full']);
    const oven = (held: object, baking = false) => ovenWord(new Map([['o', { id: 'o', ...held }]]), 'o', baking, FIRE_CONTRACT);
    expect([oven({}), oven({ flour: 1 }), oven({ water: 1 }), oven({ flour: 1, water: 1 }), oven({ flour: 1, water: 1, burnsFor: 1 }), oven({ flour: 1 }, true)]).toEqual([
      'empty', 'has flour, no water', 'has water, no flour', 'has flour and water', 'ready to bake', 'baking',
    ]);
  });
});

describe('milling (town-ryd.5)', () => {
  test('all the wheat carried becomes flour, a second for each, several at one windmill at once; it is told, and ends the activity (criteria 4 to 7, 9, 10)', () => {
    const t = town([{ id: 'p:1', at: [19, 5], carrying: { kind: 'wheat', count: 12 } }, { id: 'p:2', at: [21, 4], carrying: { kind: 'wheat', count: 25 } }]);
    const energy = t.p('p:1').energy!.value;
    for (const playerId of ['p:1', 'p:2']) t.input('mill', { playerId });
    expect(t.doing('p:1')).toEqual({ kind: 'milling', text: 'milling' });
    expect(SHIELDS.milling).toBe(SHIELDS.eating);
    t.pass(12 * MILL_MS - 100);
    expect(t.p('p:1').carrying).toEqual({ kind: 'wheat', count: 12 });
    t.pass(100);
    expect(t.p('p:1')).toMatchObject({ carrying: { kind: 'flour', count: 12 } });
    expect(t.doing('p:1').kind).toBe('nothing');
    expect(t.told()).toEqual(['You milled 12 wheat into 12 flour.']);
    expect(endsActivity({ kind: 'milled', playerId: 'p:1', count: 12, reason: 'done' })).toBe(true);
    // No energy but that of being awake.
    expect(energy - t.p('p:1').energy!.value).toBeLessThan(1);
    t.pass(13 * MILL_MS);
    expect(t.told()).toEqual(['You milled 25 wheat into 25 flour.']);
  });

  test('ended early, nothing is milled and they are told why (criterion 8)', () => {
    const end = (act: (t: ReturnType<typeof town>) => void, extra: object = {}) => {
      const t = town([{ id: 'p:1', at: [19, 5], carrying: { kind: 'wheat', count: 12 }, ...extra }, { id: 'p:2', at: [18, 5] }]);
      t.input('mill', { playerId: 'p:1' });
      t.pass(100);
      act(t);
      t.pass(16);
      const lies = [...t.game.world.stacks.values()].map((s) => s.kind);
      return [t.told().find((x) => /mill/.test(x)), t.p('p:1').carrying?.kind ?? lies[0]];
    };
    const none = "You didn't finish milling, and no flour was made.";
    expect(end((t) => t.input('moveTo', { playerId: 'p:1', destination: null }))).toEqual([`${none} You stopped.`, 'wheat']);
    expect(end((t) => t.input('moveTo', { playerId: 'p:1', destination: { x: 18, y: 8 } }))).toEqual([`${none} You moved away.`, 'wheat']);
    // A conversation ends nothing: the wheat is flour in its time.
    expect(end((t) => (talk(t, 'p:1', 'p:2'), t.pass(13 * MILL_MS)))).toEqual(['p:2 accepted your invite. You can talk from where you are, and you go on milling.', 'flour']);
    expect(end((t) => t.pass(5000), { energy: { value: 0.005 } })).toEqual([`${none} You fell asleep.`, 'wheat']);
  });

  test('a map refresh that takes the windmill away ends it: the wheat is kept, and they are told (town-3fb.9)', () => {
    const t = town([{ id: 'p:1', at: [19, 5], carrying: { kind: 'wheat', count: 12 } }]);
    t.input('mill', { playerId: 'p:1' });
    t.pass(100);
    t.input('refreshMap', { map: makeMap(THINGS.filter((x) => x !== MILL)) });
    t.pass(16);
    expect(t.told()).toEqual(["You didn't finish milling, and no flour was made. What you worked at is gone."]);
    expect(t.p('p:1').carrying).toEqual({ kind: 'wheat', count: 12 });
    expect(t.doing('p:1').kind).toBe('nothing');
  });

  test('refused away from a windmill, without wheat, out cold, and to built-in characters (criteria 3, 11, 17)', () => {
    const wheat = { carrying: { kind: 'wheat', count: 3 } };
    const t = town([{ id: 'p:1', at: [17, 5], ...wheat }, { id: 'p:2', at: [19, 3] }, { id: 'p:3', at: [19, 6], ...wheat, energy: { value: 20, level: 2 }, sleep: { on: 'ground', since: 0 } }, { id: 'p:9', at: [21, 5] }]);
    expect(['p:1', 'p:2', 'p:3', 'p:9'].map((playerId) => t.refusal('mill', { playerId }))).toEqual([
      "Can't mill: none", "Can't mill: noWheat", "Can't work while asleep", 'No CLI player p:9',
    ]);
  });
});

describe('baking (town-ryd.6)', () => {
  // Lit (town-8lk.6); what is said of an oven that is not is in oven.test.ts.
  const LIT = { burnsFor: DAY_MS };
  const full = { id: 'oven:1', flour: 25, water: 25, ...LIT };

  test('loaded one ingredient at a time, by several in order, and what does not fit stays (criteria 1, 2, 28)', () => {
    const t = town([{ id: 'p:1', at: [14, 4], carrying: { kind: 'flour', count: 20 } }, { id: 'p:2', at: [16, 4], carrying: { kind: 'flour', count: 9 } }, { id: 'p:3', at: [15, 5], carrying: water(2) }]);
    for (const playerId of ['p:1', 'p:2', 'p:3']) t.input('put', { playerId, into: 'oven' });
    expect(t.held('oven:1')).toEqual({ id: 'oven:1', flour: 25, water: 2 });
    expect([t.p('p:1').carrying, t.p('p:2').carrying, t.p('p:3').carrying]).toEqual([undefined, { kind: 'flour', count: 4 }, undefined]);
    // Bread goes in neither (criterion 11).
    t.p('p:1').carrying = { kind: 'bread', count: 1 };
    expect(t.refusal('put', { playerId: 'p:1', into: 'oven' })).toBe("Can't put: wrongKind");
  });

  test('20 seconds a bread, one after another, until the count, an ingredient runs out, or 5 are carried; the end says how many and why (criteria 5, 6, 26)', () => {
    const bake = (oven: object, args: object = {}, carrying?: { kind: string; count: number }) => {
      const t = town([{ id: 'p:1', at: [14, 4], carrying }], { things: [{ id: 'oven:1', ...LIT, ...oven }] });
      t.input('bake', { playerId: 'p:1', ...args });
      expect(t.doing('p:1')).toEqual({ kind: 'baking', text: 'baking' });
      t.pass(LOAF_MS - 1);
      expect(t.p('p:1').carrying?.count).toBe(carrying?.count);
      for (let i = 0; i < 6; i++) t.pass(LOAF_MS);
      expect(t.p('p:1').crafting).toBeUndefined();
      return [t.told()[0], t.p('p:1').carrying?.count, t.held('oven:1')];
    };
    expect(bake({ flour: 9, water: 3 })).toEqual(['You baked 3 bread. The water ran out.', 3, { id: 'oven:1', flour: 6, wear: 3 }]);
    expect(bake({ flour: 1, water: 3 })).toEqual(['You baked 1 bread. The flour ran out.', 1, { id: 'oven:1', water: 2, wear: 1 }]);
    expect(bake({ flour: 2, water: 2 })).toEqual(['You baked 2 bread. The flour and the water ran out.', 2, { id: 'oven:1', wear: 2 }]);
    expect(bake(full, { count: 2 })).toEqual(['You baked 2 bread, as many as you set out to.', 2, { id: 'oven:1', flour: 23, water: 23, wear: 2 }]);
    expect(bake(full, {}, { kind: 'bread', count: 2 })).toEqual(['You baked 3 bread. You carry as much bread as you can.', 5, { id: 'oven:1', flour: 22, water: 22, wear: 3 }]);
  });

  test('a loaf just baked brings the age of the bread carried down, by how many there are (town-8lk.8 criterion 1)', () => {
    const t = town([{ id: 'p:1', at: [14, 4], carrying: { kind: 'bread', count: 1, age: 1000 } }], { things: [full] });
    t.input('bake', { playerId: 'p:1', count: 1 });
    (t.p('p:1').crafting as { left: number }).left = 1;
    t.pass(1);
    // 1003.5 as it is taken out: out in the town it keeps 2 days for the 7 in a room.
    expect(t.p('p:1').carrying).toEqual({ kind: 'bread', count: 2, age: 1003.5 / 2 });
  });

  test('ended early, what is baked is kept and the one in the oven uses nothing; baking costs no energy but that of being awake (criteria 7, 10)', () => {
    const t = town([{ id: 'p:1', at: [14, 4] }, { id: 'p:2', at: [5, 15] }], { things: [full] });
    t.input('bake', { playerId: 'p:1' });
    t.pass(LOAF_MS + 5000);
    expect(t.p('p:1').energy!.value).toBe(t.p('p:2').energy!.value);
    t.input('moveTo', { playerId: 'p:1', destination: null });
    expect(t.p('p:1').carrying).toMatchObject({ kind: 'bread', count: 1 });
    expect(t.held('oven:1')).toEqual({ id: 'oven:1', flour: 24, water: 24, wear: 1 });
    expect(t.told()).toEqual(['You baked 1 bread. You stopped.']);
    t.input('bake', { playerId: 'p:1' });
    t.pass(1000);
    t.input('moveTo', { playerId: 'p:1', destination: { x: 14, y: 8 } });
    expect(t.told()).toEqual(['You baked no bread. You moved away.']);
  });

  test('refused: no oven, one that lacks something, another baking there, arms that cannot take bread, out cold, built-in characters (criteria 8, 9, 30)', () => {
    const t = town([{ id: 'p:1', at: [14, 4] }, { id: 'p:2', at: [16, 4] }, { id: 'p:3', at: [5, 5] }, { id: 'p:4', at: [15, 5], energy: { value: 5 }, sleep: { on: 'ground', since: 0 } }, { id: 'p:9', at: [15, 3] }]);
    const refused = (playerId: string) => t.refusal('bake', { playerId });
    expect(refused('p:3')).toBe("Can't bake: none");
    t.input('setContents', { thingId: 'oven:1', wood: 1 });
    expect(refused('p:1')).toBe("Can't bake: lacks");
    t.input('setContents', { thingId: 'oven:1', flour: 5, water: 5 });
    t.p('p:2').carrying = { kind: 'flour', count: 1 };
    expect(refused('p:2')).toBe("Can't bake: otherKind");
    t.p('p:2').carrying = { kind: 'bread', count: 5 };
    expect(refused('p:2')).toBe("Can't bake: full");
    delete t.p('p:2').carrying;
    t.input('bake', { playerId: 'p:1' });
    expect([refused('p:2'), refused('p:4'), refused('p:9')]).toEqual(["Can't bake: taken", "Can't work while asleep", 'No CLI player p:9']);
  });
});

describe('eating (town-ryd.6)', () => {
  const eatBread = { playerId: 'p:1', label: 'bread' };

  test('a bread takes 5 seconds and fills hunger from anything: from the arms first, else from a stack within reach (criteria 12, 13, 26)', () => {
    const t = town([{ id: 'p:1', at: [5, 15], hunger: { value: 3, level: 2 }, carrying: { kind: 'bread', count: 2 } }], { stacks: [stack('bread', 4, 5, 14)] });
    t.input('eat', eatBread);
    expect(t.doing('p:1')).toEqual({ kind: 'eating', text: 'eating bread' });
    t.pass(EAT_BREAD_MS - 1);
    expect(t.p('p:1').hunger!.value).toBe(3);
    t.pass(1);
    expect(t.p('p:1')).toMatchObject({ hunger: { value: 100 }, carrying: { count: 1 } });
    expect(t.doing('p:1').kind).toBe('nothing');
    expect(t.events()).toMatchObject([{ kind: 'ateBread', reason: 'full', state: 'fine', text: 'You ate a bread, and you are full.' }]);
    expect(t.refusal('eat', eatBread)).toBe('Already full');
    t.p('p:1').hunger = { value: 60 };
    delete t.p('p:1').carrying;
    t.input('eat', eatBread);
    t.pass(EAT_BREAD_MS);
    expect(t.game.world.stacks.get('stack:5,14')).toMatchObject({ count: 3 });
    expect(t.p('p:1').carrying).toBeUndefined();
  });

  test('ended early the bread is untouched; someone else taking it ends it (criterion 12)', () => {
    const t = town([{ id: 'p:1', at: [5, 15], hunger: { value: 30 } }, { id: 'p:2', at: [5, 13] }], { stacks: [stack('bread', 1, 5, 14)] });
    t.input('eat', eatBread);
    t.pass(4000);
    t.input('moveTo', { playerId: 'p:1', destination: null });
    expect(t.told()).toEqual(["You didn't finish the bread, and it is untouched. You stopped."]);
    expect([Math.round(t.p('p:1').hunger!.value), t.game.world.stacks.get('stack:5,14')?.count]).toEqual([30, 1]);
    t.input('eat', eatBread);
    t.input('grab', { playerId: 'p:2' });
    t.pass(EAT_BREAD_MS);
    expect(t.told()).toEqual(['The bread you were eating is gone.']);
    expect(t.p('p:1').hunger!.value).toBeLessThan(31);
    expect(t.refusal('eat', eatBread)).toBe('No bread to eat');
  });

  test('a full berry bush is half a meal (criterion 23)', () => {
    expect(BUSH_MEAL).toBe(50);
    const t = town([{ id: 'p:1', at: [25, 5], hunger: { value: 20 } }]);
    t.input('eat', { playerId: 'p:1', thingId: 'bush:1' });
    t.pass(10_000);
    expect(t.events()).toMatchObject([{ kind: 'stoppedEating', reason: 'bare' }]);
    expect(t.p('p:1').hunger!.value).toBeCloseTo(70);
  });
});

describe('keeping bread (town-ryd.6)', () => {
  const week = STACK_KINDS[BREAD].keepsMs!;
  const outdoors = STACK_KINDS[BREAD].keepsOutdoorsMs!;
  const breads = (t: ReturnType<typeof town>) => [...t.game.world.stacks.keys()].sort();

  test('a week in a room, two days outdoors; carried, it ages where its carrier is; wheat and flour never spoil (criteria 16, 19, 21)', () => {
    expect([week, outdoors]).toEqual([7 * DAY_MS, 2 * DAY_MS]);
    const t = town(
      [{ id: 'p:1', at: [8, 15], carrying: { kind: 'bread', count: 2 } }, { id: 'p:2', at: [2, 22], inside: 'house', carrying: { kind: 'bread', count: 2 } }],
      { stacks: [stack('bread', 1, 12, 12), stack('bread', 1, 3, 23, { area: 'house' }), stack('wheat', 5, 12, 13), stack('flour', 5, 12, 14)] },
    );
    // Time passing for players who are kept fed and rested.
    const pass = (ms: number) => {
      for (let left = ms; left > 0; left -= 60_000) {
        for (const id of ['p:1', 'p:2']) Object.assign(t.p(id), { hunger: { value: 90 }, energy: { value: 90 } });
        t.pass(Math.min(left, 60_000));
      }
    };
    pass(2 * DAY_MS - 1000);
    expect(breads(t)).toHaveLength(4);
    t.game.events = [];
    pass(1000);
    expect(breads(t)).toEqual(['stack:12,13', 'stack:12,14', 'stack:3,23']);
    // The one who carried it is told; nobody of the stack on the ground.
    expect(t.game.events.filter((e) => e.data.kind === 'spoiled').map((e) => e.to)).toEqual([['p:1']]);
    expect(t.told()).toContain('Your bread has spoiled.');
    pass(5 * DAY_MS - 1000);
    expect(t.p('p:2').carrying).toMatchObject({ count: 2 });
    pass(1000);
    expect(t.p('p:2').carrying).toBeUndefined();
    expect(breads(t)).toEqual(['stack:12,13', 'stack:12,14']);
  });

  test('one age a stack: put together it is the average by how many are in each, split they keep it, and moved it goes on (criterion 17; town-8lk.8 criteria 1, 3)', () => {
    const t = town([{ id: 'p:1', at: [8, 15] }], { stacks: [stack('bread', 3, 8, 15, { age: 1000 }), stack('bread', 2, 8, 14, { age: 4000 })] });
    t.input('grab', { playerId: 'p:1', count: 1 });
    expect(t.p('p:1').carrying).toEqual({ kind: 'bread', count: 1, age: 1000 });
    t.p('p:1').position = { x: 8, y: 13 };
    t.input('grab', { playerId: 'p:1' });
    expect(t.p('p:1').carrying).toEqual({ kind: 'bread', count: 3, age: 3000 });
    t.p('p:1').position = { x: 8, y: 15 };
    t.input('drop', { playerId: 'p:1', count: 2 });
    expect([t.game.world.stacks.get('stack:8,15'), t.p('p:1').carrying]).toMatchObject([{ count: 4, age: 2000 }, { count: 1, age: 3000 }]);
    t.pass(100);
    expect(t.p('p:1').carrying!.age).toBe(3000 + (100 * week) / outdoors);
    // Dropped by leaving, it is put together in the same way: 4 of 2350 and 1 of 3350.
    t.input('leave', { playerId: 'p:1' });
    expect(t.game.world.stacks.get('stack:8,15')).toMatchObject({ count: 5, age: 2550 });
  });

  test('fresh, then stale; stale bread feeds as well (criterion 18)', () => {
    const age = STALE_FROM * week;
    expect([freshness({ kind: 'bread' }), freshness({ kind: 'bread', age: age - 1 }), freshness({ kind: 'bread', age }), freshness({ kind: 'wheat' })]).toEqual(['fresh', 'fresh', 'stale', undefined]);
    const t = town([{ id: 'p:1', at: [5, 15], hunger: { value: 1, level: 2 }, carrying: { kind: 'bread', count: 1, age } }]);
    t.input('eat', { playerId: 'p:1', label: 'bread' });
    t.pass(EAT_BREAD_MS);
    expect(t.p('p:1').hunger!.value).toBe(100);
  });

  test('while the town is empty the engine stands still, and stopped time never counts (criterion 20)', () => {
    const t = town([], { stacks: [stack('bread', 1, 5, 14)] });
    const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true, currentTime: 100 * DAY_MS } as any;
    const later = new Game(engine, 'world' as any, { world: t.game.world.serialize(), playerDescriptions: [], agentDescriptions: [], worldMap: makeMap() });
    later.tick(100 * DAY_MS + 100);
    expect(later.world.stacks.get('stack:5,14')?.age).toBe((100 * week) / outdoors);
  });
});

test('others in view see someone milling, baking and eating a bread; an older CLI, someone standing there (town-ryd.5 criteria 7, 17; town-ryd.6 criteria 26, 30)', async () => {
  const t = town(
    [{ id: 'p:1', at: [19, 5], carrying: { kind: 'wheat', count: 3 } }, { id: 'p:2', at: [17, 8] }],
    { things: [{ id: 'oven:1', flour: 5, water: 5, burnsFor: DAY_MS }] },
  );
  const news: any[] = [];
  const seen = (act: () => void) => {
    t.game.events = [];
    t.game.beginStep(0);
    act();
    const changes = (t.game.takeDiff().events ?? []).filter((e) => e.data.kind === 'activityChanged');
    news.push(...changes);
    return changes.map((e) => [e.to[0], (e.data as any).activity, (e.data as any).thing]);
  };
  expect(seen(() => t.input('mill', { playerId: 'p:1' }))).toEqual([['p:2', 'milling', undefined]]);
  expect(seen(() => t.pass(3 * MILL_MS))).toEqual([['p:2', 'standing', undefined]]);
  Object.assign(t.p('p:1'), { position: { x: 14, y: 5 }, carrying: undefined });
  expect(seen(() => t.input('bake', { playerId: 'p:1' }))).toEqual([['p:2', 'baking', undefined]]);
  t.pass(LOAF_MS);
  t.p('p:1').hunger = { value: 20 };
  expect(seen(() => t.input('eat', { playerId: 'p:1', label: 'bread' }))).toEqual([['p:2', 'eating bread', undefined]]);

  const { db, rows } = memoryDb();
  const old = await db.insert('characters', { contract: REST_CONTRACT });
  const current = await db.insert('characters', { contract: FARMING_CONTRACT });
  const own = (['milled', 'baked'] as const).map((kind) => ({ data: { kind, playerId: 'p:2', count: 1, reason: 'done' as const }, players: ['p:2'], to: ['p:2'] }));
  for (const [key, kept] of [[old, 0], [current, 6]] as const) {
    const before = rows('playerEvents').length;
    await appendEvents(db as any, 'world' as any, [...news, ...own], () => key);
    expect(rows('playerEvents').length - before).toBe(kept);
  }
});
