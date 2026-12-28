// Mood changes how long timed work takes (town-eno.8): each activity, begun and worked by the engine. What the player API
// answers is in convex/town.test.ts, and the engine and the API's replay agreeing in convex/commands.test.ts.
import { CHOP_MS } from './chopping';
import { DAY_MS, PHASES } from './clock';
import { coinsTown, feesPaid } from './coinsTown.forTests';
import { COOK_MS, LOAF_MS, MILL_MS } from './crafting';
import { TILL_MS } from './farming';
import { REAP_MS, SOW_MS, WATER_MS } from './fieldWork';
import { isBare } from './soil';
import { plotIn } from './soil.forTests';
import { nextCatch } from './fishing';
import { tellEvent } from './eventLog';
import { FeelingKind, Mood, MoodWord, freshMood, heading } from './mood';
import { readyOven } from './oven.forTests';
import { COLLAPSE_WAKE_AT, SLEEP_SPOTS, canGetUp } from './rest';
import { WORKS } from './works';
import { HEALTH_CONTRACT, WORK_SPEED_CONTRACT } from '../contract';

const SHARES: Array<[MoodWord, number]> = [['happy', 0.75], ['content', 0.875], ['neutral', 1], ['low', 1.125], ['miserable', 1.25]];
const spiritsIn = (word: MoodWord) => (word === 'neutral' ? {} : { spirits: word });
/** A mood of this word, with feelings that hold it there. */
const moodOf = (word: MoodWord): Mood => {
  const kinds: Record<MoodWord, FeelingKind[]> = {
    happy: ['sleptInBed', 'ateBread', 'goodTalk', 'ateCookedFish'], content: ['sleptInBed', 'ateBread'], neutral: [], low: ['sleptOnGround'], miserable: ['sleptOnGround', 'veryLonely'],
  };
  const mood: Mood = { ...freshMood(), feelings: kinds[word].map((kind) => ({ kind, left: 10 * DAY_MS })), level: ['miserable', 'low', 'neutral', 'content', 'happy'].indexOf(word) };
  return { ...mood, height: heading(mood) };
};

const THINGS = [
  { id: 'windmill:1', kind: 'windmill', cells: [[8, 4]] as Array<[number, number]> },
  { id: 'oven:1', kind: 'oven', cells: [[10, 4]] as Array<[number, number]> },
  { id: 'fire-pit:1', kind: 'fire pit', cells: [[8, 6]] as Array<[number, number]> },
  { id: 'tree:9,4', kind: 'tree', cells: [[9, 4]] as Array<[number, number]> },
  { id: 'fishing-spot:1', kind: 'fishing spot', cells: [[9, 5]] as Array<[number, number]> },
];
type Player = Partial<Parameters<typeof coinsTown>[0][number]>;
/** One player at (9, 5), with all there is to work at in reach. */
const workshop = (player: Player = {}, soil: Array<ReturnType<typeof plotIn>> = []) => {
  const t = coinsTown([{ id: 'p:1', ...player }], { things: THINGS, soil, world: { rents: feesPaid(['human p:1']), things: [readyOven({ flour: 5, water: 5 }), { id: 'fire-pit:1', burnsFor: DAY_MS }] } });
  t.events();
  return t;
};
const [a, b] = [nextCatch(7), nextCatch(nextCatch(7).seed)];
const [bare, sown, ripe] = (['bare', 'sown', 'ripe'] as const).map((state) => [5, 6].map((y) => plotIn(9, y, state, 'wheat', 'human p:1')));

// Each: how it begins, the usual time of its pieces, and how many are done.
type Town = ReturnType<typeof workshop>;
const WORK: Array<[name: string, args: object, start: () => Town, pieces: number[], done: (t: Town) => number]> = [
  ['till', { x: 10, y: 5 }, () => workshop(), [TILL_MS], (t) => t.game.world.soil.size],
  ['plant', { crop: 'wheat' }, () => workshop({}, structuredClone(bare)), [SOW_MS, SOW_MS], (t) => [...t.game.world.soil.values()].filter((p) => !isBare(p.cell)).length],
  ['harvest', {}, () => workshop({}, structuredClone(ripe)), [REAP_MS, REAP_MS], (t) => [...t.game.world.soil.values()].filter((p) => isBare(p.cell)).length],
  ['water', {}, () => workshop({ carrying: { kind: 'water', count: 1 } }, structuredClone(sown)), [WATER_MS, WATER_MS], (t) => [...t.game.world.soil.values()].filter((p) => p.cell.is === 'growing').length],
  ['mill', {}, () => workshop({ carrying: { kind: 'wheat', count: 8 } }), [8 * MILL_MS], (t) => (t.p('p:1').carrying?.kind === 'flour' ? 1 : 0)],
  ['bake', { count: 2 }, () => workshop(), [LOAF_MS, LOAF_MS], (t) => t.p('p:1').carrying?.count ?? 0],
  ['cook', {}, () => workshop({ carrying: { kind: 'raw fish', count: 2 } }), [COOK_MS, COOK_MS], (t) => t.p('p:1').carrying?.count ?? 0],
  ['chop', { seed: 7 }, () => workshop(), [CHOP_MS], (t) => t.game.world.stacks.size],
  ['fish', { seed: 7 }, () => workshop(), [a.left, b.left], (t) => t.p('p:1').carrying?.count ?? 0],
];

