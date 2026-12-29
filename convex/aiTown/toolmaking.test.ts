// Tools at work (town-p59.8): made at a workbench, making their job faster, wearing with use and breaking. How a tool goes
// from one place to another is in toolPaths.test.ts, and which tool does a job in belt.test.ts.
import { WATER_MS } from './fieldWork';
import { BUCKET_WATERS } from './tools';
import { CHOP_MS } from './chopping';
import { feesPaid, coinsTown } from './coinsTown.forTests';
import { TILL_MS } from './farming';
import { nextCatch } from './fishing';
import { COOK_MS as MINUTE } from './recipeTable';
import { ROSA, placedTown, person, standing, LOTS } from './placedTown.forTests';
import { plotIn } from './soil.forTests';
import { Carrying } from './stacks';
import { TIERS, TOOLS, Tier } from './tools';
import { toolGot } from './toolWords';
import { ROCKS } from './rocks';
import { RECIPES } from './recipes';
import { wearTool } from './belt';
import { WORN_OUT } from './wear';
import type { EventData } from './eventLog';

const tool = (kind: string, wear?: number): Carrying => ({ kind, count: 1, ...(wear ? { wear } : {}) });
const wood = (count: number): Carrying => ({ kind: 'wood', count });

const THINGS = [
  { id: 'tree:9,4', kind: 'tree', cells: [[9, 4]] as Array<[number, number]> },
  { id: 'fishing-spot:1', kind: 'fishing spot', cells: [[9, 5]] as Array<[number, number]> },
  { id: 'copper-rock:8,4', kind: 'copper rock', cells: [[8, 4]] as Array<[number, number]> },
  { id: 'anvil:1', kind: 'anvil', cells: [[10, 4]] as Array<[number, number]> },
];
/** One player at (9, 5), with a tree, a fishing spot, a rock, an anvil and a dry field of theirs in reach. */
function yard(player: Parameters<typeof coinsTown>[0][number] | object = {}, cells = 12) {
  const soil = Array.from({ length: cells }, (_, i) => plotIn(7 + (i % 6), 6 + Math.floor(i / 6), 'sown', 'wheat', 'human p:1'));
  const t = coinsTown([{ id: 'p:1', ...player }], { things: THINGS, soil, world: { rents: feesPaid(['human p:1']), things: [{ id: 'anvil:1', holds: [{ kind: 'copper', count: 9 }] }] } });
  t.events();
  return t;
}
type Yard = ReturnType<typeof yard>;

// Each job that can be done with a tool: how it is begun, what one piece takes with bare hands, and how many are done.
// NEEDS_ONE: those that bare hands can't do.
const first = nextCatch(7).left;
const NEEDS_ONE = ['mining', 'hammering', 'gutting'];
const JOBS: Record<string, { begin: [string, object]; ms: number; done: (t: Yard) => boolean; more?: object }> = {
  felling: { begin: ['chop', { seed: 7 }], ms: CHOP_MS, done: (t) => t.game.world.stacks.size > 0 },
  tilling: { begin: ['till', { count: 1 }], ms: TILL_MS, done: (t) => t.game.world.soil.size > 12, more: { position: { x: 3, y: 12 } } },
  fishing: { begin: ['fish', { seed: 7 }], ms: first, done: (t) => t.p('p:1').carrying?.kind === 'raw fish' },
  mining: { begin: ['mine', {}], ms: ROCKS['copper rock'].ms, done: (t) => t.game.world.things.get('copper-rock:8,4')?.minedFor !== undefined },
  hammering: { begin: ['forge', { food: 'nails' }], ms: RECIPES.nails.ms, done: (t) => t.p('p:1').carrying?.kind === 'nails' },
  gutting: { begin: ['gut', {}], ms: RECIPES['gutted fish'].ms, done: (t) => t.p('p:1').carrying?.kind === 'gutted fish', more: { carrying: { kind: 'raw fish', count: 1 } } },
  watering: { begin: ['water', {}], ms: WATER_MS, done: (t) => [...t.game.world.soil.values()].some((p) => p.cell.is === 'growing'), more: { carrying: { kind: 'water', count: 1 } } },
};
const toolOf = (job: string, tier: Tier) => Object.keys(TOOLS).find((kind) => TOOLS[kind].job === job && TOOLS[kind].tier === tier);
const ROWS = Object.keys(JOBS).flatMap((job) => (['wooden', 'copper', 'iron'] as Tier[]).flatMap((tier) => (toolOf(job, tier) ? [[job, tier, toolOf(job, tier)!] as const] : [])));

test('there is a row for every tool of a job that can be done now', () => {
  expect(ROWS.map(([, , kind]) => kind).sort()).toEqual(Object.keys(TOOLS).filter((kind) => TOOLS[kind].job in JOBS).sort());
});

