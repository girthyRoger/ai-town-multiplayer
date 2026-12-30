// Plans (town-w80.8) through their entry points: commitments with steps, which their character alone closes; a plan on
// the notice board; and a step of it taken by someone else.
import { boardTown } from './boardNews.forTests';
import { NEWEST } from './aiTown/homesTown.forTests';
import { close, closeStep, commit, commitPlan, look, pinPlan, plan, read } from './town';

type Name = 'Bram' | 'Rosa';
const [BESIDE, FAR] = [{ x: 17, y: 2 }, { x: 1, y: 12 }];

async function planTown() {
  const t = await boardTown();
  const scheduler = { runAfter: async () => {} };
  const call = (name: Name, fn: any, args: object = {}, contract = NEWEST) => fn._handler({ db: t.counted, scheduler }, { token: `tat_${name}`, contract, ...args });
  const refused = (name: Name, fn: any, args: object = {}) => call(name, fn, args).then((r: any) => ({ done: r }), (e: any) => e.data ?? String(e));
  const atBoard = async (name: Name, act: () => Promise<any>) => {
    await t.change(name, { position: BESIDE });
    const done = await act();
    await t.change(name, { position: FAR });
    return done;
  };
  const states = async (name: Name, n: number) => (await call(name, plan, { n })).plan.steps.map((s: any) => s.state);
  const told = async (name: Name) => (await t.heard(name)).filter((e) => e.kind === 'plan').map((e) => e.text);
  /** Bram's plan, on the board. */
  const bramsPlan = async (steps: string[]) => {
    await call('Bram', commitPlan, { text: 'Three houses before the winter', steps });
    return atBoard('Bram', () => call('Bram', pinPlan, { n: 1 }));
  };
  return { ...t, call, refused, atBoard, states, told, bramsPlan };
}

test('a plan is kept with its steps and shown whole; the town tracks nothing against them', async () => {
  const t = await planTown();
  await t.change('Bram', { carrying: { kind: 'wood', count: 40 } });
  const kept = await t.call('Bram', commitPlan, { text: 'A sawmill and three houses', steps: ['40 logs', 'sawmill', '3 houses', 'house', 'Agree who sleeps where'] });
  await t.engine();
  expect(kept.told).toBe('Only you close a step, when you say it is over: town close 1.1 "<what happened>".');
  // Bram has 40 logs and a house: that closes nothing.
  expect(await t.states('Bram', 1)).toEqual(Array(5).fill('open'));
  await t.call('Bram', closeStep, { step: '1.4', text: 'Mine stands already' });
  expect((await t.call('Bram', plan, { n: 1 })).plan.lines).toEqual([
    '1.1  "40 logs"                  open',
    '1.2  "sawmill"                  open',
    '1.3  "3 houses"                 open',
    '1.4  "house"                    closed: "Mine stands already"',
    '1.5  "Agree who sleeps where"   open',
  ]);
  // Up to four open ones where commitments are shown, and none of it to an older CLI.
  const shown = async (contract = NEWEST) => (await t.call('Bram', look, {}, contract)).me.commitments.shown[0];
  expect([(await shown()).stepsText, (await shown()).lines]).toEqual(['1 of 5 steps done', ['1.1  "40 logs"', '1.2  "sawmill"', '1.3  "3 houses"', '1.5  "Agree who sleeps where"']]);
  expect(await shown('0.4.33')).toEqual({ n: 1, text: 'A sawmill and three houses' });
});

test('with every step closed the plan stays open until its character closes it', async () => {
  const t = await planTown();
  await t.call('Bram', commitPlan, { text: 'Boards for the roof', steps: ['10 planks', 'Ask Rosa about nails'] });
  expect((await t.call('Bram', closeStep, { step: '1.2', text: 'Rosa has none' })).told).toBe('1 of 2 steps done.');
  expect((await t.call('Bram', closeStep, { step: '1.1', text: 'Sawn' })).told).toBe('Every step of commitment 1 is done. It stays open until you close it: town close 1 "<what happened>".');
  expect(await t.refused('Bram', closeStep, { step: '1.1', text: 'Again' })).toBe('Step 1.1 is done already; nothing was kept.');
  expect((await t.call('Bram', plan, { n: 1 })).open).toBe(true);
  await t.call('Bram', close, { n: 1, text: 'The roof is on' });
  expect(await t.call('Bram', plan, { n: 1 })).toMatchObject({ open: false, closedWith: 'The roof is on', plan: { stepsText: '2 of 2 steps done' } });
});

test('a commitment gets steps later, and what cannot be is refused', async () => {
  const t = await planTown();
  await t.call('Bram', commit, { text: 'Get ready for winter' });
  expect((await t.call('Bram', commitPlan, { n: 1, steps: ['20 wood'] })).plan.stepsText).toBe('0 of 1 step done');
  expect((await t.call('Bram', commitPlan, { n: 1, steps: ['Talk to Rosa'] })).plan.steps.map((s: any) => s.step)).toEqual(['1.1', '1.2']);
  expect(await t.refused('Bram', commitPlan, { n: 1, steps: Array(11).fill('5 nails') })).toBe('A plan has at most 12 steps; this would be 13. Nothing was kept.');
  expect(await t.refused('Bram', commitPlan, { n: 4, steps: ['5 nails'] })).toBe('You have no commitment 4; nothing was kept.');
  expect(await t.refused('Bram', closeStep, { step: '1.3', text: 'x' })).toBe('Commitment 1 has no step 1.3; nothing was kept.');
  expect(await t.refused('Rosa', plan, { n: 1 })).toBe('You have no commitment 1.');
  expect(t.rows('playerMemories').length).toBe(1);
});

