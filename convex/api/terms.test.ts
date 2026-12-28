// Changing what two have agreed on (town-g8u.24), through the player API and the engine: Bram has hired Rosa, or owes her something.
import { NEWEST, homesTown } from '../aiTown/homesTown.forTests';
import { POSTS_CONTRACT } from '../contract';
import { answerChange, change, hire, job, look, pay, read, trade } from '../town';

async function agreed({ bram = { coins: 20 }, rosa = {}, days = 168 }: { bram?: object; rosa?: object; days?: number } = {}) {
  const t = await homesTown({ bram: { outside: true, ...bram }, rosa: { outside: true, ...rosa }, world: { chapter: { id: 5, firstDay: 1, days } }, things: [{ id: 'board:1', kind: 'board', cells: [[18, 1]] }] });
  for (const name of ['Bram', 'Rosa']) await t.db.patch(t.characters[name], { contract: NEWEST });
  await t.engine(0, (game) => {
    for (const p of game.world.players.values()) Object.assign(p, { knowsDebts: true, knowsTakings: true });
  });
  const does = async (name: string, fn: any, args: object = {}) => {
    const done = await t.as(name, fn, args);
    await t.engine();
    return done;
  };
  const texts = async (name: string) => (await t.heard(name)).filter((e) => ['job', 'debt'].includes(e.kind)).map((e) => e.text);
  const world = () => t.db.get(t.worldId);
  const input = (name: string, args: object = {}) => t.engine(0, (game) => void game.handleInput(0, name as any, args));
  return {
    ...t, does, texts, world, input,
    asks: async (name: string, args: object) => (await does(name, change, { number: 1, ...args })).text as string,
    answers: async (name: string, answer: string, number?: number) => (await does(name, answerChange, { answer, ...(number === undefined ? {} : { number }) })).text as string,
    hired: async (terms: object = WHEAT) => {
      await does('Bram', hire, { name: 'Rosa', ...terms });
      await does('Rosa', job, { what: 'take' });
      await texts('Bram');
      await texts('Rosa');
    },
    owing: async (item: object = { what: 'flour', count: 5, by: 9 }) => {
      await does('Bram', trade, { what: 'offer', name: 'Rosa', give: [item] });
      await does('Rosa', trade, { what: 'accept' });
      await texts('Bram');
      await texts('Rosa');
    },
    theJob: async () => (await world()).jobs[0],
    theDebt: async () => (await world()).debts[0],
    mine: async (name: string) => (await t.as(name, look)).me as any,
    mornings: async (n = 1) => {
      for (let i = 0; i < n; i++) {
        await t.engine(1000);
        await t.engine(0, (game) => void game.handleInput(0, 'startDay' as any, {} as any));
      }
    },
    board: async (kind: string) => {
      await input('writeBoard');
      await t.change('Bram', { position: { x: 17, y: 2 } });
      return (await t.as('Bram', read)).sections.find((s: any) => s.kind === kind)?.lines;
    },
  };
}
const WHEAT = { doing: 'harvest' as const, crop: 'wheat', count: 50, by: 8, now: { what: 'coins', count: 4 }, after: { what: 'coins', count: 6 } };
const FENCE = { words: 'mend the fence', by: 3, after: { what: 'coins', count: 2 } };

