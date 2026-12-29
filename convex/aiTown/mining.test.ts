// Rocks and what comes out of them (town-beo.6, town-r1r.5), run by the engine. That a better pickaxe is faster, and how it
// wears, is in toolmaking.test.ts; what players are told, in api/metal.test.ts.
import { map } from './placedTown.forTests';
import { DAY_MS } from './clock';
import { coinsTown, makeMap } from './coinsTown.forTests';
import { Game } from './game';
import { isRock, planMine } from './mining';
import { ROCKS } from './rocks';
import { isWalkable } from './mapRefresh';
import { stackLimit } from './stacks';
import { TIERS, TOOLS } from './tools';

const rock = (kind: string, x: number, y: number) => ({ id: `${kind.replace(' ', '-')}:${x},${y}`, kind, cells: [[x, y]] });
const COPPER = rock('copper rock', 9, 4);
const SECOND_COPPER = rock('copper rock', 10, 4);
const IRON = rock('iron rock', 8, 5);
const ALL = [COPPER, SECOND_COPPER, IRON];
const belt = (...kinds: string[]) => ({ belt: kinds.map((kind) => ({ kind, count: 1 })) });
const { ms, backMs } = ROCKS['copper rock'];
/** Rosa at (9, 5) and Bo at (10, 5), by the rocks. */
const quarry = (things = ALL, rosa: object = belt('wooden pickaxe'), bo: object = belt('wooden pickaxe')) => {
  const t = coinsTown([{ id: 'p:1', ...rosa }, { id: 'p:2', ...bo }], { things });
  t.events();
  return { ...t, mine: (count?: number, playerId = 'p:1') => t.attempt('mine', { playerId, ...(count ? { count } : {}) }), ore: () => [...t.game.world.stacks.values()].map(({ kind, count, x, y }) => ({ kind, count, x, y })) };
};

test.each([
  ['copper rock', undefined, "Can't mine: noPickaxe"],
  ['copper rock', 'wooden axe', "Can't mine: noPickaxe"],
  ['copper rock', 'wooden pickaxe', 'done'],
  ['copper rock', 'copper pickaxe', 'done'],
  ['copper rock', 'iron pickaxe', 'done'],
  ['iron rock', undefined, "Can't mine: noPickaxe"],
  ['iron rock', 'wooden pickaxe', "Can't mine: tooSoft"],
  ['iron rock', 'copper pickaxe', 'done'],
  ['iron rock', 'iron pickaxe', 'done'],
])('a %s with %s on the belt: %s', (kind, tool, answer) => {
  const t = quarry([rock(kind, 9, 4)], tool ? belt(tool) : {});
  expect(t.mine()).toBe(answer);
  if (answer !== 'done') return;
  const { gives, ore } = ROCKS[kind];
  t.pass(ROCKS[kind].ms / TIERS[TOOLS[tool!].tier].speed + 1);
  // At their feet, for anyone.
  expect(t.ore()).toEqual([{ kind: ore, count: gives, x: 9, y: 5 }]);
  expect(t.events('worked').map((e) => e.data)).toEqual([
    { kind: 'worked', playerId: 'p:1', doing: 'mining', thing: kind, count: gives, reason: 'done', text: `You mined a${kind.startsWith('i') ? 'n' : ''} ${kind}. ${gives} ${ore} lies on the ground where you are.` },
  ]);
});

test('a pickaxe in the arms mines nothing', () => {
  expect(quarry(ALL, { carrying: { kind: 'iron pickaxe', count: 1 } }).mine()).toBe("Can't mine: noPickaxe");
});

test('one player mines a rock at a time: another takes the next, or is refused', () => {
  const two = quarry([COPPER, SECOND_COPPER]);
  expect([two.mine(), two.mine(1, 'p:2')]).toEqual(['done', 'done']);
  expect(['p:1', 'p:2'].map((id) => two.p(id).crafting)).toMatchObject([{ thingId: COPPER.id }, { thingId: SECOND_COPPER.id }]);
  const one = quarry([COPPER]);
  expect([one.mine(), one.mine(1, 'p:2'), one.mine()]).toEqual(['done', "Can't mine: taken", "Can't mine: already"]);
});

