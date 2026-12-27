// Tools as data (town-p59): the table, and the goods each of them is. What the belt does with them is in belt.test.ts.
import { knows } from '../contract';
import { RELEASED_CONTRACT } from './busySpot.forTests';
import { STACK_KINDS, stackLimit } from './stacks';
import { Job, TIERS, TOOLS } from './tools';

const HUNDRED = 100;
const kindsFor = (job: Job) => Object.keys(TOOLS).filter((kind) => TOOLS[kind].job === job);

test('there is a tool of each tier for each job, but no can and no knife of wood; a faster one never comes earlier', () => {
  const jobs: Job[] = ['felling', 'tilling', 'fishing', 'mining', 'hammering', 'watering', 'gutting'];
  expect(jobs.map(kindsFor)).toEqual([
    ['wooden axe', 'copper axe', 'iron axe'],
    ['wooden hoe', 'copper hoe', 'iron hoe'],
    ['wooden rod', 'copper rod', 'iron rod'],
    ['wooden pickaxe', 'copper pickaxe', 'iron pickaxe'],
    ['mallet', 'copper hammer', 'iron hammer'],
    ['copper watering can', 'iron watering can'],
    ['copper knife', 'iron knife'],
  ]);
  expect(Object.values(TIERS).map(({ speed }) => speed)).toEqual([1.25, 1.5, 2]);
  for (const job of jobs) expect(kindsFor(job).map((kind) => TOOLS[kind].tier)).toEqual(['wooden', 'copper', 'iron'].slice(-kindsFor(job).length));
});

test('an axe or a pickaxe lasts 50 uses, a hammer 200, and any other 100; one of metal leaves scrap, and a can waters more', () => {
  const uses = Object.fromEntries(Object.entries(TOOLS).map(([kind, { wears }]) => [kind, HUNDRED / wears]));
  expect(uses).toMatchObject({ 'wooden axe': 50, 'iron pickaxe': 50, 'wooden hoe': 100, 'copper rod': 100, 'iron watering can': 100, 'copper knife': 100, mallet: 200, 'iron hammer': 200 });
  expect([TOOLS['wooden axe'], TOOLS.mallet, TOOLS['copper axe'], TOOLS['iron knife']].map((t) => t.scrap)).toEqual([undefined, undefined, { kind: 'copper scrap', count: 1 }, { kind: 'iron scrap', count: 1 }]);
  expect(Object.entries(TOOLS).flatMap(([kind, { holds }]) => (holds ? [[kind, holds]] : []))).toEqual([['copper watering can', 10], ['iron watering can', 15]]);
});

test('each is goods, one to the arms, that a released CLI is not told of; and so is what it leaves', () => {
  for (const [kind, { since, scrap }] of Object.entries(TOOLS)) {
    expect([stackLimit(kind), STACK_KINDS[kind].tradeable, STACK_KINDS[kind].contract]).toEqual([1, true, since]);
    expect(knows(RELEASED_CONTRACT, since)).toBe(false);
    if (scrap) expect(stackLimit(scrap.kind)).toBeGreaterThan(0);
  }
});
