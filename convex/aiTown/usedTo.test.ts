// Getting used to living well (town-eno.20): what a character is used to, how it moves the zero point of their mood, and what
// is told of it. The days are those of criterion 21.
import { conditionAt } from './body';
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { EventData, tellEvent } from './eventLog';
import { baseScore } from './salience';
import { FEELINGS, FeelingKind, Mood, USED_TO, UsedTo, ageFeelings, freshMood, gotUsedToText, livingOf, loadMood, moodAfterDeath, moodWord, settleUsed, settleWord, stillUsedToText, usedTo, usedToOfThem, usedToText, zeroOf } from './mood';
import { TITLES_CONTRACT, USED_TO_CONTRACT } from '../contract';

const GROUND: FeelingKind[] = ['sleptOnGround'];
const SIMPLE: FeelingKind[] = ['sleptInBed', 'ateBread'];
const FINE_FOOD: FeelingKind[] = ['atePumpkinPie', 'ateFishStew', 'ateBlueberryMuffin'];
const FINEST: FeelingKind[] = ['sleptInBed', 'sleptByFire', 'comfortableHome', 'wellFed', ...FINE_FOOD];
const GOOD: FeelingKind[] = ['sleptInBed', 'sleptByFire', 'plainHome', 'ateFishStew', 'ateBread'];

/** Lives so for some town days, an hour at a time. Returns the word at the end of each day, and on which day each word began. */
function live(mood: Mood, days: number, kinds: FeelingKind[]) {
  const words: string[] = [];
  const seen = new Set([moodWord(mood)]);
  for (let day = 0; day < days; day++) {
    mood.feelings = kinds.map((kind) => ({ kind, left: DAY_MS }));
    for (let hour = 0; hour < 24; hour++) {
      ageFeelings(mood, DAY_MS / 24);
      settleWord(mood);
      settleUsed(mood);
      seen.add(moodWord(mood));
    }
    words.push(moodWord(mood));
  }
  /** The day from which it is this word to the end; 0: never. */
  const from = (word: string) => (words.at(-1) === word ? words.length - [...words].reverse().findIndex((w, i, all) => all[i + 1] !== word) : 0);
  return { words, seen, from };
}

describe('how it goes, day by day (criterion 21)', () => {
  test('the lives lived here add up to what the criteria say', () => {
    const of = (kinds: FeelingKind[]) => livingOf({ ...freshMood(), feelings: kinds.map((kind) => ({ kind })) });
    expect([GROUND, SIMPLE, GOOD, FINEST].map(of)).toEqual([0, 20, 45, 70]);
  });

  test('forty days on the ground, then a bed and simple food: content some four days later', () => {
    const mood = freshMood();
    live(mood, 40, GROUND);
    expect([moodWord(mood), mood.standard, usedTo(mood)]).toEqual(['low', 0, 'little']);
    const after = live(mood, 40, SIMPLE);
    expect(after.from('content')).toBeGreaterThanOrEqual(3);
    expect(after.from('content')).toBeLessThanOrEqual(5);
  });

  test('a simple life from the start: content by day 3, and so it stays', () => {
    const { from } = live(freshMood(), 100, SIMPLE);
    expect(from('content')).toBeGreaterThan(0);
    expect(from('content')).toBeLessThanOrEqual(3);
  });

  test('the finest life from the start: happy by day 2, and so it stays, used to a fine life', () => {
    const mood = freshMood();
    const { from } = live(mood, 100, FINEST);
    expect(from('happy')).toBeGreaterThan(0);
    expect(from('happy')).toBeLessThanOrEqual(2);
    expect([usedTo(mood), zeroOf(mood)]).toEqual(['fine', expect.closeTo(35, 0)]);
  });

  test('one bad night in the finest life: content the next day, and happy again some five days later', () => {
    const mood = freshMood();
    live(mood, 40, FINEST);
    expect(live(mood, 1, ['sleptOnGround', 'wellFed', ...FINE_FOOD]).words).toEqual(['content']);
    const { from, seen } = live(mood, 20, FINEST);
    expect(from('happy')).toBeGreaterThanOrEqual(3);
    expect(from('happy')).toBeLessThanOrEqual(7);
    expect([...seen].sort()).toEqual(['content', 'happy']);
  });

  test('from the finest life to a simple one: neutral, and stays there, used to a simple life after some thirty days', () => {
    const mood = freshMood();
    live(mood, 40, FINEST);
    // The first days pass through content, and never below neutral.
    expect(live(mood, 27, SIMPLE).seen).not.toContain('low');
    expect(usedTo(mood)).toBe('good');
    live(mood, 5, SIMPLE);
    expect(usedTo(mood)).toBe('simple');
    expect(new Set(live(mood, 60, SIMPLE).words)).toEqual(new Set(['neutral']));
  });

  test('dying with the home still standing: never low, and happy again by about day 9', () => {
    const alive = freshMood();
    live(alive, 40, FINEST);
    const mood = moodAfterDeath(alive);
    expect(mood).toEqual({ ...freshMood(), standard: alive.standard, used: alive.used });
    const first = live(mood, 5, GOOD);
    const then = live(mood, 40, FINEST);
    expect([...first.seen, ...then.seen]).not.toContain('low');
    expect(5 + then.from('happy')).toBeGreaterThanOrEqual(7);
    expect(5 + then.from('happy')).toBeLessThanOrEqual(11);
  });
});