describe('timed work goes by the mood it was begun in (town-eno.8)', () => {
  test.each(WORK)('%s: every piece of it, to the end, whatever the mood is by then (criteria 1, 2, 5)', (name, args, start, pieces, done) => {
    for (const [word, share] of SHARES) {
      const t = start();
      t.input(name, { playerId: 'p:1', ...args, ...spiritsIn(word) });
      // Their mood is another one from here on, and the job does not go by it.
      t.p('p:1').mood = moodOf(word === 'low' ? 'content' : 'low');
      const at = pieces.flatMap((ms, i) => {
        t.pass(ms * share - 1);
        const before = done(t);
        t.pass(1);
        return [before - i, done(t) - i];
      });
      expect([word, at]).toEqual([word, pieces.flatMap(() => [0, 1])]);
    }
  });

  test.each(WORK)('%s: every piece takes two thirds of the time in the hands of one whose trade it is, and counts for all of it (town-3fb.21)', (name, args, start, pieces, done) => {
    const { trade } = Object.values(WORKS).find(({ input }) => input === name)!;
    const t = start();
    t.game.world.chapterNow = { state: 'running', id: 5, firstDay: 1, days: 168, score: 'goodDays' };
    t.p('p:1').practice = { day: 1, trade, days: [{}] };
    t.input(name, { playerId: 'p:1', ...args });
    const at = pieces.flatMap((ms, i) => {
      t.pass((ms * 2) / 3 - 1);
      const before = done(t);
      t.pass(1.5);
      return [before - i, done(t) - i];
    });
    expect(at).toEqual(pieces.flatMap(() => [0, 1]));
    expect(t.p('p:1').practice!.days).toEqual([{ [trade]: pieces.reduce((sum, ms) => sum + ms, 0) }]);
  });

  test('a job saved, or a command queued, before this takes the usual time, whatever the mood (criterion 5)', () => {
    const t = workshop({ mood: moodOf('miserable'), tilling: { x: 10, y: 5, left: TILL_MS } });
    t.pass(TILL_MS);
    expect(t.game.world.soil.size).toBe(1);
    const queued = workshop({ mood: moodOf('miserable'), carrying: { kind: 'wheat', count: 3 } });
    queued.input('mill', { playerId: 'p:1' });
    queued.pass(3 * MILL_MS);
    expect(queued.p('p:1').carrying).toEqual({ kind: 'flour', count: 3 });
  });

  test('it changes time only: a tile costs as much energy, and a tree leaves as much wood (criterion 4)', () => {
    const energyFor = (word: MoodWord, share: number) => {
      const t = workshop();
      t.input('till', { playerId: 'p:1', x: 10, y: 5, ...spiritsIn(word) });
      t.pass(TILL_MS * share - 1);
      const before = t.p('p:1').energy!.value;
      t.pass(1);
      return Math.round(before - t.p('p:1').energy!.value);
    };
    expect(SHARES.map(([word, share]) => energyFor(word, share))).toEqual([2, 2, 2, 2, 2]);
    const wood = (word: MoodWord) => {
      const t = workshop();
      t.input('chop', { playerId: 'p:1', seed: 7, ...spiritsIn(word) });
      t.pass(CHOP_MS * 2);
      return [...t.game.world.stacks.values()][0].count;
    };
    expect(new Set(SHARES.map(([word]) => wood(word))).size).toBe(1);
  });
});