test('a job: asked by the worker, seen by both beside what it is, and changed once the hirer agrees', async () => {
  const t = await agreed();
  await t.hired();
  const beside = 'New: harvest 30 wheat by day 12, with 8 coins after. Now: harvest 50 wheat by day 8, with 6 coins after.';
  expect(await t.asks('Rosa', { to: { count: 30, what: 'wheat' }, by: 12, after: { what: 'coins', count: 8 } })).toBe(`You ask Bram to change job 1. ${beside} Nothing changes until they agree. To take it back: town keep 1.`);
  expect(await t.texts('Bram')).toEqual([`Rosa asks to change job 1. ${beside} To agree: town agree 1. To leave it as it is: town keep 1.`]);
  expect(await t.theJob()).toMatchObject({ work: { count: 50 }, by: 8, after: { count: 6 } });
  expect((await t.mine('Bram')).jobs[0]).toMatchObject({ actions: ['accept', 'callOff'], change: { mine: false, by: 12, work: { count: 30 } }, text: expect.stringMatching(/Rosa asks to change it to: harvest 30 wheat by day 12, with 8 coins after\. To agree: town agree 1\. To leave it as it is: town keep 1\.$/) });
  expect((await t.mine('Rosa')).jobs[0].text).toMatch(/You asked to change it to: .*Bram has not agreed yet\. To take that back: town keep 1\.$/);
  // It is between the two: the board has it as it still is.
  expect(await t.board('jobs')).toEqual(['1. Rosa works for Bram: harvest 50 wheat by day 8. 0 of 50 done.']);
  await expect(t.answers('Rosa', 'agree')).rejects.toThrow('Nobody asks you to change anything.');
  expect(await t.refused('Rosa', answerChange, { answer: 'agree', number: 1 })).toBe('You asked for that yourself: Bram has to agree. To take it back: town keep 1.');
  expect(await t.answers('Bram', 'agree')).toBe('You agreed to change job 1. It is now: harvest 30 wheat by day 12, with 8 coins after. 0 of 30 done.');
  expect(await t.texts('Rosa')).toEqual(['Bram agreed to change job 1. It is now: harvest 30 wheat by day 12, with 8 coins after. 0 of 30 done.']);
  const now = await t.theJob();
  // What was paid as it was taken stays as it was, and so does what nobody asked to change.
  expect(now).toMatchObject({ number: 1, work: { doing: 'harvesting', crop: 'wheat', count: 30 }, by: 12, access: true, now: { count: 4 }, after: { count: 8 }, state: 'taken' });
  expect(now.change).toBeUndefined();
  expect(await t.board('jobs')).toEqual(['1. Rosa works for Bram: harvest 30 wheat by day 12. 0 of 30 done.']);
});

test('one thing is asked at a time: an answer with another, or asking to call it off, takes the place of what was asked', async () => {
  const t = await agreed();
  await t.hired(FENCE);
  await t.does('Rosa', job, { what: 'started' });
  await t.asks('Rosa', { by: 5 });
  await t.texts('Bram');
  expect(await t.refused('Bram', change, { number: 1, by: 5 })).toBe('That is what Rosa asks for already. To agree: town agree 1.');
  expect(await t.refused('Rosa', change, { number: 1, by: 5 })).toBe('You have asked for that already. To take it back: town keep 1.');
  await t.texts('Rosa');
  await t.asks('Bram', { by: 4, access: true });
  expect(await t.texts('Rosa')).toEqual(['Bram asks to change job 1. New: "mend the fence" by day 4, with 2 coins after, with leave to work the fields. Now: "mend the fence" by day 3, with 2 coins after, without leave to work the fields. That is in place of what you asked for. To agree: town agree 1. To leave it as it is: town keep 1.']);
  // Called off instead, which is answered in the same way.
  await t.does('Rosa', job, { what: 'callOff' });
  expect([(await t.theJob()).askedOff, (await t.theJob()).change]).toEqual(['worker', undefined]);
  await t.asks('Bram', { words: 'mend the gate' });
  expect((await t.theJob()).askedOff).toBeUndefined();
  expect(await t.answers('Rosa', 'keep')).toBe('You do not agree to change job 1 ("mend the fence"). It stays as it is.');
  expect((await t.texts('Bram')).pop()).toBe('Rosa does not agree to change job 1 ("mend the fence"). It stays as it is.');
  await t.does('Rosa', job, { what: 'callOff' });
  expect(await t.answers('Bram', 'agree')).toMatch(/^You agreed to call off job 1/);
  expect(await t.refused('Bram', change, { number: 1, by: 5 })).toBe('Nothing is left to change on 1: it is over.');
});

test('what is done counts for the new amount: ready to accept once that is reached, and not when it no longer is', async () => {
  const t = await agreed();
  await t.hired();
  const done = (n: number) => t.engine(0, (game) => { game.world.jobs = game.world.jobs.map((j) => ({ ...j, done: n, started: true })); });
  await done(20);
  await t.asks('Bram', { to: { count: 20 } });
  await t.answers('Rosa', 'agree');
  expect((await t.texts('Bram')).pop()).toBe('Rosa agreed to change job 1. It is now: harvest 20 wheat by day 8, with 6 coins after. 20 of 20 done. You can accept it: town job accept 1.');
  expect(await t.theJob()).toMatchObject({ done: 20, ready: true });
  await t.asks('Bram', { to: { count: 40 } });
  await t.answers('Rosa', 'agree');
  expect((await t.theJob()).ready).toBeUndefined();
  // Accepted, what was asked is over with it.
  await t.asks('Rosa', { by: 20 });
  await t.does('Bram', job, { what: 'accept' });
  expect((await t.theJob()).change).toBeUndefined();
});