describe.each(ROWS)('%s with a tool of the tier %s: %s', (job, tier, kind) => {
  const { begin, ms, done, more } = JOBS[job];
  const { speed } = TIERS[tier];
  const { wears } = TOOLS[kind];
  const begun = (player: object) => {
    const t = yard({ ...more, ...player });
    expect(t.attempt(...(begin as [string, object]).map((x, i) => (i ? { playerId: 'p:1', ...(x as object) } : x)) as [string, object])).toBe('done');
    return t;
  };
  // Whether the first piece is done just after a time and not just before it.
  const takes = (player: object, time: number) => {
    const t = begun(player);
    t.pass(time - 1);
    const early = done(t);
    t.pass(2);
    return [early, done(t)];
  };
  test('a piece takes its time over the speed of the tool, in any mood, and wears it by one use', () => {
    expect(takes({ belt: [tool(kind)] }, ms / speed)).toEqual([false, true]);
    if (NEEDS_ONE.includes(job)) expect(yard(more).attempt(begin[0], { playerId: 'p:1', ...begin[1] })).toMatch(/: (noTool|noPickaxe)$/);
    else expect(takes({}, ms)).toEqual([false, true]);
    // In the arms it does nothing; there water has to be, and no work starts with the arms full.
    const t = begun({ belt: [tool(kind)] });
    t.pass(ms / speed + 1);
    expect(t.p('p:1').belt).toEqual([tool(kind, wears)]);
    const happy = yard({ ...more, belt: [tool(kind)] });
    happy.input(begin[0], { playerId: 'p:1', ...begin[1], spirits: 'happy' });
    happy.pass((ms * 0.75) / speed - 1);
    expect(done(happy)).toBe(false);
    happy.pass(2);
    expect(done(happy)).toBe(true);
  });
  test('at its last use it breaks, which they are told, and the work goes on', () => {
    const t = begun({ belt: [tool(kind, WORN_OUT - wears)] });
    t.pass(ms / speed + 1);
    expect(done(t)).toBe(true);
    expect(t.p('p:1').belt).toBeUndefined();
    const scrap = tier === 'wooden' ? {} : { scrap: { kind: `${tier} scrap`, count: 1 } };
    expect(t.events('toolBroke').map((e) => e.data)).toEqual([{ kind: 'toolBroke', playerId: 'p:1', tool: kind, ...scrap }]);
    expect([...t.game.world.stacks.values()].filter((s) => s.kind.endsWith('scrap')).map(({ kind: k, count }) => ({ kind: k, count }))).toEqual(scrap.scrap ? [scrap.scrap] : []);
  });
  test(`it has ${WORN_OUT / wears} uses in it`, () => {
    const who = { belt: [tool(kind)] as Carrying[] | undefined };
    let uses = 0;
    for (; who.belt; uses++) wearTool(who, TOOLS[kind].job);
    expect(uses).toBe({ felling: 50, mining: 50, hammering: 200 }[job] ?? 100);
  });
});

test('a hoe that breaks in the middle of a run leaves the rest of it to bare hands', () => {
  const t = yard({ belt: [tool('wooden hoe', 99)], position: { x: 3, y: 12 } }, 0);
  t.input('till', { playerId: 'p:1', count: 2 });
  t.pass(TILL_MS / 1.25 + 1);
  expect([t.game.world.soil.size, t.p('p:1').belt, t.p('p:1').tilling!.left]).toEqual([1, undefined, TILL_MS - 1]);
  expect(t.events('toolBroke')).toHaveLength(1);
});

test('that a tool is nearly worn out is told once', () => {
  const t = yard({ belt: [tool('wooden hoe', 74)], position: { x: 3, y: 12 } }, 0);
  t.input('till', { playerId: 'p:1', count: 3 });
  for (let i = 0; i < 400; i++) t.pass(1000);
  expect(t.game.world.soil.size).toBe(3);
  expect(t.events('toolWorn').map((e) => e.data)).toEqual([{ kind: 'toolWorn', playerId: 'p:1', tool: 'wooden hoe' }]);
  expect(t.p('p:1').belt).toEqual([tool('wooden hoe', 77)]);
});

test('a stint of fishing with nothing caught wears the rod by one cast, and one with a catch by no more than its catches', () => {
  const t = yard({ belt: [tool('wooden rod')] });
  t.input('fish', { playerId: 'p:1', seed: 7 });
  t.pass(10);
  t.input('moveTo', { playerId: 'p:1', destination: null });
  expect(t.p('p:1').belt).toEqual([tool('wooden rod', 1)]);
  t.input('fish', { playerId: 'p:1', seed: 7 });
  t.pass(first / 1.25 + 1);
  t.input('moveTo', { playerId: 'p:1', destination: null });
  expect(t.p('p:1').belt).toEqual([tool('wooden rod', 2)]);
});