describe('what moves it (criteria 1 to 7)', () => {
  test('food, sleep and home count towards it; company, a shared meal, draughts and treats move mood alone', () => {
    const alone = (Object.keys(FEELINGS) as FeelingKind[]).filter((kind) => !('living' in FEELINGS[kind]));
    expect(alone).toEqual(['ill', 'veryIll', 'gravelyIll', 'collapsed', 'rescued', 'helped', 'veryLonely', 'lonely', 'goodTalk', 'wonAtDraughts', 'lostAtDraughts', 'sharedMeal', 'ateRockCandy', 'ateLollipop', 'ateChocolate', 'ateCandyCane', 'sharedTea', 'gaveGift', 'gotGift']);
    const mood = freshMood();
    live(mood, 20, ['goodTalk', 'wonAtDraughts', 'ateBread']);
    expect([moodWord(mood), mood.height > 15, mood.standard > 1, mood.standard < 10]).toEqual(['content', true, true, true]);
  });

  test('it rises only while they are content or happy, never above how they live, and eases sooner while low', () => {
    const at = (level: number, height: number, standard: number, kinds: FeelingKind[], dt = DAY_MS) => {
      const mood: Mood = { ...freshMood(), level, height, standard, feelings: kinds.map((kind) => ({ kind, left: 2 * DAY_MS })) };
      ageFeelings(mood, dt);
      return mood.standard;
    };
    expect(at(2, 14, 0, FINEST)).toBe(0);
    // The more content, the sooner: at 14 half as fast as from 20 on.
    const rise = (level: number, height: number) => at(level, height, 0, FINEST, DAY_MS / 1e4);
    expect(rise(3, 14) / rise(4, 40)).toBeCloseTo(0.5, 2);
    expect(at(4, 40, 0, FINEST)).toBeCloseTo(70 * 0.15);
    expect(at(4, 40, 70, FINEST)).toBe(70);
    expect(at(4, 40, 70, SIMPLE)).toBeCloseTo(70 - 50 * 0.07);
    expect([at(1, -20, 70, SIMPLE), at(0, -40, 70, SIMPLE)]).toEqual([expect.closeTo(70 - 50 * 0.12), expect.closeTo(70 - 50 * 0.12)]);
    // Living badly is living on nothing, not on less.
    expect(at(2, 0, 10, GROUND)).toBeCloseTo(10 * 0.93);
  });

  test('mood covers half the way in a town day, in one step or in many, towards the feelings less the zero point', () => {
    const start = (): Mood => ({ ...freshMood(), standard: 70, feelings: FINEST.map((kind) => ({ kind, left: 2 * DAY_MS })) });
    const [one, many] = [start(), start()];
    ageFeelings(one, DAY_MS);
    for (let i = 0; i < 1000; i++) ageFeelings(many, DAY_MS / 1000);
    expect([one.height, many.height]).toEqual([expect.closeTo(17.5), expect.closeTo(17.5)]);
  });
});

