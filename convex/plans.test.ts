// Plans (town-w80.8) through their entry points: commitments with steps, what the town counts of them as a step is saved, a plan
// on the notice board, and a step of it taken by someone else.
import { boardTown } from './boardNews.forTests';
import { CHESTS, HOUSE, NEWEST, inRoom } from './aiTown/homesTown.forTests';
import { countsIn } from './aiTown/planCounts';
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
  /** What they carry from the next step on, as a step is saved. */
  const carries = async (name: Name, kind: string, count: number) => {
    await t.change(name, { carrying: { kind, count } });
    await t.engine();
  };
  const stands = async (name: Name, kind: string, x: number) => {
    await t.db.insert('placed', { worldId: t.worldId, id: `${kind}:${x},14`, kind, x, y: 14, owner: { character: t.characters[name], name }, idleFor: 0, asOf: 0 });
    await t.engine();
  };
  const states = async (name: Name, n: number) => (await call(name, plan, { n })).plan.steps.map((s: any) => s.state);
  const told = async (name: Name) => (await t.heard(name)).filter((e) => e.kind === 'plan').map((e) => e.text);
  /** Bram's plan, on the board. */
  const bramsPlan = async (steps: string[]) => {
    await call('Bram', commitPlan, { text: 'Three houses before the winter', steps });
    return atBoard('Bram', () => call('Bram', pinPlan, { n: 1 }));
  };
  return { ...t, call, refused, atBoard, carries, stands, states, told, bramsPlan };
}

test('a number and goods, or a building, is counted; other words are not', () => {
  const as = (words: string[]) => words.map((w) => { const c = countsIn(w); return c && `${c.number} ${c.of} ${c.what}`; });
  expect(as(['30 planks', '40 logs', '1 copper blade', 'sawmill', 'a house', '3 houses', '2 bakeries', '2 beds'])).toEqual([
    '30 goods plank', '40 goods wood', '1 goods copper blade', '1 building sawmill', '1 building house', '3 building house', '2 building bakery', '2 goods bed',
  ]);
  expect(as(['planks', '0 planks', '2 campfires', 'build a house', '30 planks and nails', 'Agree who sleeps where', ''])).toEqual(Array(7).fill(undefined));
});

test('a plan is kept with its steps, counted from what one has, and shown whole', async () => {
  const t = await planTown();
  await t.carries('Bram', 'wood', 12);
  const kept = await t.call('Bram', commitPlan, { text: 'A sawmill and three houses', steps: ['40 logs', 'sawmill', '3 houses', 'house', 'Agree who sleeps where'] });
  // The house that Bram has already counts; the town says which steps it counts.
  expect(kept.plan.lines).toEqual([
    '1.1  40 logs                    12 of 40',
    '1.2  sawmill                    not standing yet',
    '1.3  3 houses                   1 of 3',
    '1.4  house                      done',
    '1.5  "Agree who sleeps where"   yours to close',
  ]);
  expect(kept.told).toBe('The town counts 1.1 to 1.4. To close a step yourself: town close 1.5 "<what happened>".');
  // Up to four open ones where commitments are shown, and none of it to an older CLI.
  const shown = async (contract = NEWEST) => (await t.call('Bram', look, {}, contract)).me.commitments.shown[0];
  expect([(await shown()).stepsText, (await shown()).steps.map((s: any) => s.step)]).toEqual(['1 of 5 steps done', ['1.1', '1.2', '1.3', '1.5']]);
  expect(await shown('0.4.33')).toEqual({ n: 1, text: 'A sawmill and three houses' });
  // Looking around counts nothing: it reads what was saved.
  expect(t.rows('plans')[0].steps[0].have).toBe(12);
});

test('a step that reached its number stays done, and only its character closes the plan', async () => {
  const t = await planTown();
  await t.call('Bram', commitPlan, { text: 'Boards for the roof', steps: ['10 planks', 'Ask Rosa about nails'] });
  await t.carries('Bram', 'plank', 10);
  expect(await t.told('Bram')).toEqual(['Step 1.1, 10 planks, has reached its full count.']);
  await t.carries('Bram', 'plank', 1);
  expect(await t.states('Bram', 1)).toEqual(['done', 'yours to close']);
  const closed = await t.call('Bram', closeStep, { step: '1.2', text: 'Rosa has none' });
  expect(closed.told).toBe('Every step of commitment 1 is done. It stays open until you close it: town close 1 "<what happened>".');
  expect(await t.states('Bram', 1)).toEqual(['done', 'closed: "Rosa has none"']);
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
  expect(await section('Rosa')).toMatchObject({ trust: 'untrusted', lines: [`Bram: "My 'big' plan", 0 of 2 steps done`, '  1.1  3 houses                   1 of 3', '  1.2  "Agree who sleeps where"   open'] });
  expect((await t.pass('Rosa')).told.text).toContain('There is still 1 plan.');
  // An older CLI is told of none.
  expect((await t.atBoard('Rosa', () => t.call('Rosa', read, {}, '0.4.33'))).sections.map((s: any) => s.kind)).not.toContain('plans');
  await t.atBoard('Bram', () => t.call('Bram', pinPlan));
  expect(await section('Rosa')).toBeUndefined();
});

