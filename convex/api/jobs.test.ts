// Jobs (town-g8u.22), through the player API and the engine: Bram hires Rosa, on his own field and for other things.
import { COINS } from '../aiTown/trades';
import { NEWEST, homesTown } from '../aiTown/homesTown.forTests';
import { plotIn } from '../aiTown/soil.forTests';
import { disallow, harvest, hire, job, look, pay, plant, read, trade } from '../town';

async function hiring({ ripe = 3, bram = { coins: 10 }, rosa = {} }: { ripe?: number; bram?: object; rosa?: object } = {}) {
  const t = await homesTown({ bram: { outside: true, ...bram }, rosa: { outside: true, ...rosa }, world: { chapter: { id: 5, firstDay: 1, days: 168 } }, things: [{ id: 'board:1', kind: 'board', cells: [[18, 1]] }] });
  for (const name of ['Bram', 'Rosa']) await t.db.patch(t.characters[name], { contract: NEWEST });
  await t.engine(0, (game) => {
    for (const p of game.world.players.values()) Object.assign(p, { knowsDebts: true, knowsTakings: true });
    for (let i = 0; i < ripe; i++) game.world.soil.set(`soil:${7 + i},13`, plotIn(7 + i, 13, 'ripe', 'wheat', t.characters.Bram, 'Bram'));
  });
  const texts = async (name: string) => (await t.heard(name)).filter((e) => ['job', 'tradeOffer', 'tradeOver', 'debt'].includes(e.kind)).map((e) => e.text);
  const mine = async (name: string) => ((await t.as(name, look)).me.jobs ?? []) as any[];
  const doing = async (name: string, what: string, more: object = {}) => {
    const { text } = await t.as(name, job, { what, ...more });
    await t.engine();
    return text;
  };
  const world = () => t.db.get(t.worldId);
  const taken = async (terms: object) => {
    await t.as('Bram', hire, { name: 'Rosa', ...terms });
    await t.engine();
    await t.as('Rosa', job, { what: 'take' });
    await t.engine();
  };
  const input = (name: string, args: object = {}) => t.engine(0, (game) => void game.handleInput(0, name as any, args));
  return { ...t, texts, mine, doing, world, taken, input };
}
const HARVEST = { doing: 'harvest' as const, crop: 'wheat', count: 3, in: 7, now: { what: 'coins', count: 4 }, after: { what: 'coins', count: 6 } };
const FENCE = { words: 'mend the "old" fence', by: 3, after: { what: 'bread', count: 2 } };

