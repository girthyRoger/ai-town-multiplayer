// Jobs on the board (town-g8u.23), through the player API and the engine: Bram puts them up, and Rosa takes them.
import { CHESTS, NEWEST, NOW, homesTown } from '../aiTown/homesTown.forTests';
import { JOBS_CONTRACT } from '../contract';
import { hire, job, look, read, trade } from '../town';
import { market } from '../world';

const [BESIDE, FAR] = [{ x: 17, y: 2 }, { x: 6, y: 12 }];
async function posting({ bram = { coins: 10 }, rosa = {}, more = {} }: { bram?: object; rosa?: object; more?: object } = {}) {
  const t = await homesTown({ bram: { outside: true, at: BESIDE, ...bram }, rosa: { outside: true, at: FAR, ...rosa }, world: { chapter: { id: 5, firstDay: 1, days: 168 } }, things: [{ id: 'board:1', kind: 'board', cells: [[18, 1]] }], ...more });
  for (const name of ['Bram', 'Rosa']) await t.db.patch(t.characters[name], { contract: NEWEST });
  await t.engine(0, (game) => {
    for (const p of game.world.players.values()) Object.assign(p, { knowsDebts: true, knowsTakings: true });
  });
  const does = async (name: string, fn: any, args: object = {}) => {
    const done = await t.as(name, fn, args);
    await t.engine();
    return done;
  };
  const texts = async (name: string) => (await t.heard(name)).filter((e) => e.kind === 'job').map((e) => e.text);
  const world = () => t.db.get(t.worldId);
  const input = (name: string, args: object = {}) => t.engine(0, (game) => void game.handleInput(0, name as any, args));
  return {
    ...t, does, texts, world, input,
    up: (terms: object = SWEEP) => does('Bram', hire, { name: 'anyone', ...terms }),
    go: (name: string, position = BESIDE) => t.change(name, { position }),
    /** Bram leaves the town; what it returns brings them back. */
    away: async () => {
      const [bram] = (await world()).players;
      await t.engine(0, (game) => game.world.players.get('p:1' as any)!.leave(game, 0));
      return async () => {
        const { coins, chapter } = await t.db.get(bram.human);
        await t.engine(0, (game) => void game.handleInput(NOW, 'join', { name: 'Bram', character: 'f1', description: '', tokenIdentifier: bram.human, coins, chapter, deals: true, takings: true }));
      };
    },
    states: async () => (await world()).posts.map((p: any) => [p.number, p.state]),
    toTake: async (name: string) => (await t.as(name, read)).sections.find((s: any) => s.kind === 'jobsToTake')?.lines,
  };
}
const SWEEP = { words: 'sweep', by: 3, after: { what: 'coins', count: 2 } };
const HARVEST = { doing: 'harvest' as const, crop: 'wheat', count: 3, by: 8, now: { what: 'coins', count: 4 }, after: { what: 'coins', count: 6 } };

test('from the board to a job as any other: who takes it first has it, and what is paid now moves', async () => {
  const t = await posting();
  expect(await t.up(HARVEST)).toMatchObject({ did: 'posted', job: 1, text: 'You put up on the board, for anyone to take, a job (harvest 3 wheat by day 8, 7 days from now, for 4 coins now and 6 coins after). It is job 1. Whoever takes it may work your fields until it is over. To take it down: town hire cancel 1.' });
  expect((await t.world()).players[0].coins).toBe(10);
  expect((await t.as('Bram', look)).me.jobPosts).toMatchObject([{ number: 1, actions: ['hire cancel'] }]);
  expect((await t.as('Bram', look)).me.jobsToTake).toBeUndefined();
  expect(await t.refused('Bram', job, { what: 'take', job: 1 })).toBe('Job 1 is your own. town hire cancel 1 takes it down.');
  expect(await t.refused('Rosa', job, { what: 'take', job: 1 })).toBe("There's no board within reach. Jobs for anyone are put up and taken there: town move board walks to it once it is in view.");
  await t.go('Rosa');
  expect((await t.as('Rosa', look)).me.jobsToTake).toBe(1);
  expect(await t.toTake('Rosa')).toEqual([expect.stringMatching(/^1\. Bram/)]);
  // Seen by viewers of the page too, who are nobody.
  expect(JSON.stringify(await (market as any)._handler({ db: t.counted }, { worldId: t.worldId }))).toContain('jobsToTake');
  await t.texts('Rosa');
  expect(await t.does('Rosa', job, { what: 'take', job: 1 })).toMatchObject({ did: 'took', job: 1, coins: 4, text: "You took Bram's job: harvest 3 wheat by day 8. It is job 1. You got 4 coins. You may work Bram's fields until it is over." });
  expect(await t.texts('Bram')).toEqual(['Rosa took your job: harvest 3 wheat by day 8. It is job 1. You gave Rosa 4 coins. Rosa may work your fields until it is over.']);
  expect((await t.world()).players.map((p: any) => p.coins)).toEqual([6, 4]);
  expect((await t.as('Rosa', look)).me.jobs).toMatchObject([{ number: 1 }]);
  expect(await t.toTake('Rosa')).toBeUndefined();
  expect(await t.refused('Rosa', job, { what: 'take', job: 1 })).toBe('Job 1 has been taken already.');
  // Called off before it is started, it does not go back up.
  await t.does('Rosa', job, { what: 'callOff', job: 1 });
  expect(await t.states()).toEqual([[1, 'taken']]);
});

