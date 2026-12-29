// The chapter (town-3fb.1): its rules, and what the engine does with them. What players are told when
// they come in, and the host's calls, are in convex/town.test.ts.
import { boardSections, standings, withWaiting } from './board';
import { CHAPTER_DAYS, Chapter, chapterDay, chapterText, goodDaysOf, loadChapter, loadMark, markOf, planMove, storedChapter } from './chapter';
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { spiritsOf } from './workSpeed';
import { World } from './world';

const NOON = 9 * DAY_MS + DAY_MS / 2;

describe('the chapter (town-3fb.1)', () => {
  const started = (time = NOON) => {
    const t = coinsTown([{ id: 'p:1', coins: 7 }, { id: 'p:2', coins: 3, sleep: { on: 'ground', since: 0 } }, { id: 'p:9' }], { world: { clock: { time } } });
    const day = () => chapterDay(t.game.world.chapter, t.game.world.clock);
    const told = () => t.events('chapter').map(({ data, to }) => [to[0], chapterText(data as any)]);
    return { ...t, day, told };
  };

  test('none runs until a host starts one, whatever mornings come, nor after one has ended (criteria 3, 4, 11)', () => {
    const t = started();
    const mornings = () => ['morning', 'night', 'morning'].forEach((phase) => t.input('setClock', { phase }));
    mornings();
    expect([t.day(), t.game.world.serialize().chapter, t.told()]).toEqual([undefined, undefined, []]);
    expect(t.attempt('endChapter')).toBe('No chapter is running');
    t.input('startChapter');
    expect(t.attempt('startChapter')).toBe('A chapter is running');
    t.input('endChapter');
    t.told();
    mornings();
    expect([t.day(), t.told()]).toEqual([undefined, []]);
  });

  test('starting takes the coins of everyone to 0 and tells everyone in the town, asleep too, and leaves the rest (criteria 5, 6)', () => {
    const t = started();
    t.p('p:1').carrying = { kind: 'wheat', count: 4 };
    t.input('startChapter');
    expect([t.p('p:1').coins, t.p('p:2').coins, t.p('p:9').coins, t.p('p:1').carrying]).toEqual([0, 0, undefined, { kind: 'wheat', count: 4 }]);
    const text = 'A chapter has begun. It lasts 168 days. What counts is the coins you hold when it ends.';
    expect(t.told()).toEqual([['p:1', text], ['p:2', text]]);
  });

  test('day 1 is the day it starts in, and it goes on from morning to morning on the town clock, over a save (criterion 1)', () => {
    const t = started();
    t.input('startChapter');
    expect([CHAPTER_DAYS, t.day()]).toEqual([168, { day: 1, days: 168 }]);
    t.pass(DAY_MS / 2 - 1);
    expect(t.day()!.day).toBe(1);
    t.pass(1);
    expect(t.day()!.day).toBe(2);
    t.input('startDay', {});
    expect(t.day()!.day).toBe(2);
    t.pass(1);
    t.input('startDay', {});
    expect(t.day()!.day).toBe(3);
    expect(t.told()).toHaveLength(2);
    const saved = new World(t.game.world.serialize());
    expect(chapterDay(saved.chapter, saved.clock)).toEqual({ day: 3, days: 168 });
  });

  test('its last morning is told, and no other; it ends when day 168 does, and each is told the coins they held (criteria 8, 9, 10)', () => {
    const t = started();
    t.input('startChapter');
    t.told();
    t.input('setChapterDay', { day: 166 });
    t.input('setCoins', { playerId: 'p:1', coins: 12 });
    t.input('setCoins', { playerId: 'p:2', coins: 1 });
    t.input('startDay', {});
    expect([t.day()!.day, t.told()]).toEqual([167, []]);
    // By the clock itself, not a host's call.
    t.pass(DAY_MS);
    const last = 'It is day 168 of 168: the chapter ends with this day.';
    expect(t.told()).toEqual([['p:1', last], ['p:2', last]]);
    t.pass(DAY_MS - 1);
    expect([t.day()!.day, t.told()]).toEqual([168, []]);
    t.pass(1);
    expect(t.told()).toEqual([['p:1', 'The chapter has ended. You held 12 coins.'], ['p:2', 'The chapter has ended. You held 1 coin.']]);
    // The coins stay, and count again from 0 when another starts.
    expect([t.day(), t.p('p:1').coins]).toEqual([undefined, 12]);
    t.input('startChapter');
    expect([t.day()!.day, t.p('p:1').coins]).toEqual([1, 0]);
  });

  test('a host ends it at any time and sets its day, within it (criterion 13)', () => {
    const t = started();
    expect(t.attempt('setChapterDay', { day: 5 })).toBe("Can't make it day 5");
    t.input('startChapter');
    expect([0, 169].map((day) => t.attempt('setChapterDay', { day }))).toEqual(["Can't make it day 0", "Can't make it day 169"]);
    t.input('setChapterDay', { day: 100 });
    expect(t.day()!.day).toBe(100);
    t.input('endChapter');
    expect(t.day()).toBeUndefined();
    // Starting the town over: there has been none.
    t.input('startDay', { first: true });
    expect(t.game.world.chapter).toBeUndefined();
    // And the board is written afresh (town-3fb.6), not left with the final standings.
    expect(t.game.takeDiff().board).toEqual({ asOf: 'morning', held: [{ character: 'human p:1', coins: 0 }, { character: 'human p:2', coins: 0 }] });
  });

  test('coins from before it are gone for one who comes back, also of one who left as it began (criterion 5)', () => {
    const t = started();
    t.input('leave', { playerId: 'p:1' });
    t.input('startChapter');
    const kept = t.game.takeDiff().keptCoins;
    expect(kept).toEqual([{ character: 'human p:1', coins: 7 }]);
    t.input('join', { name: 'Back', character: 'f1', description: '', tokenIdentifier: 'human p:1', coins: 7 });
    const back = [...t.game.world.players.values()].at(-1)!;
    expect(back.coins).toBe(0);
    back.coins = 5;
    t.input('leave', { playerId: back.id });
    const { id } = t.game.world.chapter!;
    expect(t.game.takeDiff().keptCoins).toEqual([{ character: 'human p:1', coins: 5, chapter: { id } }]);
    t.input('join', { name: 'Back', character: 'f1', description: '', tokenIdentifier: 'human p:1', coins: 5, chapter: { id } });
    expect([...t.game.world.players.values()].at(-1)!.coins).toBe(5);
  });
});