test('someone else takes a step, and what they have counts towards it with what its owner has', async () => {
  const t = await planTown();
  await t.bramsPlan(['40 planks', '3 houses']);
  const take = (step: string) => t.refused('Rosa', commitPlan, { text: 'Planks from my mill', for: { name: 'bram', step }, steps: ['15 planks'] });
  // Next to Bram it would do.
  await t.change('Rosa', { position: { x: 5, y: 12 } });
  expect(await take('1.1')).toMatch(/^You take a step of a plan next to the notice board, or next to whose plan it is\./);
  const { done: taken } = await t.atBoard('Rosa', () => take('1.1'));
  expect(taken).toMatchObject({ n: 1, plan: { for: { text: "for step 1.1 of Bram's plan (40 planks)" } }, told: 'The town counts 1.1. Bram is told.' });
  expect(await t.told('Bram')).toEqual(['Rosa has taken step 1.1 of your plan, 40 planks.']);
  expect(await t.atBoard('Rosa', () => take('1.1'))).toBe("You have taken step 1.1 of Bram's plan already: it is your commitment 1.");
  expect(await t.atBoard('Rosa', () => take('1.3'))).toBe("Bram's plan on the notice board has the steps 1.1 and 1.2, and no 1.3.");

  await t.carries('Bram', 'plank', 25);
  await t.carries('Rosa', 'plank', 10);
  expect(await t.states('Bram', 1)).toEqual(['35 of 40', '1 of 3']);
  await t.carries('Rosa', 'plank', 15);
  expect(await t.told('Bram')).toEqual(['Rosa brought step 1.1, 40 planks, to its full count.']);
  expect(await t.told('Rosa')).toEqual([
    'Step 1.1, 15 planks, has reached its full count.', expect.stringMatching(/^Every step of commitment 1 is done/),
    "Step 1.1 of Bram's plan, 40 planks, has reached its full count. Your commitment 1 was for it, and stays open until you close it.",
  ]);
});

test('who gives a step up takes their goods with them, not the buildings that stand; its owner is told', async () => {
  const t = await planTown();
  await t.bramsPlan(['40 planks', '3 houses']);
  const take = (text: string, step: string) => t.atBoard('Rosa', () => t.call('Rosa', commitPlan, { text, for: { name: 'Bram', step } }));
  await take('Some planks', '1.1');
  await take('My own house', '1.2');
  await t.carries('Rosa', 'plank', 10);
  await t.stands('Rosa', 'house', 10);
  expect(await t.states('Bram', 1)).toEqual(['10 of 40', '2 of 3']);
  await t.told('Bram');
  await t.call('Rosa', close, { n: 1, text: 'Bram did not pay me' });
  await t.call('Rosa', close, { n: 2, text: 'I live in it now' });
  expect(await t.states('Bram', 1)).toEqual(['0 of 40', '2 of 3']);
  // Not why: those words are Rosa's own.
  expect(await t.told('Bram')).toEqual(['Rosa closed the commitment they had for step 1.1 of your plan, 40 planks, and no longer has it.', 'Rosa closed the commitment they had for step 1.2 of your plan, 3 houses, and no longer has it.']);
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

test('what is in chests and at building sites counts, and a step writes nothing while nothing changed', async () => {
  const t = await planTown();
  await t.call('Bram', commitPlan, { text: 'A bakery', steps: ['90 planks'] });
  await t.db.insert('placed', { worldId: t.worldId, id: CHESTS[0], kind: 'chest', ...inRoom(4, 4), area: HOUSE, idleFor: 0, asOf: 0 });
  await t.db.insert('stored', { worldId: t.worldId, id: `${CHESTS[0]}|${t.characters.Bram}`, store: CHESTS[0], character: t.characters.Bram, items: [{ kind: 'plank', count: 30 }], part: 0, asOf: 0 });
  await t.db.insert('placed', { worldId: t.worldId, id: 'bakery:10,14', kind: 'bakery', x: 10, y: 14, owner: { character: t.characters.Bram, name: 'Bram' }, site: { brought: [{ kind: 'plank', count: 12 }], done: 0 }, idleFor: 0, asOf: 0 });
  const { game } = await t.engine();
  expect(await t.states('Bram', 1)).toEqual(['42 of 90']);
  expect(game.takeDiff().holdings).toBeUndefined();
});