test.each([[undefined, BUCKET_WATERS], ['copper watering can', 10], ['iron watering can', 15]] as const)('with %s on the belt a bucket waters %i cells', (kind, cells) => {
  const t = yard({ carrying: { kind: 'water', count: 1 }, ...(kind ? { belt: [tool(kind)] } : {}) }, 18);
  t.input('water', { playerId: 'p:1' });
  for (let i = 0; i < 1600; i++) t.pass(1000);
  expect(t.events('watered').map((e) => e.data)).toMatchObject([{ tiles: cells, reason: 'empty' }]);
});

describe('at a workbench', () => {
  const [lot] = LOTS;
  /** Bram's workbench, and Rosa beside it. */
  const bench = (player: object = {}) => placedTown([person('p:1', lot.x + 1, lot.y, { human: ROSA.character, carrying: wood(4), ...player })], { placed: standing({ kind: 'workbench', ...lot }) });
  const make = (t: ReturnType<typeof bench>, food: string, count?: number) => t.input('make', { playerId: 'p:1', food, ...(count ? { count } : {}) });
  const ended = (t: ReturnType<typeof bench>) => t.told('p:1').filter((e: EventData) => e.kind === 'worked');
  const TOOLMAKING = Object.keys(RECIPES).filter((makes) => RECIPES[makes].doing === 'toolmaking');

  test('the tools made there are those of wood', () => {
    expect(TOOLMAKING.sort()).toEqual(['mallet', 'wooden axe', 'wooden hoe', 'wooden pickaxe', 'wooden rod']);
  });

  test.each(TOOLMAKING)("anyone makes a %s of two logs in a minute, at another's workbench and for nothing, and it hangs on their belt", (kind) => {
    const t = bench({ coins: 0 });
    make(t, kind);
    expect(t.p('p:1').carrying).toEqual(wood(2));
    t.pass(MINUTE / 1000 - 1);
    expect(t.p('p:1').belt).toBeUndefined();
    t.pass(2);
    expect([t.p('p:1').belt, t.p('p:1').carrying, t.p('p:1').coins]).toEqual([[tool(kind)], wood(2), 0]);
    expect(ended(t)).toEqual([{ kind: 'worked', playerId: 'p:1', doing: 'toolmaking', thing: 'workbench', count: 1, reason: 'done', text: `You made 1 ${kind}. It is on your belt. ${toolGot(kind, 'belt')}` }]);
  });

  test('several go on the belt, then into empty arms, then on the ground beside, each by itself', () => {
    const t = bench({ carrying: wood(9) });
    make(t, 'wooden axe', 4);
    // One log is over, so the arms are not empty.
    expect(t.p('p:1').carrying).toEqual(wood(1));
    t.pass((4 * MINUTE) / 1000 + 1);
    expect([t.p('p:1').belt, t.p('p:1').carrying]).toEqual([[tool('wooden axe'), tool('wooden axe')], wood(1)]);
    expect([...t.game.world.stacks.values()].map(({ kind, count }) => ({ kind, count }))).toEqual([tool('wooden axe'), tool('wooden axe')]);
    expect(ended(t)[0].text).toBe('You made 4 wooden axes. Where they are: 2 on your belt and 2 on the ground beside you. On your belt a wooden axe cuts down trees 25% faster than bare hands. It wears with use.');
    const empty = bench({ carrying: wood(2), belt: [tool('wooden hoe', 5), tool('wooden rod', 6)] });
    make(empty, 'wooden axe');
    empty.pass(MINUTE / 1000 + 1);
    expect(empty.p('p:1').carrying).toEqual(tool('wooden axe'));
    expect(ended(empty)[0].text).toBe(`You made 1 wooden axe. It is in your arms. ${toolGot('wooden axe', 'arms')}`);
  });

  test('cut short, the wood that was not used is theirs again', () => {
    const t = bench({ carrying: wood(7) });
    make(t, 'wooden axe', 2);
    t.pass(MINUTE / 1000 + 5);
    t.input('moveTo', { playerId: 'p:1', destination: null });
    expect([t.p('p:1').belt, t.p('p:1').carrying]).toEqual([[tool('wooden axe')], wood(5)]);
    expect(ended(t)[0]).toMatchObject({ count: 1, reason: 'stopped', text: expect.stringMatching(/^You made 1 wooden axe\. It is on your belt\. .* You carry the 2 wood that were not used\.$/) });
  });

  test('more than there is wood for is as many as there is wood for', () => {
    const t = bench({ carrying: wood(5) });
    make(t, 'wooden hoe', 9);
    expect([t.p('p:1').carrying, t.p('p:1').crafting]).toMatchObject([wood(1), { raw: { count: 4 } }]);
  });

  test.each([
    ['too little wood', { carrying: wood(1) }, 'notCarried'],
    ['nothing', { carrying: undefined }, 'notCarried'],
    ['no workbench in reach', { position: { x: lot.x + 3, y: lot.y } }, 'none'],
  ])('none is made with %s', (_, player, reason) => {
    expect(() => make(bench(player), 'wooden axe')).toThrow(`Can't make: ${reason}`);
  });
});