test('a job on the field, from the offer to the last of the pay', async () => {
  const t = await hiring();
  expect((await t.as('Bram', hire, { name: 'Rosa', ...HARVEST })).text).toBe('You offer Rosa a job (harvest 3 wheat by day 8, 7 days from now, for 4 coins now and 6 coins after). With it they may work your fields until it is over.');
  await t.engine();
  const terms = 'a job (harvest 3 wheat by day 8, 7 days from now, for 4 coins now and 6 coins after)';
  expect(await t.texts('Rosa')).toEqual([`Bram offers you ${terms}. With it you may work Bram's fields until it is over.`]);
  expect((await t.as('Rosa', look)).me.offers[0].actions).toEqual(['job take', 'job decline']);
  expect(await t.refused('Rosa', trade, { what: 'accept' })).toBe('No offer waits for your answer.');

  // Taken, the upfront pay moves and the permission starts at once.
  expect(await t.as('Rosa', job, { what: 'take' })).toMatchObject({ did: 'took', job: 1, coins: 4, text: "You took Bram's job: harvest 3 wheat by day 8. It is job 1. You got 4 coins. You may work Bram's fields until it is over." });
  expect(await t.as('Rosa', harvest)).toMatchObject({ tiles: 3, field: "Bram's field" });
  expect(await t.refused('Bram', pay, { debt: 1 })).toBe('Nothing is owed on job 1 until you accept the work.');
  expect((await t.as('Bram', look)).me.allowed.map((a: any) => a.text)).toEqual(['Rosa may work your fields while job 1 is open.']);
  expect(await t.refused('Bram', disallow, { name: 'Rosa', what: 'fields' })).toMatch(/^Rosa may work your fields for job 1/);
  await t.engine(20_000);
  const [{ done, text }] = await t.mine('Rosa');
  expect(done).toBeGreaterThanOrEqual(3);
  expect(text).toBe(`You work for Bram: harvest 3 wheat by day 8, in 7 days. ${done} of 3 done. It waits for Bram to accept it. You were paid 4 coins when it was taken; 6 coins are owed once Bram accepts it.`);
  expect(await t.texts('Bram')).toEqual([
    'Rosa took your job: harvest 3 wheat by day 8. It is job 1. You gave Rosa 4 coins. Rosa may work your fields until it is over.',
    'Rosa has started on job 1 (harvest 3 wheat).',
    expect.stringMatching(/^Rosa has harvested \d+ of 3 on job 1 \(harvest 3 wheat\)\. You can accept it: town job accept 1\.$/),
  ]);
  expect(await t.refused('Rosa', job, { what: 'accept' })).toBe('Only Bram can accept job 1.');

  // Accepted, the rest is owed by no day, and the permission is over.
  expect(await t.doing('Bram', 'accept')).toBe('You accepted job 1 (harvest 3 wheat). You owe Rosa 6 coins for it: town pay 1, next to them or at the board.');
  expect((await t.texts('Rosa')).pop()).toBe('Bram accepted job 1 (harvest 3 wheat). Bram owes you 6 coins for it.');
  await t.change('Rosa', { carrying: undefined });
  expect(await t.refused('Rosa', plant, { crop: 'wheat' })).toMatch(/^This is Bram's field\./);
  expect((await t.as('Rosa', look)).me.debts.map((d: any) => d.text)).toEqual(['Bram owes you 6 coins for job 1.']);
  await t.input('writeBoard');
  await t.change('Bram', { position: { x: 17, y: 2 } });
  const board = async () => (await t.as('Bram', read)).sections.find((s: any) => s.kind === 'jobs').lines;
  expect(await board()).toEqual([`1. Rosa worked for Bram: harvest 3 wheat by day 8. ${done} of 3 done. Accepted. Bram still owes Rosa 6 coins.`]);
  expect((await t.as('Bram', pay, { debt: 1, count: 4 })).text).toMatch(/2 coins are still owed\.$/);
  await t.engine();
  expect(await t.refused('Bram', job, { what: 'accept', job: 1 })).toBe('Job 1 is already accepted. You still owe Rosa 2 coins.');
  await t.as('Bram', pay, { debt: 1 });
  await t.engine();
  await t.input('writeBoard');
  expect(await board()).toEqual([expect.stringMatching(/Accepted\. Nothing more is owed\.$/)]);
});

test('one in the hirer\'s own words is started and done by saying so, and shares its numbers with debts', async () => {
  const t = await hiring();
  await t.as('Bram', trade, { what: 'offer', name: 'Rosa', give: [{ what: 'coins', count: 1, by: 9 }] });
  await t.engine();
  await t.as('Rosa', trade, { what: 'accept' });
  await t.engine();
  await t.texts('Bram');
  await t.taken(FENCE);
  expect((await t.mine('Rosa'))[0]).toMatchObject({ number: 2, access: false, actions: ['started', 'done', 'callOff'], text: `You work for Bram: "mend the 'old' fence" by day 3, in 2 days. Not started. 2 bread are owed once Bram accepts it.` });
  expect(await t.doing('Rosa', 'started')).toBe(`You have started on job 2 ("mend the 'old' fence"). Bram is told.`);
  expect(await t.refused('Rosa', job, { what: 'started' })).toBe('You have started on job 2 already.');
  // At any count, and with the other away.
  await t.engine(0, (game) => game.world.players.get('p:1' as any)!.leave(game, 0));
  await t.doing('Rosa', 'done');
  const { kept } = await t.world();
  expect(kept[0].news.map((n: any) => n.how)).toEqual(['done']);
  expect(await t.refused('Rosa', job, { what: 'done' })).toBe('You have said already that job 2 is done. Bram has not accepted it yet.');
});

test('before it is started either calls it off alone; after, the other has to agree', async () => {
  const t = await hiring();
  await t.taken(FENCE);
  expect(await t.doing('Rosa', 'callOff')).toMatch(/^You called off job 1 .* Nothing that was paid is given back\.$/);
  await t.taken({ ...FENCE, by: 4 });
  await t.doing('Rosa', 'started');
  await t.texts('Rosa');
  expect(await t.doing('Bram', 'callOff')).toMatch(/^You ask Rosa to call off job 2 .* It goes on until they agree\.$/);
  expect(await t.refused('Bram', job, { what: 'callOff' })).toBe('You have asked to call off job 2 already. Rosa has not agreed yet.');
  expect(await t.texts('Rosa')).toEqual([expect.stringMatching(/^Bram asks to call off job 2 .*To agree: town job call off 2\. To go on with it: town job keep 2\.$/)]);
  await t.doing('Rosa', 'keep');
  expect((await t.mine('Bram'))[0].text).not.toMatch(/call it off/);
  await t.doing('Bram', 'callOff');
  expect(await t.doing('Rosa', 'callOff')).toMatch(/^You agreed to call off job 2/);
  expect([await t.mine('Bram'), (await t.world()).jobs.map((j: any) => j.state)]).toEqual([[], ['calledOff', 'calledOff']]);
  expect((await t.as('Bram', job)).jobs).toHaveLength(2);
});

test('which job is meant has to be said when several fit; past its day one is overdue, and at the chapter\'s end not finished', async () => {
  const t = await hiring();
  await t.taken(FENCE);
  await t.taken({ doing: 'water', count: 2, by: 1, access: true });
  expect(await t.refused('Bram', job, { what: 'accept' })).toBe('More than one of your jobs fits. Say which: town job accept 2, town job accept 1.');
  expect(await t.refused('Rosa', job, { what: 'started', job: 2 })).toBe('The town counts this one: it starts with the first cell you water.');
  await t.engine(1000);
  await t.input('startDay');
  expect((await t.mine('Rosa')).map((j) => [j.number, !!j.overdue])).toEqual([[2, true], [1, false]]);
  await t.change('Bram', { position: { x: 17, y: 2 } });
  expect((await t.as('Bram', read)).sections.find((s: any) => s.kind === 'jobs').lines).toEqual([
    '2. Rosa works for Bram: water 2 cells, due day 1, overdue. 0 of 2 done.',
    `1. Rosa works for Bram: "mend the 'old' fence" by day 3. Not started.`,
  ]);
  await t.texts('Rosa');
  await t.input('endChapter');
  expect(await t.texts('Rosa')).toEqual([
    `The chapter has ended with job 1 ("mend the 'old' fence") for Bram not finished.`,
    'The chapter has ended with job 2 (water 2 cells) for Bram not finished. 0 of 2 done.',
  ]);
  expect(await t.refused('Bram', job, { what: 'accept', job: 1 })).toBe('Job 1 ended with the chapter, not finished.');
  expect((await t.as('Rosa', look)).me.allowed).toBeUndefined();
});

test('an offer that can\'t be met is not taken; and what is wrong with one is said', async () => {
  const t = await hiring({ bram: { coins: 5 } });
  expect(await t.refused('Bram', hire, { name: 'Rosa', ...HARVEST, now: { what: COINS, count: 6 } })).toBe('You have only 5 coins.');
  expect(await t.refused('Bram', hire, { name: 'Rosa', ...HARVEST, crop: 'bread' })).toMatch(/^"bread" is no crop\. Crops: wheat, /);
  expect(await t.refused('Bram', hire, { name: 'Rosa', ...HARVEST, in: undefined })).toBe('Say by which day it is to be done.');
  await t.as('Bram', hire, { name: 'Rosa', ...HARVEST, access: false });
  await t.engine();
  await t.change('Bram', { coins: 1 });
  expect(await t.as('Rosa', job, { what: 'take' })).toMatchObject({ did: 'over', text: expect.stringMatching(/came to nothing: Bram cannot give what was agreed\.$/) });
  await t.engine();
  expect(await t.texts('Bram')).toEqual([expect.stringMatching(/came to nothing: you no longer have 4 coins\.$/)]);
  expect((await t.world()).jobs).toBeUndefined();
  await t.as('Bram', hire, { name: 'Rosa', ...FENCE });
  expect((await t.as('Bram', hire, { cancel: true })).text).toMatch(/^You no longer offer Rosa a job \(/);
  expect(await t.refused('Rosa', job, { what: 'decline' })).toBe('No job offer waits for your answer.');
  await t.input('endChapter');
  expect(await t.refused('Bram', hire, { name: 'Rosa', ...FENCE })).toBe('No chapter is running, so there is no day to hire anyone by.');
});