describe('what is told of it (criteria 12 to 16, 18 to 20)', () => {
  const WORDS = USED_TO.map(({ word }) => word);
  test('the four lines, to the player and to a spectator, and after a death', () => {
    expect(WORDS.map(usedToText)).toEqual([
      'You are used to little: small comforts go a long way.',
      'You are used to a simple life.',
      'You are used to a good life: it takes more to please you.',
      'You are used to a fine life: it takes a lot to please you.',
    ]);
    expect(WORDS.map(usedToOfThem)).toEqual([
      'Used to little: small comforts go a long way.',
      'Used to a simple life.',
      'Used to a good life: it takes more to please them.',
      'Used to a fine life: it takes a lot to please them.',
    ]);
    expect(stillUsedToText('simple')).toBe('You are still used to a simple life.');
    const change = (was: UsedTo, state: UsedTo) => gotUsedToText(state, was);
    expect([change('little', 'simple'), change('simple', 'good'), change('good', 'fine'), change('good', 'simple')]).toEqual([
      'You have got used to a simple life.',
      'You have got used to a good life.',
      'You have got used to a fine life.',
      'You have got used to a simpler life.',
    ]);
  });

  test('it changes as the zero point passes 5, 15 and 27, and back 2 lower', () => {
    const at = (used: number, zero: number) => {
      const mood = { ...freshMood(), used, standard: 2 * zero };
      settleUsed(mood);
      return mood.used;
    };
    expect([4.9, 5, 14.9, 15, 26.9, 27].map((zero) => at(0, zero))).toEqual([0, 1, 1, 2, 2, 3]);
    expect([25, 24.9, 13, 12.9, 3, 2.9].map((zero) => at(3, zero))).toEqual([3, 2, 2, 1, 1, 0]);
  });

  const person = (mood: Mood, more: object = {}) => ({ id: 'p:1', mood, energy: { value: 90 }, body: { conditions: [] }, ...more }) as any;
  const tell = (data: EventData, contract: string) => tellEvent(1, { at: 0, data } as any, 'p:1', (id) => ({ playerId: id, name: id }), 0, { bandsOnly: true, contract });

  test('told once as it changes, to them alone, and it wakes nobody', () => {
    const t = coinsTown([person({ ...freshMood(), standard: 29.99, used: 1, level: 4, height: 40, feelings: FINEST.map((kind) => ({ kind, left: DAY_MS })) }), { id: 'p:2' } as any]);
    t.events();
    for (let i = 0; i < 5; i++) t.pass(60_000);
    const told = t.events('usedTo', 'mood');
    expect(told.map(({ to, data }) => [to, data])).toEqual([[['p:1'], { kind: 'usedTo', playerId: 'p:1', state: 'good', was: 'simple' }]]);
    const { data } = told[0];
    expect(tell(data, USED_TO_CONTRACT)).toMatchObject({ kind: 'usedTo', state: 'good', text: 'You have got used to a good life.' });
    expect(baseScore(data, { id: 'p:1', position: { x: 0, y: 0 } }, () => 0, () => undefined).base).toBe(0);
  });

  test('a death leaves it, and says so to a CLI that knows of it', () => {
    const t = coinsTown([person({ ...freshMood(), standard: 60, used: 3, level: 1, height: -20, feelings: [{ kind: 'malnourished' }] }, { body: { conditions: [conditionAt('starvation', 99.99999)] }, hunger: { value: 0, level: 2 } })]);
    t.events();
    t.pass(1000);
    const [{ data }] = t.events('died');
    expect(t.p('p:1').mood).toMatchObject({ feelings: [], level: 2, used: 3, standard: expect.closeTo(60, 1), height: expect.closeTo(0, 1) });
    const end = 'Your needs and your body are those of someone new to the town, and what you felt is behind you.';
    expect(tell(data, USED_TO_CONTRACT).text).toMatch(new RegExp(`${end} You are still used to a fine life: it takes a lot to please you\\.$`));
    expect(tell(data, TITLES_CONTRACT).text).toMatch(new RegExp(`${end}$`));
  });

  test('a mood saved before this is where its feelings had it, and used to nothing (criterion 8)', () => {
    const mood = loadMood({ feelings: SIMPLE.map((kind) => ({ kind, left: 5 })), level: 3 });
    expect(mood).toMatchObject({ height: 20, standard: 0, used: 0 });
    expect(settleWord(mood)).toBeUndefined();
  });
});