test('several are mined one after another, as many as are in reach and of one kind', () => {
  const t = quarry(ALL, belt('copper pickaxe'));
  t.mine(9);
  expect(t.p('p:1').crafting).toMatchObject({ doing: 'mining', count: 2 });
  t.pass((2 * ms) / 1.5 + 1);
  expect(t.ore()).toEqual([{ kind: 'copper ore', count: 8, x: 9, y: 5 }]);
  expect(t.p('p:1').belt).toEqual([{ kind: 'copper pickaxe', count: 1, wear: 4 }]);
  expect(t.events('worked')[0].data).toMatchObject({ count: 8, reason: 'done', text: 'You mined 2 copper rocks. 8 copper ore lies on the ground where you are.' });
});

test('with the pickaxe broken no more is mined, and what came out stays', () => {
  const t = quarry(ALL, { belt: [{ kind: 'wooden pickaxe', count: 1, wear: 98 }] });
  t.mine(2);
  t.pass(2 * ms);
  expect(t.ore()).toMatchObject([{ kind: 'copper ore', count: 4 }]);
  expect(t.events('worked')[0].data).toMatchObject({ count: 4, reason: 'noTool', text: 'You mined a copper rock. 4 copper ore lies on the ground where you are. The tool for it is no longer on your belt.' });
});

test('cut short, the rock is as it was, and nothing is worn', () => {
  const t = quarry();
  t.mine();
  t.pass(ms / 1.25 - 1);
  t.input('moveTo', { playerId: 'p:1', destination: null });
  expect([t.ore(), t.game.world.things.size, t.p('p:1').belt]).toEqual([[], 0, belt('wooden pickaxe').belt]);
  expect(t.events('worked')[0].data).toMatchObject({ count: 0, reason: 'stopped' });
});

test('a mined rock is rubble that blocks as it did, and has ore again after its days, across a save and a load', () => {
  const t = quarry([COPPER]);
  t.mine();
  t.pass(ms / 1.25 + 1);
  expect(t.mine()).toBe("Can't mine: rubble");
  expect(isWalkable(t.game.worldMap, { x: 9, y: 4 })).toBe(false);
  t.pass(backMs / 2);
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const saved = structuredClone(JSON.parse(JSON.stringify(t.game.world.serialize())));
  const game = new Game(engine, 'world' as any, { world: saved, playerDescriptions: [], agentDescriptions: [], worldMap: makeMap([COPPER]) });
  const left = game.world.things.get(COPPER.id)!.minedFor!;
  expect(left).toBeGreaterThan(backMs / 2 - 2000);
  game.world.tickThings(left - 1);
  expect(planMine([COPPER], game.world.things, t.p('p:1'), () => undefined)).toEqual({ ok: false, reason: 'rubble' });
  game.world.tickThings(1);
  expect(planMine([COPPER], game.world.things, t.p('p:1'), () => undefined)).toMatchObject({ ok: true });
  expect(game.world.things.size).toBe(0);
});

test('the map has five of copper and four of iron, iron gives less and is longer gone, and a stack holds what one gives', () => {
  const rocks = map.things!.filter((t) => isRock(t.kind)).map((t) => t.kind);
  expect(Object.keys(ROCKS).map((kind) => rocks.filter((k) => k === kind).length)).toEqual([5, 4]);
  const [copper, iron] = Object.values(ROCKS);
  expect([copper.backMs, iron.backMs]).toEqual([3 * DAY_MS, 5 * DAY_MS]);
  expect(iron.gives).toBeLessThan(copper.gives);
  for (const { ore, gives } of Object.values(ROCKS)) expect(gives).toBeLessThanOrEqual(stackLimit(ore));
});