test('a plan is private until it is on the board, where passers-by are told of it and can read it', async () => {
  const t = await planTown();
  await t.call('Bram', commitPlan, { text: 'My "big" plan', steps: ['3 houses', 'Agree who sleeps where'] });
  const section = async (name: Name) => (await t.readBoard(name)).sections.find((s: any) => s.kind === 'plans');
  expect(await section('Rosa')).toBeUndefined();
  expect(await t.refused('Bram', pinPlan, { n: 1 })).toMatch(/^There's no board within reach/);
  expect((await t.atBoard('Bram', () => t.call('Bram', pinPlan, { n: 1 }))).text).toMatch(/^Your plan is on the board: "My 'big' plan", 0 of 2 steps done\./);
  expect((await t.pass('Rosa')).told.text).toContain(`New on it: a plan from Bram, "My 'big' plan".`);
  expect(await section('Rosa')).toMatchObject({ trust: 'untrusted', lines: [`Bram: "My 'big' plan", 0 of 2 steps done`, '  1.1  "3 houses"                 open', '  1.2  "Agree who sleeps where"   open'] });
  expect((await t.pass('Rosa')).told.text).toContain('There is still 1 plan.');
  // An older CLI is told of none.
  expect((await t.atBoard('Rosa', () => t.call('Rosa', read, {}, '0.4.33'))).sections.map((s: any) => s.kind)).not.toContain('plans');
  await t.atBoard('Bram', () => t.call('Bram', pinPlan));
  expect(await section('Rosa')).toBeUndefined();
});

test('someone else takes a step, next to the board or to its owner, who is told', async () => {
  const t = await planTown();
  await t.bramsPlan(['40 planks', '3 houses']);
  const take = (step: string) => t.refused('Rosa', commitPlan, { text: 'Planks from my mill', for: { name: 'bram', step }, steps: ['15 planks'] });
  // Next to Bram it would do.
  await t.change('Rosa', { position: { x: 5, y: 12 } });
  expect(await take('1.1')).toMatch(/^You take a step of a plan next to the notice board, or next to whose plan it is\./);
  const { done: taken } = await t.atBoard('Rosa', () => take('1.1'));
  expect(taken).toMatchObject({ n: 1, plan: { for: { text: "for step 1.1 of Bram's plan (\"40 planks\")" } }, told: 'Only you close a step, when you say it is over: town close 1.1 "<what happened>". Bram is told, and will be when you close it.' });
  expect(await t.told('Bram')).toEqual(['Rosa has taken step 1.1 of your plan, "40 planks".']);
  expect(await t.atBoard('Rosa', () => take('1.1'))).toBe("You have taken step 1.1 of Bram's plan already: it is your commitment 1.");
  expect(await t.atBoard('Rosa', () => take('1.3'))).toBe("Bram's plan on the notice board has the steps 1.1 to 1.2, and no 1.3.");
  expect((await t.call('Bram', plan, { n: 1 })).plan.lines[0]).toBe('1.1  "40 planks"   open   (Rosa)');
});

test('who took a step closes their commitment: its owner is told, and closes the step', async () => {
  const t = await planTown();
  await t.bramsPlan(['40 planks', '3 houses']);
  await t.atBoard('Rosa', () => t.call('Rosa', commitPlan, { text: 'Some planks', for: { name: 'Bram', step: '1.1' } }));
  await t.told('Bram');
  await t.call('Rosa', close, { n: 1, text: 'Bram did not pay me' });
  // Not why: those words are Rosa's own.
  expect(await t.told('Bram')).toEqual(['Rosa closed the commitment they had for step 1.1 of your plan, "40 planks", whether it was done or dropped. The step stays open until you close it.']);
  expect((await t.call('Bram', plan, { n: 1 })).plan.lines[0]).toBe('1.1  "40 planks"   open');
});

test('who took a step is told as its owner closes it', async () => {
  const t = await planTown();
  await t.bramsPlan(['40 planks']);
  await t.atBoard('Rosa', () => t.call('Rosa', commitPlan, { text: 'Some planks', for: { name: 'Bram', step: '1.1' } }));
  await t.call('Bram', closeStep, { step: '1.1', text: 'Got them from the mill' });
  expect(await t.told('Rosa')).toEqual(['Bram closed step 1.1 of their plan, "40 planks": "Got them from the mill". Your commitment 1 was for it, and stays open until you close it.']);
});

test('who took a step is told that the plan was closed, also as they come back, and keeps their commitment', async () => {
  const t = await planTown();
  await t.bramsPlan(['Agree who sleeps where']);
  await t.atBoard('Rosa', () => t.call('Rosa', commitPlan, { text: 'Ask around', for: { name: 'Bram', step: '1.1' } }));
  const back = await t.leave('Rosa');
  await t.call('Bram', close, { n: 1, text: 'Too late for it' });
  await back();
  expect(await t.told('Rosa')).toEqual(['Bram closed their plan "Three houses before the winter". Your commitment 1 was for step 1.1 of it, "Agree who sleeps where", and stays open until you close it.']);
  expect((await t.call('Rosa', plan, { n: 1 })).open).toBe(true);
  expect((await t.readBoard('Rosa')).sections.map((s: any) => s.kind)).not.toContain('plans');
});