describe("the chapter's state is one value (town-gko.4)", () => {
  const run = { id: 5, firstDay: 3, days: 168 };
  const CHAPTERS: Chapter[] = [{ state: 'none' }, { state: 'running', ...run }, { state: 'ended', ...run }];

  test('it goes from none to running, to ended, to running again, and no other way: refused with what it is (criterion 2)', () => {
    const states = CHAPTERS.map((c) => c.state);
    const allowed = CHAPTERS.flatMap((c) => states.filter((to) => planMove(c, to).ok).map((to) => `${c.state} to ${to}`));
    expect(allowed).toEqual(['none to running', 'running to ended', 'ended to running']);
    for (const c of CHAPTERS) for (const to of states) if (!planMove(c, to).ok) expect(planMove(c, to)).toEqual({ ok: false, reason: c.state });
  });

  test('it is stored as it was before it was one value, and read back the same (criterion 4)', () => {
    expect(CHAPTERS.map(storedChapter)).toEqual([undefined, run, { ...run, ended: true }]);
    expect(CHAPTERS.map((c) => loadChapter(storedChapter(c)))).toEqual(CHAPTERS);
    expect(CHAPTERS.map(markOf)).toEqual([undefined, { id: 5 }, { id: 5, ended: true }]);
    expect(CHAPTERS.map((c) => loadMark(markOf(c)))).toEqual([{ state: 'none' }, { state: 'running', id: 5 }, { state: 'ended', id: 5 }]);
  });

  // The world and the marks as the release before stored them, its last day two mornings off.
  const deployedOver = () =>
    coinsTown([{ id: 'p:1', coins: 12 }], { world: { clock: { time: NOON }, chapter: { id: 5, firstDay: 10 - 166, days: 168 } } });

  test('a town deployed over a running chapter carries on: its day, who comes back to it, its last day and its end (criterion 4)', () => {
    const t = deployedOver();
    expect(t.game.world.chapterNow).toEqual({ state: 'running', id: 5, firstDay: -156, days: 168 });
    expect(t.game.world.serialize().chapter).toEqual({ id: 5, firstDay: -156, days: 168 });
    expect(t.attempt('startChapter')).toBe('A chapter is running');
    const told = () => t.events('chapter').map(({ data, to }) => [to[0], chapterText(data as any)]);
    const join = (name: string, was: object) => t.input('join', { name, character: 'f1', description: '', tokenIdentifier: name, ...was });
    join('left in it', { coins: 4, chapter: { id: 5 } });
    join('left in the one before', { coins: 9, chapter: { id: 4, ended: true } });
    const [, same, earlier] = [...t.game.world.players.values()];
    expect([same.coins, earlier.coins]).toEqual([4, 0]);
    expect(told()).toEqual([
      [same.id, 'A chapter is running: day 167 of 168. What counts is the coins you hold when it ends.'],
      [earlier.id, 'A chapter began while you were away. It lasts 168 days, and this is day 167. What counts is the coins you hold when it ends.'],
    ]);
    t.input('startDay', {});
    expect(told()[0]).toEqual(['p:1', 'It is day 168 of 168: the chapter ends with this day.']);
    t.input('setClock', { phase: 'night' });
    t.input('startDay', {});
    expect(told()[0]).toEqual(['p:1', 'The chapter has ended. You held 12 coins.']);
    expect(t.game.world.serialize().chapter).toEqual({ id: 5, firstDay: -156, days: 168, ended: true });
  });

  test('a town deployed over a chapter that has ended, or with none, can start one (criterion 4)', () => {
    for (const chapter of [undefined, { id: 5, firstDay: -156, days: 168, ended: true }]) {
      const t = coinsTown([{ id: 'p:1', coins: 12 }], { world: { clock: { time: NOON }, chapter } });
      expect(t.attempt('endChapter')).toBe('No chapter is running');
      t.input('startChapter');
      expect([t.game.world.serialize().chapter, t.p('p:1').coins]).toEqual([{ id: 1000, firstDay: 10, days: 168 }, 0]);
    }
  });

  const TURNS: Array<[string, (t: ReturnType<typeof deployedOver>) => void]> = [
    ['the clock running on', (t) => { t.pass(DAY_MS / 2); t.pass(DAY_MS); }],
    ['a step of many days', (t) => t.pass(5 * DAY_MS)],
    ['a host starting a day', (t) => { t.input('startDay', {}); t.pass(1); t.input('startDay', {}); }],
    ['a host setting the clock', (t) => ['morning', 'morning'].forEach((phase) => t.input('setClock', { phase }))],
  ];
  test.each(TURNS)('no day past its last is there for anything to read, whatever turns the day: %s (criterion 3)', (_, turn) => {
    const t = deployedOver();
    const { game } = t;
    // Its day as the clock moves, and at everything that is recorded or written up from then on.
    const days: unknown[] = [];
    const look = () => days.push(chapterDay(game.world.chapter, game.world.clock)?.day ?? game.world.chapterNow.state);
    const watch = <T extends object>(on: T, name: keyof T) => {
      const was = on[name] as (...args: unknown[]) => unknown;
      on[name] = function (this: unknown, ...args: unknown[]) {
        look();
        const answer = was.apply(on, args);
        look();
        return answer;
      } as T[keyof T];
    };
    watch(game.world, 'moveClock');
    watch(game, 'recordEvent');
    watch(game, 'writeBoard');
    watch(game, 'happened');
    turn(t);
    expect(days.at(-1)).toBe('ended');
    expect([...new Set(days)].filter((d) => ![167, 168, 'ended'].includes(d as number))).toEqual([]);
  });
});