test('three at most are up; each is taken down from anywhere, and its number is never of another', async () => {
  const t = await posting();
  for (const by of [3, 4, 5]) await t.up({ ...SWEEP, by });
  expect(await t.refused('Bram', hire, { name: 'anyone', ...SWEEP })).toMatch(/^You have 3 jobs on the board that nobody has taken yet/);
  await t.go('Bram', FAR);
  expect(await t.refused('Bram', hire, { cancel: true })).toMatch(/^You have more than one job on the board\. Say which: town hire cancel 1, /);
  expect(await t.refused('Rosa', hire, { cancel: true, job: 3 })).toBe('You have no job 3 on the board.');
  expect((await t.does('Bram', hire, { cancel: true, job: 3 })).text).toBe('You took job 3 ("sweep") off the board.');
  expect(await t.refused('Bram', hire, { cancel: true, job: 3 })).toBe('Job 3 is off the board already.');
  expect(await t.refused('Bram', hire, { name: 'anyone', ...SWEEP })).toMatch(/no board within reach/);
  await t.go('Bram');
  expect(await t.up()).toMatchObject({ job: 4 });
});

test('one whose hirer is away can be taken: their coins pay, and they come back to what is left and to the news', async () => {
  const t = await posting();
  await t.up(HARVEST);
  await t.up({ ...SWEEP, now: { what: 'coins', count: 7 } });
  const back = await t.away();
  await t.go('Rosa');
  expect(await t.does('Rosa', job, { what: 'take', job: 1 })).toMatchObject({ did: 'took', coins: 4 });
  // 6 are left, which do not pay for the other. The hirer hears of it once, however often it is tried.
  for (let i = 0; i < 2; i++) expect(await t.does('Rosa', job, { what: 'take', job: 2 })).toMatchObject({ did: 'notTaken', text: "Job 2 is not yours: Bram doesn't have what is to be paid now. It stays on the board, and Bram is told." });
  expect(await t.states()).toEqual([[1, 'taken'], [2, 'up']]);
  await back();
  await t.engine();
  const bram = (await t.world()).players.find((p: any) => p.human === t.characters.Bram);
  expect(bram.coins).toBe(6);
  const told = await t.texts('Bram');
  expect(told).toHaveLength(2);
  expect(told[0]).toMatch(/Rosa took your job: harvest 3 wheat by day 8\. It is job 1/);
  expect(told[1]).toMatch(/job 2/);
  expect((await t.world()).posts.some((p: any) => 'purse' in p)).toBe(false);
});

test('goods paid now come out of the store of a hirer who is away', async () => {
  const t = await posting({ more: { fitted: [{ id: CHESTS[0] }], stored: [{ store: CHESTS[0], who: 'Bram', items: [{ kind: 'wheat', count: 5 }] }] } });
  await t.up({ ...SWEEP, now: { what: 'wheat', count: 3 } });
  await t.away();
  await t.go('Rosa');
  expect(await t.does('Rosa', job, { what: 'take', job: 1 })).toMatchObject({ did: 'took', holding: { kind: 'wheat', count: 3 } });
  expect(t.rows('stored').flatMap((r: any) => r.items)).toEqual([{ kind: 'wheat', count: 2 }]);
});

test('it comes down as its day passes and as the chapter ends, and its hirer is told', async () => {
  const t = await posting();
  await t.up({ ...SWEEP, by: 1 });
  await t.up();
  await t.engine(1000);
  await t.input('startDay');
  expect(await t.states()).toEqual([[1, 'dayPassed'], [2, 'up']]);
  expect(await t.texts('Bram')).toEqual([expect.stringMatching(/^nobody took your job 1/i)]);
  await t.input('endChapter');
  expect((await t.world()).posts?.filter((p: any) => p.state === 'up') ?? []).toEqual([]);
  expect(await t.texts('Bram')).toEqual([expect.stringMatching(/job 2/i)]);
});

test('what is wrong with one is said, and a CLI from before them is told of none', async () => {
  const t = await posting({ bram: { coins: 3 } });
  expect(await t.refused('Bram', hire, { name: 'anyone', ...HARVEST })).toBe("You don't have 4 coins to pay now.");
  expect(await t.refused('Bram', job, { what: 'take', job: 9 })).toBe('There is no job 9 on the board.');
  await t.up();
  // One offered face to face is still taken as before, next to the board.
  await t.go('Rosa');
  await t.does('Bram', hire, { name: 'Rosa', ...SWEEP });
  expect(await t.does('Rosa', job, { what: 'take' })).toMatchObject({ did: 'took', job: 2 });
  const old = await t.as('Rosa', read, {}, JOBS_CONTRACT);
  expect(old.sections.map((s: any) => s.kind)).not.toContain('jobsToTake');
  expect((await t.as('Rosa', look, {}, JOBS_CONTRACT)).me.jobsToTake).toBeUndefined();
  expect(await t.refused('Rosa', trade, { what: 'accept' })).toBe('No offer waits for your answer.');
});