describe('sleep goes by the mood they fell asleep in (town-eno.8 criterion 8)', () => {
  const BED = { id: 'bed:1', kind: 'bed', cells: [[9, 4]] as Array<[number, number]> };
  /** Someone asleep at a time of day. `value`: their energy; at 0 they collapse. */
  const sleeper = (mood: Mood | undefined, { bed = false, value = 40, time = 0 } = {}) => {
    // Whoever is very lonely is so by their need, which holds the feeling.
    const alone = mood?.feelings.some((f) => f.kind === 'veryLonely') ? { social: { value: 0, level: 2 } } : {};
    const t = coinsTown([{ id: 'p:1', ...(mood ? { mood } : {}), ...alone, energy: { value, level: 1 } }], { things: bed ? [BED] : [], world: { clock: { time } } });
    if (value) t.input('sleep', { playerId: 'p:1' });
    else t.pass(1);
    t.events();
    return t;
  };
  const NIGHT = PHASES.filter((p) => !p.dark).reduce((sum, p) => sum + p.ms, 0);

  test.each(SHARES)('%s: energy fills in that share of the time, on the ground and in a bed, though the mood changes in between', (word, share) => {
    for (const [bed, spot] of [[false, SLEEP_SPOTS.ground], [true, SLEEP_SPOTS.bed]] as const) {
      const t = sleeper(moodOf(word), { bed });
      t.p('p:1').mood = moodOf('neutral');
      const full = ((spot.fillTo - 40) / 100) * spot.fillMs * share;
      t.pass(full - 1000);
      expect(t.p('p:1').sleep?.on).toBe(spot.id);
      t.pass(1000);
      expect([t.p('p:1').sleep, Math.round(t.p('p:1').energy!.value)]).toEqual([undefined, spot.fillTo]);
    }
  });

  test('so does getting up after falling asleep from exhaustion', () => {
    const spent = (COLLAPSE_WAKE_AT / 100) * SLEEP_SPOTS.ground.fillMs;
    for (const [word, share] of SHARES) {
      const t = sleeper(moodOf(word), { value: 0 });
      const may = () => canGetUp(t.p('p:1').sleep!, t.p('p:1').energy);
      expect(t.p('p:1').sleep).toMatchObject({ collapsed: true });
      t.pass(spent * share - 1000);
      const before = may();
      t.pass(1001);
      expect([word, before, may()]).toEqual([word, false, true]);
    }
  });

  test('one who is rested in a bed at night still sleeps on until morning', () => {
    const t = sleeper(moodOf('content'), { bed: true, value: 90, time: NIGHT });
    t.pass(DAY_MS - NIGHT - 1000);
    expect([t.p('p:1').energy!.value, !!t.p('p:1').sleep]).toEqual([100, true]);
    t.pass(1000);
    t.pass(1);
    expect(t.p('p:1').sleep).toBeUndefined();
  });

  test('told on waking, before the feeling it leaves; not in a neutral mood, to one without a mood, or on an older CLI (criteria 6, 9)', () => {
    const woken = (mood: Mood | undefined, contract = WORK_SPEED_CONTRACT) => {
      const t = sleeper(mood, { value: 50 });
      t.pass(8 * 60_000);
      const [event] = t.events('wokeUp');
      const told = tellEvent(0, { _id: 'e', at: 0, data: event.data } as any, 'p:1', (id: string) => ({ playerId: id, name: id }), 0, { bandsOnly: true, contract }) as any;
      return told.text;
    };
    const wakes = 'You wake up, only half rested due to sleeping on the ground.';
    const ground = 'You slept on the ground: it lowers your mood somewhat.';
    expect(woken(moodOf('content'))).toBe(`${wakes} You were in good spirits and rest came quickly. It is morning. ${ground}`);
    expect(woken(moodOf('low'))).toBe(`${wakes} Your spirits were low and rest came slowly. It is morning. ${ground}`);
    expect(woken(moodOf('neutral'))).toBe(`${wakes} It is morning. ${ground}`);
    expect(woken(undefined)).toBe(`${wakes} It is morning.`);
    expect(woken(moodOf('content'), HEALTH_CONTRACT)).toBe(`${wakes} It is morning. ${ground}`);
  });

  test('one whom hunger wakes before they are rested is not told how they slept (criterion 6)', () => {
    const t = sleeper(moodOf('content'));
    t.p('p:1').hunger = { value: 25.01, level: 1 };
    for (let s = 0; s < 600 && t.p('p:1').sleep; s++) t.pass(1000);
    expect(t.events('wokeUp').map((e) => e.data)).toEqual([{ kind: 'wokeUp', playerId: 'p:1', reason: 'hungry', phase: 'morning' }]);
  });
});