describe('a chapter won by good days (town-3fb.17)', () => {
  const lasting = (...kinds: string[]) => kinds.map((kind) => ({ kind, left: 1000 * DAY_MS }));
  const mood = (level: number, height: number, ...kinds: string[]) => ({ feelings: lasting(...kinds), level, height, standard: 0, used: 0 });
  const MOODS = {
    'p:1': mood(3, 25, 'ateBread', 'ateFishStew'),
    'p:2': mood(4, 60, 'ateBread', 'ateFishStew', 'atePumpkinPie', 'ateBlueberryMuffin'),
    'p:3': mood(2, 0),
    'p:4': mood(0, -45, 'sleptOnGround', 'malnourished'),
  };
  const names = { 'p:1': 'Ann', 'p:2': 'Bo', 'p:3': 'Cy', 'p:4': 'Di' };
  const started = (score = 'goodDays') => {
    const t = coinsTown(Object.entries(MOODS).map(([id, mood]) => ({ id, coins: 7, mood, ...(id === 'p:2' ? { sleep: { on: 'bed' as const, since: 0 } } : {}) })), { names, world: { clock: { time: NOON } } });
    t.input('startChapter', { score });
    const days = () => Object.keys(MOODS).map((id) => (t.p(id).goodTime ?? NaN) / DAY_MS);
    const told = () => t.events('chapter').map(({ data, to }) => [to[0], chapterText(data as any)]);
    return { ...t, days, told };
  };

  test('a day content is one, a day happy two, asleep too; neutral and below give and take nothing (criteria 1, 2, 3)', () => {
    const t = started();
    expect(t.days()).toEqual([0, 0, 0, 0]);
    t.pass(DAY_MS / 4);
    expect(t.days()).toEqual([0.25, 0.5, 0, 0]);
    for (let i = 0; i < 6; i++) t.pass(DAY_MS / 24);
    expect(t.days()[0]).toBeCloseTo(0.5);
    expect(t.days().slice(2)).toEqual([0, 0]);
  });

  test('parts of days add up to a whole one, and only whole ones are told', () => {
    const third = DAY_MS / 3;
    expect([goodDaysOf(undefined), goodDaysOf(DAY_MS - 1), goodDaysOf(third + third + third), goodDaysOf(34.9 * DAY_MS)]).toEqual([0, 0, 1, 34]);
    let time = 0;
    for (let i = 0; i < 70; i++) time += DAY_MS / 7 + 0.1 - 0.1;
    expect(goodDaysOf(time)).toBe(10);
  });

  test('its rule is told as it begins, and at its end each is told theirs; nothing is counted after it, or in one won by coins (criteria 10, 11, 14)', () => {
    const t = started();
    expect(t.told()[0]).toEqual(['p:1', 'A chapter has begun. It lasts 168 days. What counts is the good days you have by its end: a day content is one, a day happy is two.']);
    t.p('p:1').goodTime = 214.4 * DAY_MS;
    t.p('p:3').goodTime = DAY_MS;
    t.input('endChapter');
    const said = t.told();
    expect(said[0]).toEqual(['p:1', 'The chapter has ended. You had 214 good days.']);
    expect(said[2]).toEqual(['p:3', 'The chapter has ended. You had 1 good day.']);
    const before = t.days();
    t.pass(DAY_MS / 4);
    expect(t.days()).toEqual(before);
    t.input('startChapter', { score: 'coins' });
    t.pass(DAY_MS / 4);
    expect(t.days()).toEqual([NaN, NaN, NaN, NaN]);
    expect(t.told()[0][1]).toContain('What counts is the coins you hold when it ends.');
  });

  test('a chapter that runs already keeps its coins; without a score named the engine starts one of coins (criterion 14)', () => {
    const t = coinsTown([{ id: 'p:1', coins: 7, mood: MOODS['p:1'] }], { world: { clock: { time: NOON }, chapter: { id: 5, firstDay: 10, days: 168 } } });
    t.pass(DAY_MS / 4);
    expect([t.p('p:1').goodTime, t.p('p:1').coins]).toEqual([undefined, 7]);
    t.input('endChapter');
    t.input('startChapter');
    expect(t.game.world.serialize().chapter).not.toHaveProperty('score');
  });

  test('a death keeps the good days there were (criterion 4)', () => {
    const t = started();
    t.pass(DAY_MS / 4);
    t.p('p:1').health = { value: 0.0001, level: 2 } as any;
    t.p('p:1').hunger = { value: 0, level: 2 } as any;
    t.pass(DAY_MS / 24);
    expect(t.events('died')).toHaveLength(1);
    expect(t.p('p:1').mood).toMatchObject({ level: 2 });
    expect(t.days()[0]).toBeCloseTo(0.25 + 1 / 24);
  });

  test('they are kept with who leaves, stand still while they are away, and are of that chapter alone (criteria 3, 5)', () => {
    const t = started();
    t.pass(DAY_MS / 4);
    t.input('leave', { playerId: 'p:2' });
    const [kept] = t.game.takeDiff().keptCoins!;
    expect(kept).toMatchObject({ character: 'human p:2', goodTime: DAY_MS / 2 });
    t.pass(DAY_MS / 4);
    const { character, chapter, goodTime } = kept;
    const join = () => {
      t.told();
      t.input('join', { name: 'Bo', character: 'f1', description: '', tokenIdentifier: character, coins: 0, chapter, goodTime });
      const { id } = [...t.game.world.players.values()].at(-1)!;
      return [t.p(id).goodTime, t.told().map(([, text]) => text)] as const;
    };
    expect(join()[0]).toBe(DAY_MS / 2);
    t.input('leave', { playerId: [...t.game.world.players.keys()].at(-1)! });
    t.input('endChapter');
    t.input('startChapter', { score: 'goodDays' });
    const [time, said] = join();
    expect(time).toBe(0);
    expect(said).toEqual([
      'The chapter has ended while you were away. You had 0 good days.',
      expect.stringMatching(/^A chapter began while you were away\. .* What counts is the good days you have by its end/),
    ]);
  });

  test('the board has the good days of everyone, there or away, equal ones sharing a place, and nobody’s coins (criteria 8, 11)', () => {
    const t = started();
    const { chapterNow } = t.game.world;
    const saved = (name: string, goodTime: number, id = chapterNow.state === 'none' ? 0 : chapterNow.id) => ({ _id: name, name, coins: 50, goodTime, chapter: { id }, hunger: {} });
    const held = [{ character: 'Ann', coins: 90, goodTime: 3.9 * DAY_MS }];
    const rows = standings([saved('Ann', 0), saved('Bo', 3.2 * DAY_MS), saved('Cy', 9 * DAY_MS), saved('Old', 99 * DAY_MS, 1)], held, chapterNow);
    expect(rows).toEqual([{ place: 1, name: 'Cy', goodDays: 9 }, { place: 2, name: 'Ann', goodDays: 3 }, { place: 2, name: 'Bo', goodDays: 3 }]);
    const [goal, section] = boardSections({ board: { asOf: 'morning', standings: rows }, chapter: chapterNow, clock: t.game.world.clock, notices: [], posts: [], counters: [] }, '0.4.10');
    expect([goal.text, ...goal.lines]).toEqual(['The goal of this chapter:', 'What counts is the good days you have by its end: a day content is one, a day happy is two.']);
    expect([section.text, ...section.lines]).toEqual(['Day 1 of 168. Good days as of this morning:', '1. Cy: 9 good days', '2. Ann: 3 good days', '2. Bo: 3 good days']);
    // What was paid in this chapter to one who left in an earlier one brings no good days of that one with it.
    expect(withWaiting([saved('Old', 99 * DAY_MS, 1)], [{ character: 'Old', chapter: (chapterNow as any).id, coins: 2 }])[0]).toMatchObject({ coins: 2, goodTime: undefined });
  });

  test('mood changes nothing in the speed of work from its start on, until one won by coins starts (criterion 13)', () => {
    const t = started('coins');
    const spirits = () => spiritsOf(t.p('p:2'), t.game.world.chapterNow);
    expect(spirits()).toEqual({ spirits: 'happy' });
    t.input('endChapter');
    t.input('startChapter', { score: 'goodDays' });
    expect(spirits()).toEqual({});
    t.input('endChapter');
    expect(spirits()).toEqual({});
    t.input('startChapter', { score: 'coins' });
    expect(spirits()).toEqual({ spirits: 'happy' });
  });
});