test('a debt: a later day once the other agrees, so that it is overdue no more, and less of it', async () => {
  const t = await agreed();
  await t.owing({ what: 'flour', count: 5, by: 1 });
  await t.mornings();
  expect(await t.theDebt()).toMatchObject({ state: 'overdue' });
  await t.texts('Rosa');
  await t.texts('Bram');
  expect(await t.asks('Bram', { in: 5 })).toBe('You ask Rosa to change debt 1. New: 5 flour by day 7. Now: 5 flour by day 1. Nothing changes until they agree. To take it back: town keep 1.');
  expect(await t.texts('Rosa')).toEqual(['Bram asks to change debt 1. New: 5 flour by day 7. Now: 5 flour by day 1. To agree: town agree 1. To leave it as it is: town keep 1.']);
  expect((await t.mine('Rosa')).debts[0].text).toBe('Bram owes you 5 flour, due day 1, 1 day overdue. Bram asks to change it to 5 flour by day 7. To agree: town agree 1. To leave it as it is: town keep 1.');
  await t.answers('Rosa', 'agree');
  expect(await t.texts('Bram')).toEqual(['Rosa agreed to change debt 1. You now owe Rosa 5 flour by day 7.']);
  expect(await t.theDebt()).toMatchObject({ state: 'outstanding', by: 7, left: 5 });
  await t.asks('Bram', { to: { count: 3, what: 'flour' } });
  await t.answers('Rosa', 'agree');
  expect(await t.theDebt()).toMatchObject({ count: 3, left: 3, by: 7 });
  expect(await t.board('debts')).toEqual(['1. Bram owes Rosa 3 flour by day 7.']);
  // Paid on, what was asked falls away.
  await t.asks('Bram', { by: 9 });
  await t.change('Bram', { carrying: { kind: 'flour', count: 3 }, position: { x: 17, y: 2 } });
  await t.does('Bram', pay, { debt: 1, count: 1 });
  expect(await t.theDebt()).toMatchObject({ left: 2 });
  expect((await t.theDebt()).change).toBeUndefined();
});

test('who is owed something lets it go alone; who owes it can only ask', async () => {
  const t = await agreed();
  await t.owing();
  expect(await t.asks('Bram', { to: { count: 0 } })).toMatch(/^You ask Rosa to change debt 1\. New: nothing\. Now: 5 flour by day 9\./);
  expect(await t.answers('Rosa', 'keep')).toBe('You do not agree to change debt 1. It stays as it is: 5 flour by day 9.');
  await t.texts('Bram');
  expect(await t.asks('Rosa', { to: { count: 0 } })).toBe('You let go of debt 1: Bram no longer owes you the 5 flour.');
  expect(await t.texts('Bram')).toEqual(['Rosa let go of debt 1: you no longer owe them the 5 flour.']);
  expect([(await t.mine('Bram')).debts, (await t.mine('Rosa')).debts]).toEqual([undefined, undefined]);
  expect(await t.refused('Bram', pay, { debt: 1 })).toBe('Nothing more is owed on debt 1.');
  expect(await t.board('debts')).toEqual(['1. Bram owed Rosa 5 flour, due day 9, and Rosa let it go.']);
});

test('what is owed for a job has no day, until the two agree on one; then it can be overdue, and it is told with its job', async () => {
  const t = await agreed();
  await t.hired(FENCE);
  await t.does('Bram', job, { what: 'accept' });
  await t.texts('Rosa');
  expect(await t.asks('Rosa', { by: 2 })).toMatch(/^You ask Bram to change what is owed for job 1\. New: 2 coins by day 2\. Now: 2 coins, by no day\./);
  await t.answers('Bram', 'agree');
  expect((await t.mine('Bram')).debts[0].text).toBe('You owe Rosa 2 coins for job 1 by day 2, in 1 day.');
  expect(await t.board('jobs')).toEqual(['1. Rosa worked for Bram: "mend the fence" by day 3. Accepted. Bram still owes Rosa 2 coins by day 2.']);
  expect(await t.board('debts')).toEqual(['No debts but those for jobs.']);
  await t.mornings(2);
  expect((await t.theDebt()).state).toBe('overdue');
  expect(await t.board('jobs')).toEqual([expect.stringMatching(/Bram still owes Rosa 2 coins, due day 2, overdue\.$/)]);
  await t.asks('Rosa', { to: { count: 0 } });
  expect(await t.board('jobs')).toEqual([expect.stringMatching(/Accepted\. Nothing more is owed\.$/)]);
});

test('someone away is told as they come back, and not of what was taken back by then', async () => {
  const t = await agreed();
  await t.hired(FENCE);
  await t.engine(0, (game) => game.world.players.get('p:1' as any)!.leave(game, 0));
  const waits = async () => ((await t.world()).kept?.[0]?.news ?? []).map((n: any) => [n.how, n.terms?.by]);
  await t.asks('Rosa', { by: 5 });
  await t.asks('Rosa', { by: 6 });
  expect(await waits()).toEqual([['changeAsked', 6]]);
  expect(await t.answers('Rosa', 'keep')).toBe('You no longer ask to change job 1 ("mend the fence"). It stays as it is.');
  expect(await waits()).toEqual([]);
});

test('a day that has passed since can no longer be agreed to; and at the chapter\'s end nothing is asked any more', async () => {
  const t = await agreed();
  await t.hired({ ...FENCE, by: 1 });
  await t.asks('Rosa', { by: 2 });
  await t.mornings(2);
  expect(await t.refused('Bram', answerChange, { answer: 'agree' })).toBe("Day 2 has passed, so it can't be by then. Ask for another day: town change 1 by day <day>.");
  await t.input('endChapter');
  expect(await t.theJob()).toMatchObject({ state: 'unfinished' });
  expect((await t.theJob()).change).toBeUndefined();
  expect(await t.refused('Bram', answerChange, { answer: 'agree', number: 1 })).toBe('Nothing is left to change on 1: it is over.');
});

test('what can\'t be changed is refused, with why', async () => {
  const t = await agreed();
  await t.hired();
  await t.owing();
  await t.hired(FENCE);
  const no = (args: object, name = 'Bram') => t.refused(name, change, { number: 1, ...args });
  expect(await no({})).toBe('Say what is to change.');
  expect(await no({ by: 8 })).toBe('That is how 1 is already.');
  expect(await no({ to: { count: 30, what: 'potato' } })).toBe('Job 1 is to harvest 50 wheat. How much can change, but not what the work is.');
  expect(await no({ words: 'sweep' })).toMatch(/not what the work is/);
  expect(await no({ to: { count: 0 } })).toBe("A job can't be changed to nothing. To call it off: town job call off 1.");
  expect(await no({ by: 500 })).toMatch(/^Day 500 can't be named/);
  expect(await no({ number: 2, to: { count: 9, what: 'flour' } })).toBe('What is still owed on 2 is 5 flour. It can be made less, but not more.');
  expect(await no({ number: 2, to: { count: 2, what: 'coins' } })).toMatch(/not what it is paid in\.$/);
  expect(await no({ number: 2, access: true })).toBe('Of what is owed on 2, only how much and by which day can change.');
  expect(await no({ number: 3, to: { count: 9 } })).toMatch(/say the new words in quotes\.$/);
  expect(await no({ number: 9, by: 3 })).toBe('You have no job or debt 9.');
  await t.change('Bram', { position: { x: 17, y: 2 } });
  await t.does('Bram', hire, { name: 'anyone', ...FENCE });
  expect(await no({ number: 4, by: 5 })).toBe('Job 4 is on the board, and nobody has taken it. Take it down and put up another: town hire cancel 4.');
  expect(await t.refused('Bram', change, { number: 1, by: 9, contract: POSTS_CONTRACT })).toBe('Changing what was agreed needs a newer town CLI. Update the town CLI.');
});
