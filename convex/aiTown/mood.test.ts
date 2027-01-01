// Mood as the sum of feelings (town-eno.2): the model, where each feeling comes from, what is told of
// it and to whom, and that nobody faints from hunger. Criteria are the bead's. What `character` and
// `look` show of it, and the host's tools, are in convex/town.test.ts.
import { jest } from '@jest/globals';
import { Game } from './game';
import { EventData, KIND_SINCE, listen, tellEvent } from './eventLog';
import { SerializedPlayer, serializedPlayer } from './player';
import { Stack, stackId } from './stacks';
import { DAY_MS } from './clock';
import { EAT_BREAD_MS } from './foods';
import { SLEEP_SPOTS } from './rest';
import { SHIELDS } from './commitment';
import { baseScore } from './salience';
import { decideWake } from './wake';
import {
  FEELINGS,
  FeelingKind,
  MOOD_WORDS,
  Mood,
  TimedKind,
  ageFeelings,
  feelingText,
  feelingView,
  feelingsView,
  freshMood,
  heading,
  holdFeelings,
  loadMood,
  moodValidator,
  moodValue,
  moodWord,
  settleWord,
  startFeeling,
} from './mood';
import schema from '../schema';
import { accepts } from '../util/accepts.forTests';
import { QUIET_CONVERSATION_END, QUIET_CONVERSATION_NUDGE } from '../constants';
import { memoryDb } from '../util/memoryDb.forTests';
import { FARMING_CONTRACT, FEELINGS_CONTRACT, MOOD_CONTRACT, SERVED_CONTRACTS, SERVER_VERSION, verdictFor } from '../contract';

const MIN = 60_000;
const SIZE = 20;
const BED = { id: 'bed:1', kind: 'bed', cells: [[10, 4], [10, 5]] };
const BUSH = { id: 'bush:1', kind: 'berry bush', cells: [[15, 4]] };
const BY_BED: Cell = [11, 4];
type Cell = [number, number];

// A town saved after every step to an in-memory database, as the engine does. `contracts`: what each
// CLI player's CLI speaks; players without one are built-in.
async function town(players: Array<Partial<SerializedPlayer> & { id: string; at: Cell }>, contracts: Record<string, string>, stacks: Stack[] = []) {
  const { db } = memoryDb();
  const layer = (fill: number) => Array.from({ length: SIZE }, () => Array(SIZE).fill(fill));
  const objects = layer(-1);
  for (const [x, y] of [...BED.cells, ...BUSH.cells]) objects[x][y] = 1;
  const worldMap = { width: SIZE, height: SIZE, tileSetUrl: '', tileSetDimX: 32, tileSetDimY: 32, tileDim: 32, bgTiles: [layer(1)], objectTiles: [objects], animatedSprites: [], things: [BED, BUSH] };
  const keys: Record<string, string> = {};
  for (const [id, contract] of Object.entries(contracts)) {
    keys[id] = await db.insert('characters', { name: id, owner: `${id}@example.com`, contract });
    await db.insert('playerDescriptions', { worldId: 'world', playerId: id, name: id, description: '', character: 'f1' });
  }
  const load = (world: any) =>
    new Game({ _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any, 'world' as any, { world, playerDescriptions: [], agentDescriptions: [], worldMap });
  const game = load({
    nextId: 100,
    conversations: [],
    agents: [],
    stacks,
    players: players.map(({ at: [x, y], ...p }) => ({
      ...(contracts[p.id] ? { human: keys[p.id] } : {}),
      lastInput: 1e12,
      position: { x, y },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      // A copy: the engine runs the meters down in place, and tests share `fine` and `tired`.
      ...structuredClone(p),
    })),
  });
  await db.insert('worlds', { _id: 'world', ...game.world.serialize() });
  let now = 1000;
  const p = (id: string) => game.world.players.get(id as any)!;
  const save = () => Game.saveDiff({ db } as any, 'world' as any, game.takeDiff());
  // Game time passing for players who are kept fed and in company, unless `needs`.
  const pass = async (ms: number, needs = false) => {
    for (let left = ms; left > 0; left -= MIN) {
      if (!needs) for (const id of Object.keys(contracts)) if (p(id) && !p(id).eating) Object.assign(p(id), { hunger: { value: 90, level: 0 }, social: { value: 90, level: 0 } });
      game.beginStep(now);
      game.tick((now += Math.min(left, MIN)));
      await save();
    }
  };
  const input = async (name: any, args: any) => {
    game.beginStep(now);
    game.handleInput(now, name, args);
    await save();
  };
  // Whole events told since the last check, of these kinds.
  const told = async (id: string, kinds = ['ateBread', 'wokeUp', 'mood', 'stoppedEating']): Promise<any[]> => {
    const args = { worldId: 'world' as any, player: keys[id], listener: 'l', follow: false, tell: { bandsOnly: true, contract: contracts[id] } };
    const r = await listen(db as any, args);
    if (r.status !== 'ok') throw new Error(r.status);
    await listen(db as any, { ...args, after: r.upTo, done: true });
    return r.events.filter((e) => kinds.includes(e.kind));
  };
  // Mood caught up with the feelings at once, as it does by itself in some days (town-eno.20).
  const settle = async (id = 'p:1') => {
    p(id).mood!.height = heading(p(id).mood!);
    await pass(1, true);
  };
  const texts = async (id: string) => (await told(id)).map((e) => e.text);
  const word = (id: string) => p(id).mood && moodWord(p(id).mood!);
  await pass(1);
  return { game, db, keys, load, pass, input, told, texts, p, word, settle };
}
const bread = (count: number, x: number, y: number): Stack => ({ id: stackId(x, y), kind: 'bread', count, x, y });
const tired = { energy: { value: 45, level: 1 } };
const eat = async (t: Awaited<ReturnType<typeof town>>, id = 'p:1') => {
  t.p(id).hunger = { value: 40, level: 1 };
  await t.input('eat', { playerId: id, label: 'bread' });
  await t.pass(EAT_BREAD_MS);
};
const sleepOut = async (t: Awaited<ReturnType<typeof town>>, id = 'p:1') => {
  t.p(id).energy = { value: 45, level: 1 };
  await t.input('sleep', { playerId: id });
  const { on } = t.p(id).sleep!;
  await t.pass(((SLEEP_SPOTS[on].fillTo - 45) / 100) * SLEEP_SPOTS[on].fillMs + 1000);
  expect(t.p(id).sleep).toBeUndefined();
  return on;
};

// A mood of these feelings, as fresh as they start, caught up with them, with the word they give from neutral, of someone used to nothing.
const moodOf = (...kinds: FeelingKind[]): Mood => {
  const mood = freshMood();
  mood.feelings = kinds.map((kind) => ({ kind, ...('lastsMs' in FEELINGS[kind] ? { left: (FEELINGS[kind] as { lastsMs: number }).lastsMs } : {}) }));
  mood.height = heading(mood);
  settleWord(mood);
  return mood;
};
const kindsOf = (mood: Mood | undefined) => mood?.feelings.map((f) => f.kind).sort();
const fine = { hunger: { value: 90, level: 0 }, social: { value: 90, level: 0 }, energy: { value: 90, level: 0 } };
const both = { 'p:1': MOOD_CONTRACT, 'p:2': MOOD_CONTRACT };

describe('the table and the sum (criteria 1 to 7, 11, 17)', () => {
  test('the table is the one approved: each kind, its strength, and its time or condition (criteria 1, 4, 11)', () => {
    const rows = Object.entries(FEELINGS).map(([kind, f]) => [kind, f.cause, f.strength, 'while' in f ? f.while : f.lastsMs / DAY_MS]);
    expect(rows).toEqual([
      // -25 before a fire could make up for some of it (town-b4k.12).
      ['sleptOnGround', 'slept on the ground', -20, 1],
      ['malnourished', 'starving', -55, 'starving'],
      ['freezing', 'freezing', -55, 'freezing'],
      ['cold', 'cold', -15, 'cold'],
      // town-0jt.6.
      ['ill', 'ill', -35, 'ill'],
      ['veryIll', 'very ill', -55, 'very ill'],
      ['gravelyIll', 'gravely ill', -80, 'gravely ill'],
      ['collapsed', 'collapsed', -30, 1],
      ['rescued', 'looked after by {with}', 10, 1],
      ['helped', 'helped {with}', 10, 1],
      ['veryLonely', 'very lonely', -25, 'very lonely'],
      ['lonely', 'lonely', -15, 'lonely'],
      ['goodTalk', 'had a good talk', 5, 0.25],
      ['sleptInBed', 'slept in a bed', 10, 1],
      ['sleptByFire', 'slept by a fire', 10, 1],
      // town-eno.27.
      ['plainHome', 'woke in a plain home', 5, 1],
      ['comfortableHome', 'woke in a comfortable home', 10, 1],
      ['fineHome', 'woke in a fine home', 15, 1],
      ['ateBread', 'ate a bread', 10, 1],
      // town-8lk.4.
      ['ateCookedFish', 'ate a cooked fish', 5, 1],
      // town-eno.9.
      ['ateBakedPotato', 'ate a baked potato', 5, 1],
      ['atePumpkinSoup', 'ate a pumpkin soup', 10, 1],
      ['ateFishTacos', 'ate some fish tacos', 10, 1],
      ['ateFishStew', 'ate a fish stew', 10, 1],
      ['ateBlueberryMuffin', 'ate a blueberry muffin', 10, 1],
      ['atePumpkinPie', 'ate a pumpkin pie', 10, 1],
      // town-0jt.7: and no meal more than 10.
      ['ateBeanHotpot', 'ate a bean hotpot', 10, 1],
      ['atePickledCabbage', 'ate some pickled cabbage', 5, 1],
      ['wellFed', 'well fed', 10, 'well fed'],
      // town-7lw.5: one for each opponent.
      ['wonAtDraughts', 'beat {who} at draughts', 5, 1],
      ['lostAtDraughts', 'lost to {who} at draughts', -5, 1],
      // town-eno.25.
      ['sharedMeal', 'shared a meal with {with}', 5, 1],
      // town-3fb.20.
      ['ateRockCandy', 'ate a rock candy', 5, 1],
      ['ateLollipop', 'ate a lollipop', 5, 1],
      ['ateChocolate', 'ate a chocolate', 5, 1],
      ['ateCandyCane', 'ate a candy cane', 5, 1],
      ['sharedTea', 'shared a pot of tea with {with}', 10, 1],
      ['gaveGift', 'gave {with} a gift', 10, 1],
      ['gotGift', 'got a gift from {with}', 10, 1],
    ]);
  });

  const forecast: Array<[string, FeelingKind[], number, string]> = [
    ['nothing', [], 0, 'neutral'],
    ['a talk', ['goodTalk'], 5, 'neutral'],
    ['bread', ['ateBread'], 10, 'neutral'],
    ['a bed', ['sleptInBed'], 10, 'neutral'],
    ['bread and a talk', ['ateBread', 'goodTalk'], 15, 'content'],
    ['a bed and a talk', ['sleptInBed', 'goodTalk'], 15, 'content'],
    ['a bed and bread', ['sleptInBed', 'ateBread'], 20, 'content'],
    ['a cooked fish', ['ateCookedFish'], 5, 'neutral'],
    ['a cooked fish and bread', ['ateCookedFish', 'ateBread'], 15, 'content'],
    ['a bed, bread and a talk', ['sleptInBed', 'ateBread', 'goodTalk'], 25, 'content'],
    ['lonely', ['lonely'], -15, 'low'],
    ['very lonely', ['veryLonely'], -25, 'low'],
    ['the ground', ['sleptOnGround'], -20, 'low'],
    ['the ground by a fire', ['sleptOnGround', 'sleptByFire'], -10, 'neutral'],
    ['a bed by a fire', ['sleptInBed', 'sleptByFire'], 20, 'content'],
    ['starving', ['malnourished'], -55, 'miserable'],
    ['the ground and bread', ['sleptOnGround', 'ateBread'], -10, 'neutral'],
    ['the ground and a talk', ['sleptOnGround', 'goodTalk'], -15, 'low'],
    ['the ground, bread and a talk', ['sleptOnGround', 'ateBread', 'goodTalk'], -5, 'neutral'],
    ['the ground and lonely', ['sleptOnGround', 'lonely'], -35, 'miserable'],
    ['the ground and starving', ['sleptOnGround', 'malnourished'], -75, 'miserable'],
    ['the ground, starving and very lonely', ['sleptOnGround', 'malnourished', 'veryLonely'], -100, 'miserable'],
  ];
  test.each(forecast)('%s: %j is %i, %s (criterion 5)', (_name, kinds, value, word) => {
    const mood = moodOf(...kinds);
    expect([moodValue(mood), moodWord(mood)]).toEqual([value, word]);
  });

  test('happy takes several lifts at once: no one of them, nor all there were before the foods, is enough (town-eno.9)', () => {
    expect(Math.max(...Object.values(FEELINGS).map((f) => f.strength))).toBe(15);
    expect(moodValue(moodOf('goodTalk', 'sleptInBed', 'ateBread', 'ateCookedFish'))).toBe(30);
    expect(moodValue(moodOf('atePumpkinPie', 'ateFishStew', 'ateBlueberryMuffin'))).toBe(30);
    expect(MOOD_WORDS).toEqual(['miserable', 'low', 'neutral', 'content', 'happy']);
  });

  test('the word changes at 15 and 35 either side of neutral, and back only at 8 and 28 (criterion 5)', () => {
    const at = (level: number, value: number) => {
      const mood: Mood = { ...freshMood(), height: value, level };
      settleWord(mood);
      return mood.level;
    };
    expect([-35, -34, -15, -14, 0, 14, 15, 34, 35].map((v) => at(2, v))).toEqual([0, 1, 1, 2, 2, 2, 3, 3, 4]);
    expect([-29, -28, -9, -8].map((v) => at(0, v))).toEqual([0, 1, 1, 2]);
    expect([-9, -8].map((v) => at(1, v))).toEqual([1, 2]);
    expect([29, 28, 9, 8].map((v) => at(4, v))).toEqual([4, 3, 3, 2]);
    expect([9, 8].map((v) => at(3, v))).toEqual([3, 2]);
  });

  test('a feeling keeps its full strength for its whole time and ends in one step (criterion 2)', () => {
    const mood = moodOf('sleptOnGround');
    ageFeelings(mood, DAY_MS - 1);
    expect([moodValue(mood), mood.feelings]).toEqual([-20, [{ kind: 'sleptOnGround', left: 1 }]]);
    ageFeelings(mood, 1);
    expect([moodValue(mood), mood.feelings]).toEqual([0, []]);
  });

  test('the same thing again starts its time afresh and does not add up (criterion 3)', () => {
    const mood = moodOf('ateBread');
    ageFeelings(mood, DAY_MS / 8);
    startFeeling(mood, 'ateBread');
    expect(mood.feelings).toEqual([{ kind: 'ateBread', left: DAY_MS }]);
    expect(moodValue(mood)).toBe(10);
  });

  test('different kinds stand side by side, each for its own time (criterion 7)', () => {
    const mood = moodOf('sleptOnGround', 'goodTalk');
    ageFeelings(mood, DAY_MS / 4);
    expect(mood.feelings).toEqual([{ kind: 'sleptOnGround', left: (DAY_MS * 3) / 4 }]);
  });

  test('a held feeling lasts exactly as long as its condition, and never by time (criterion 17)', () => {
    const mood = freshMood();
    const level = (hunger: number, social: number) => holdFeelings(mood, { hunger: { value: 50, level: hunger }, social: { value: 50, level: social } });
    level(1, 0);
    expect(kindsOf(mood)).toEqual([]);
    level(2, 1);
    level(2, 1);
    ageFeelings(mood, 10 * DAY_MS);
    expect(mood.feelings).toEqual([{ kind: 'malnourished' }, { kind: 'lonely' }]);
    level(2, 2);
    expect(kindsOf(mood)).toEqual(['malnourished', 'veryLonely']);
    level(1, 0);
    expect(kindsOf(mood)).toEqual([]);
  });
});

describe('what happens in town, and how it is told (criteria 6, 9, 11, 12, 18)', () => {
  test('eating a bread: the event of the meal says so, and the word follows only if it changes', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: moodOf('sleptInBed') }], { 'p:1': MOOD_CONTRACT }, [bread(5, 3, 4)]);
    await eat(t);
    await t.settle();
    const events = await t.told('p:1');
    expect(events).toMatchObject([
      { kind: 'ateBread', reason: 'full', text: 'You ate a bread, and you are full. The bread lifted your spirits.', moodText: 'The bread lifted your spirits.' },
      { kind: 'mood', state: 'content', text: 'You feel content.' },
    ]);
    expect(Object.keys(events[1]).sort()).toEqual(['at', 'kind', 'seq', 'state', 'text', 'wakes']);
    // Again, while it lasts: the word is the same.
    await t.pass(MIN);
    await eat(t);
    // It wears (town-eno.3), and the feeling that lasts goes on as it was; this CLI is told of the meal alone.
    expect(await t.texts('p:1')).toEqual(['You ate a bread, and you are full.']);
    expect(t.p('p:1').mood!.feelings).toContainEqual({ kind: 'ateBread', left: DAY_MS - MIN - EAT_BREAD_MS - 1 });
    expect(kindsOf(t.p('p:1').mood)).toEqual(['ateBread', 'sleptInBed']);
  });

  test('a bread cut short leaves nothing, and neither do berries', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood() }, { id: 'p:2', at: [15, 5], mood: freshMood() }], both, [bread(1, 3, 4)]);
    t.p('p:1').hunger = { value: 40, level: 1 };
    await t.input('eat', { playerId: 'p:1', label: 'bread' });
    await t.pass(EAT_BREAD_MS - 1000);
    await t.input('moveTo', { playerId: 'p:1', destination: null });
    const [event, ...more] = await t.told('p:1');
    expect(event.text).toBe("You didn't finish the bread, and it is untouched. You stopped.");
    expect([event.moodText, more]).toEqual([undefined, []]);
    t.p('p:2').hunger = { value: 40, level: 1 };
    await t.input('eat', { playerId: 'p:2', thingId: 'bush:1' });
    await t.pass(MIN);
    expect((await t.told('p:2')).map((e) => [e.kind, e.moodText])).toEqual([['stoppedEating', undefined]]);
    expect([t.p('p:1').mood, t.p('p:2').mood]).toEqual([freshMood(), freshMood()]);
  });

  test('waking after a full sleep in a bed or on the ground: the event of the waking says so', async () => {
    const t = await town([{ id: 'p:1', at: BY_BED, mood: freshMood(), ...tired }, { id: 'p:2', at: [3, 3], mood: freshMood(), ...tired }], both);
    expect(await sleepOut(t)).toBe('bed');
    expect((await t.texts('p:1')).map((x) => x.replace(/It is \w+\./, 'It is morning.'))).toEqual(['You wake up rested. It is morning. Sleeping in a bed has lifted your spirits.']);
    expect(kindsOf(t.p('p:1').mood)).toEqual(['sleptInBed']);
    expect(await sleepOut(t, 'p:2')).toBe('ground');
    await t.settle('p:2');
    expect((await t.texts('p:2')).map((x) => x.replace(/It is \w+\./, 'It is morning.'))).toEqual([
      'You wake up, only half rested due to sleeping on the ground. It is morning. Sleeping on the ground has lowered your spirits.',
      'You feel low.',
    ]);
    expect(kindsOf(t.p('p:2').mood)).toEqual(['sleptOnGround']);
  });

  test('a sleep not slept out leaves nothing: up by choice, or woken by hunger', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood(), ...tired }], { 'p:1': MOOD_CONTRACT });
    await t.input('sleep', { playerId: 'p:1' });
    await t.pass(MIN);
    await t.input('moveTo', { playerId: 'p:1', destination: null });
    expect(t.p('p:1').sleep).toBeUndefined();
    await t.input('sleep', { playerId: 'p:1' });
    t.p('p:1').hunger = { value: 25.2, level: 1 };
    await t.pass(MIN, true);
    expect(t.p('p:1').sleep).toBeUndefined();
    // Woken because they are starving: that they feel, but not the sleep.
    await t.settle();
    expect(kindsOf(t.p('p:1').mood)).toEqual(['malnourished']);
    expect(await t.texts('p:1')).toEqual(['Hunger wakes you: you are starving. It is morning.', 'You feel miserable.']);
  });

  test('the feeling holds until it ends, and the word follows in its time, told once (criteria 2, 6; town-eno.20, criterion 7)', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: moodOf('sleptOnGround') }, { id: 'p:2', at: [6, 3], mood: freshMood() }], both);
    await t.pass(DAY_MS - 1000);
    expect([t.word('p:1'), moodValue(t.p('p:1').mood!)]).toEqual(['low', -20]);
    expect(await t.texts('p:1')).toEqual([]);
    await t.pass(1000);
    expect([t.word('p:1'), moodValue(t.p('p:1').mood!), await t.texts('p:1')]).toEqual(['low', 0, []]);
    // From -20 to -8, halfway in a day.
    await t.pass(1.25 * DAY_MS);
    expect(await t.texts('p:1')).toEqual([]);
    await t.pass(0.1 * DAY_MS);
    expect(await t.texts('p:1')).toEqual(['You feel neutral.']);
    await t.pass(DAY_MS / 2);
    expect([await t.texts('p:1'), await t.texts('p:2')]).toEqual([[], []]);
  });

  test('malnourished is held from starving until they have eaten their way out of it (criterion 18)', async () => {
    const t = await town([{ id: 'p:1', at: [15, 5], mood: freshMood(), ...fine }], { 'p:1': MOOD_CONTRACT });
    t.p('p:1').hunger = { value: 26, level: 1 };
    await t.pass(MIN, true);
    await t.settle();
    expect([kindsOf(t.p('p:1').mood), t.word('p:1')]).toEqual([['malnourished'], 'miserable']);
    t.p('p:1').hunger!.value = 33;
    await t.pass(1, true);
    expect(kindsOf(t.p('p:1').mood)).toEqual(['malnourished']);
    await t.input('eat', { playerId: 'p:1', thingId: 'bush:1' });
    await t.pass(10_000, true);
    expect(kindsOf(t.p('p:1').mood)).toEqual([]);
    await t.settle();
    expect(await t.told('p:1', ['mood'])).toMatchObject([{ text: 'You feel miserable.' }, { text: 'You feel neutral.' }]);
  });

  test('time stands still while the town is stopped (criterion 9)', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: moodOf('sleptOnGround') }], { 'p:1': MOOD_CONTRACT });
    const before = structuredClone(t.p('p:1').mood);
    const later = t.load(t.game.world.serialize());
    later.tick(5 * DAY_MS);
    expect(later.world.players.get('p:1' as any)!.mood).toEqual(before);
  });

  test('only a change downward wakes a player who is waiting (criterion 12)', async () => {
    const data = (was: string, state: string) => ({ kind: 'mood', playerId: 'p:1', was, state }) as EventData;
    const wakes = (d: EventData) => {
      const { base } = baseScore(d, { id: 'p:1', position: { x: 0, y: 0 } }, () => 0, () => undefined);
      return decideWake({ items: [{ told: {} as any, data: d, base, novelty: 1 }], shield: SHIELDS.waiting, lastWake: 0, now: 1 });
    };
    expect(wakes(data('neutral', 'low'))).toEqual(['salient']);
    expect(wakes(data('low', 'miserable'))).toEqual(['salient']);
    expect(wakes(data('happy', 'content'))).toEqual(['salient']);
    expect(wakes(data('low', 'neutral'))).toEqual([]);
    expect(wakes(data('neutral', 'content'))).toEqual([]);
    // And so for a CLI that listens without observing: a drop ends for one, a lift for the other.
    const ending = (kind: TimedKind): Mood => ({ ...moodOf(kind), feelings: [{ kind, left: MIN }] });
    const lifted = moodOf('sleptInBed', 'goodTalk');
    lifted.feelings = lifted.feelings.map((f) => ({ ...f, left: MIN }));
    const t = await town([{ id: 'p:1', at: [3, 3], mood: ending('sleptOnGround') }, { id: 'p:2', at: [6, 3], mood: lifted }], both);
    await t.pass(2 * MIN);
    await t.settle('p:1');
    await t.settle('p:2');
    expect((await t.told('p:1')).map((e) => [e.state, e.wakes])).toEqual([['neutral', false]]);
    expect((await t.told('p:2')).map((e) => [e.state, e.wakes])).toEqual([['neutral', true]]);
  });

  test('only the three sentences of before, none for the other feelings, and none names a remedy (criterion 12)', () => {
    const tell = (data: object) =>
      tellEvent(1, { at: 0, data } as any, 'p:1', (id) => ({ playerId: id, name: id }), 0, { bandsOnly: true, contract: MOOD_CONTRACT });
    expect(MOOD_WORDS.map((state) => tell({ kind: 'mood', playerId: 'p:1', state, was: 'neutral' }).text)).toEqual(MOOD_WORDS.map((w) => `You feel ${w}.`));
    expect(Object.entries(FEELINGS).flatMap(([kind, f]) => ('told' in f ? [[kind, f.told]] : []))).toEqual([
      ['sleptOnGround', 'Sleeping on the ground has lowered your spirits.'],
      ['sleptInBed', 'Sleeping in a bed has lifted your spirits.'],
      ['ateBread', 'The bread lifted your spirits.'],
    ]);
    // An event the probe logged, read only now, is told as it was then.
    expect(tell({ kind: 'ateBread', playerId: 'p:1', reason: 'full', state: 'fine', mood: 'bread' }).moodText).toBe('The bread lifted your spirits.');
  });
});

describe('company (criteria 22 to 24)', () => {
  // Two or more players talking, standing together.
  const talking = async (ids: string[], contracts: Record<string, string> = Object.fromEntries(ids.map((id) => [id, MOOD_CONTRACT]))) => {
    const t = await town(ids.map((id, i) => ({ id, at: [3 + i, 8] as Cell, ...fine, ...(contracts[id] ? { mood: freshMood() } : {}) })), contracts);
    await t.input('startConversation', { playerId: 'p:1', invitee: 'p:2' });
    const conversationId = [...t.game.world.conversations.keys()][0];
    await t.input('acceptInvite', { playerId: 'p:2', conversationId });
    for (let i = 0; i < 3; i++) await t.pass(500);
    expect(t.game.world.activeConversation('p:1' as any)?.state()?.state).toBe('talking');
    const say = (playerId: string) => t.input('finishSendingMessage', { playerId, conversationId, timestamp: t.game.lastTick! });
    const leave = (playerId: string) => t.input('leaveConversation', { playerId, conversationId });
    const feelings = (id: string) => kindsOf(t.p(id).mood);
    return { ...t, conversationId, say, leave, feelings };
  };

  test('lonely, then very lonely in its place, each until company has lifted them out of it; both are told as ever (criteria 22, 24)', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood(), ...fine }], { 'p:1': MOOD_CONTRACT });
    const at = async (value: number) => {
      t.p('p:1').social!.value = value;
      t.p('p:1').hunger = { value: 90, level: 0 };
      await t.pass(MIN, true);
      return kindsOf(t.p('p:1').mood);
    };
    expect(await at(51)).toEqual(['lonely']);
    await t.settle();
    expect(await at(26)).toEqual(['veryLonely']);
    expect((await t.told('p:1', ['social', 'mood'])).map((e) => [e.kind, e.state])).toEqual([['social', 'lonely'], ['mood', 'low'], ['social', 'very lonely']]);
    // Company fills the measure as before: better only at 35, and at 60.
    const { creditMessage } = await import('./social');
    const heard = async (value: number) => {
      t.p('p:1').social!.value = value;
      creditMessage(t.p('p:1').social!);
      await t.pass(1, true);
      return kindsOf(t.p('p:1').mood);
    };
    expect(await heard(26)).toEqual(['veryLonely']);
    expect(await heard(30)).toEqual(['lonely']);
    expect(await heard(45)).toEqual(['lonely']);
    expect(await heard(55)).toEqual([]);
  });

  test('a good talk starts for each as the conversation is over for them, and has no sentence of its own (criterion 23)', async () => {
    const t = await talking(['p:1', 'p:2']);
    await t.say('p:1');
    expect([t.feelings('p:1'), t.feelings('p:2')]).toEqual([[], []]);
    await t.leave('p:1');
    expect([t.feelings('p:1'), t.feelings('p:2')]).toEqual([['goodTalk'], []]);
    await t.leave('p:2');
    expect([t.feelings('p:1'), t.feelings('p:2')]).toEqual([['goodTalk'], ['goodTalk']]);
    await t.pass(1000);
    expect([await t.texts('p:1'), await t.texts('p:2')]).toEqual([[], []]);
    // More talk starts its time afresh.
    await t.pass(DAY_MS / 8);
    await t.input('startConversation', { playerId: 'p:1', invitee: 'p:2' });
    const conversationId = [...t.game.world.conversations.keys()][0];
    await t.input('acceptInvite', { playerId: 'p:2', conversationId });
    for (let i = 0; i < 6; i++) await t.pass(500);
    await t.input('finishSendingMessage', { playerId: 'p:2', conversationId, timestamp: t.game.lastTick! });
    await t.input('leaveConversation', { playerId: 'p:1', conversationId });
    expect(t.p('p:1').mood!.feelings).toEqual([{ kind: 'goodTalk', left: DAY_MS / 4 }]);
  });

  test('ended by quiet, by sleep or by the other leaving town, it was still a talk; one where nobody spoke was not', async () => {
    const QUIET = QUIET_CONVERSATION_NUDGE + QUIET_CONVERSATION_END;
    const quiet = await talking(['p:1', 'p:2']);
    await quiet.say('p:1');
    await quiet.pass(QUIET + MIN);
    expect(quiet.game.world.conversations.size).toBe(0);
    expect([quiet.feelings('p:1'), quiet.feelings('p:2')]).toEqual([['goodTalk'], ['goodTalk']]);

    const silent = await talking(['p:1', 'p:2']);
    await silent.pass(QUIET + MIN);
    expect(silent.game.world.conversations.size).toBe(0);
    expect([silent.feelings('p:1'), silent.feelings('p:2')]).toEqual([[], []]);

    const asleep = await talking(['p:1', 'p:2']);
    await asleep.say('p:1');
    asleep.p('p:1').energy = { value: 0.001, level: 2 };
    await asleep.pass(1000);
    expect([asleep.feelings('p:1'), asleep.feelings('p:2')]).toEqual([['goodTalk'], ['goodTalk']]);

    const gone = await talking(['p:1', 'p:2']);
    await gone.say('p:1');
    await gone.input('leave', { playerId: 'p:1' });
    expect(gone.feelings('p:2')).toEqual(['goodTalk']);
  });

  test('an invite declined, withdrawn or never answered, or given up on the way over, is no talk', async () => {
    const t = await town([{ id: 'p:1', at: [3, 8], mood: freshMood(), ...fine }, { id: 'p:2', at: [17, 17], mood: freshMood(), ...fine }], both);
    const invite = async () => {
      await t.input('startConversation', { playerId: 'p:1', invitee: 'p:2' });
      return [...t.game.world.conversations.keys()][0];
    };
    await t.input('rejectInvite', { playerId: 'p:2', conversationId: await invite() });
    await t.input('leaveConversation', { playerId: 'p:1', conversationId: await invite() });
    const accepted = await invite();
    await t.input('acceptInvite', { playerId: 'p:2', conversationId: accepted });
    await t.input('leaveConversation', { playerId: 'p:1', conversationId: accepted });
    await invite();
    await t.pass(5 * MIN);
    expect(t.game.world.conversations.size).toBe(0);
    expect([t.p('p:1').mood, t.p('p:2').mood]).toEqual([freshMood(), freshMood()]);
  });

  test('one who leaves a group that goes on had their talk; the others have theirs when it ends for them', async () => {
    const t = await talking(['p:1', 'p:2', 'p:3']);
    await t.say('p:1');
    await t.input('inviteToGroup', { playerId: 'p:1', conversationId: t.conversationId, invitee: 'p:3' });
    await t.input('answerGroupInvite', { playerId: 'p:3', conversationId: t.conversationId, accept: true });
    for (let i = 0; i < 20; i++) await t.pass(500);
    expect(t.game.world.activeConversation('p:3' as any)?.participants.size).toBe(3);
    // The newcomer goes before anyone speaks again: no talk of theirs.
    await t.leave('p:3');
    expect([t.feelings('p:1'), t.feelings('p:2'), t.feelings('p:3')]).toEqual([[], [], []]);
    await t.leave('p:2');
    expect([t.feelings('p:1'), t.feelings('p:2')]).toEqual([[], ['goodTalk']]);
  });

  test('talking with a built-in character counts for the player, and leaves the character none (criterion 14)', async () => {
    const t = await talking(['p:1', 'p:2'], { 'p:1': MOOD_CONTRACT });
    await t.say('p:2');
    await t.leave('p:1');
    await t.leave('p:2');
    await t.pass(1000);
    expect([t.feelings('p:1'), t.p('p:2').mood]).toEqual([['goodTalk'], undefined]);
  });
});

describe('kept, and carried over from the probe (criteria 8 to 10, 12 to 14)', () => {
  test('saved with the character with the time left, and there when they next join (criterion 10)', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: moodOf('sleptOnGround') }, { id: 'p:2', at: [6, 3] }], both);
    await t.pass(DAY_MS / 4);
    await t.input('leave', { playerId: 'p:1' });
    const { mood } = await t.db.get(t.keys['p:1']);
    expect(mood).toEqual({ feelings: [{ kind: 'sleptOnGround', left: (DAY_MS * 3) / 4 }], level: 1, height: -20, standard: 0, used: 0 });
    const join = async (who: string, extra: object) => {
      await t.input('join', { name: who, character: 'f1', description: '', tokenIdentifier: who, ...extra });
      return [...t.game.world.players.values()].find((q) => q.human === who)!.mood;
    };
    expect(await join('back', { moods: true, mood })).toEqual(mood);
    expect(await join('new', { moods: true })).toEqual(freshMood());
    expect(await join('old', {})).toBeUndefined();
    // In the town already when their CLI turns out to know of it: once, and never over what they have.
    await t.input('startMood', { playerId: 'p:2', mood });
    await t.input('startMood', { playerId: 'p:2' });
    expect(t.p('p:2').mood).toEqual(mood);
  });

  test('a mood from the probe loads as neutral with no feelings, in a running world, on joining and on learning of it (criterion 13)', async () => {
    const old = { value: 20, level: 1 };
    const t = await town([{ id: 'p:1', at: [3, 3], mood: old }, { id: 'p:2', at: [6, 3] }], both);
    await t.input('startMood', { playerId: 'p:2', mood: { value: 90 } });
    await t.input('join', { name: 'back', character: 'f1', description: '', tokenIdentifier: 'back', moods: true, mood: old });
    const back = [...t.game.world.players.values()].find((q) => q.human === 'back')!;
    expect([t.p('p:1').mood, t.p('p:2').mood, back.mood]).toEqual([freshMood(), freshMood(), freshMood()]);
    await t.pass(MIN);
    expect(await t.texts('p:1')).toEqual([]);
    expect(moodWord(old)).toBe('neutral');
  });

  test('every place a mood is saved takes both shapes, so a saved world loads (criterion 13)', () => {
    const shapes = [{ value: 20 }, { value: 20, level: 1 }, freshMood(), moodOf('sleptOnGround', 'lonely')];
    const { characters, archivedPlayers, worlds } = schema.tables as any;
    const places = [moodValidator, serializedPlayer.mood, characters.validator.fields.mood, archivedPlayers.validator.fields.mood, worlds.validator.fields.players.element.fields.mood];
    for (const place of places) expect(shapes.map((shape) => accepts(place, shape))).toEqual([true, true, true, true]);
    expect(accepts(moodValidator, { feelings: 'none', level: 2 })).toBe(false);
  });

  test('a kind no longer in the table is dropped on loading, and a time missing starts whole', () => {
    expect(loadMood({ feelings: [{ kind: 'sawGhost', left: 5 }, { kind: 'ateBread' }, { kind: 'lonely', left: 5 }], level: 1 })).toEqual({
      feelings: [{ kind: 'ateBread', left: DAY_MS }, { kind: 'lonely' }],
      level: 1,
      // One from before mood was gradual: where its feelings had it, so nobody's jumped as that went live (town-eno.20).
      height: -5,
      standard: 0,
      used: 0,
    });
  });

  test('it changes nothing of their needs or their pace on foot while they are awake (criterion 8; what it changes is in workSpeed.test.ts)', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: moodOf('sleptOnGround', 'malnourished'), ...tired }, { id: 'p:2', at: [6, 3], mood: moodOf('sleptInBed', 'ateBread', 'goodTalk'), ...tired }], both);
    await t.pass(10 * MIN, true);
    const rest = (id: string) => {
      const { hunger, energy, speed } = t.p(id).serialize();
      return { hunger, energy, speed };
    };
    expect(rest('p:1')).toEqual(rest('p:2'));
  });

  test('a player on the contract before it is told exactly what they were, even with a mood; a built-in character never has one (criterion 14)', async () => {
    const t = await town(
      [{ id: 'p:1', at: [3, 3], mood: freshMood() }, { id: 'p:2', at: [6, 3] }, { id: 'p:9', at: [9, 9] }],
      { 'p:1': FARMING_CONTRACT, 'p:2': FARMING_CONTRACT },
      [bread(5, 3, 4), bread(5, 6, 4)],
    );
    for (const id of ['p:1', 'p:2']) {
      t.game.world.clock.time = 0; // the same time of day for both
      await eat(t, id);
      await sleepOut(t, id);
    }
    const told = async (id: string) => (await t.told(id)).map(({ seq: _seq, at: _at, ...e }) => e);
    const [with_, without] = [await told('p:1'), await told('p:2')];
    expect(with_).toEqual(without);
    expect(with_.map((e) => e.text)).toEqual(['You ate a bread, and you are full.', 'You wake up, only half rested due to sleeping on the ground. It is morning.']);
    expect(KIND_SINCE.mood).toBe(MOOD_CONTRACT);
    await t.input('startMood', { playerId: 'p:9' });
    expect([t.p('p:2').mood, t.p('p:9').mood]).toEqual([undefined, undefined]);
  });

  test('its contract is still served, on the line of the newest (criterion 16; town-eno.5 criterion 17)', () => {
    expect(verdictFor(MOOD_CONTRACT)).toEqual({ compatible: true });
    expect(MOOD_CONTRACT).toBe('0.4.6');
    expect([SERVED_CONTRACTS, FEELINGS_CONTRACT, SERVER_VERSION]).toEqual([['0.4.38', '0.3.0', '0.2.1'], '0.4.7', '0.50.0']);
  });
});

describe('no fainting from hunger (criteria 19 to 21)', () => {
  test('at the bottom of hunger they stay up and starving, and can walk, talk and work, on any contract', async () => {
    const contracts = { 'p:1': MOOD_CONTRACT, 'p:2': FARMING_CONTRACT };
    const t = await town([{ id: 'p:1', at: [3, 8], mood: freshMood(), ...fine }, { id: 'p:2', at: [4, 8], ...fine }], contracts);
    for (const id of ['p:1', 'p:2']) t.p(id).hunger = { value: 30, level: 1 };
    await t.pass(20 * MIN, true);
    const every = ['hunger', 'fainted', 'woke', 'ended'];
    for (const id of ['p:1', 'p:2']) {
      expect(t.p(id).hunger).toEqual({ value: 0, level: 2 });
      expect(t.p(id).outCold).toBeUndefined();
      expect((await t.told(id, every)).map((e) => [e.kind, e.state])).toEqual([['hunger', 'starving']]);
    }
    await t.input('till', { playerId: 'p:1', x: 3, y: 8 });
    await t.pass(MIN, true);
    expect((await t.told('p:1', ['tilled'])).map((e) => e.reason)).toEqual(['done']);
    await t.input('moveTo', { playerId: 'p:1', destination: { x: 3, y: 10 } });
    for (let i = 0; i < 600 && t.p('p:1').pathfinding; i++) await t.pass(16, true);
    expect(t.p('p:1').position).toEqual({ x: 3, y: 10 });
    await t.input('startConversation', { playerId: 'p:1', invitee: 'p:2' });
    await t.input('acceptInvite', { playerId: 'p:2', conversationId: [...t.game.world.conversations.keys()][0] });
    for (let i = 0; i < 300 && t.game.world.activeConversation('p:1' as any)?.state()?.state !== 'talking'; i++) await t.pass(16, true);
    await t.pass(1000, true);
    expect(t.game.world.activeConversation('p:1' as any)?.state()?.state).toBe('talking');
    expect(await t.told('p:2', ['ended', 'fainted'])).toEqual([]);
  });

  test('someone saved as fainted gets up at the first step, still starving, and is told; so on joining (criterion 20)', async () => {
    const fainted = { value: 0, level: 2, faintedFor: 90_000 };
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood() }], { 'p:1': MOOD_CONTRACT });
    // The world as saved with them down, loaded by the new version.
    const world = t.game.world.serialize();
    const later = t.load({ ...world, players: world.players.map((p) => ({ ...p, hunger: fainted })) });
    later.tick(1);
    expect(later.world.players.get('p:1' as any)).toMatchObject({ hunger: { value: 30, level: 2 }, fainted: false });
    t.p('p:1').hunger = fainted;
    await t.pass(1, true);
    expect(t.p('p:1').hunger).toEqual({ value: expect.closeTo(30), level: 2 });
    expect(t.p('p:1').outCold).toBeUndefined();
    await t.input('moveTo', { playerId: 'p:1', destination: { x: 3, y: 5 } });
    expect((await t.told('p:1', ['woke', 'fainted'])).map((e) => [e.kind, e.state])).toEqual([['woke', 'starving']]);
    await t.input('join', { name: 'back', character: 'f1', description: '', tokenIdentifier: 'back', hunger: fainted });
    await t.pass(1, true);
    expect([...t.game.world.players.values()].find((q) => q.human === 'back')!.fainted).toBe(false);
  });

  test('falling asleep from exhaustion is as it was (criterion 21)', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood(), ...fine, energy: { value: 0.01, level: 2 } }], { 'p:1': MOOD_CONTRACT });
    await t.pass(MIN);
    expect(t.p('p:1').sleep).toMatchObject({ on: 'ground', collapsed: true });
    expect((await t.told('p:1', ['fellAsleep'])).map((e) => e.text)).toEqual(['You are exhausted and fall asleep where you stand.']);
  });
});

describe('what a player is told of their feelings (town-eno.5)', () => {
  const KINDS = Object.keys(FEELINGS) as FeelingKind[];
  const knows = { 'p:1': FEELINGS_CONTRACT, 'p:2': FEELINGS_CONTRACT };
  const EVERY = ['ateBread', 'wokeUp', 'ended', 'partnerLeft', 'memberLeft', 'hunger', 'social', 'feeling', 'mood'];
  type Town = Awaited<ReturnType<typeof town>>;
  // [kind, feelingText, text] of all that touches feelings, since last asked.
  const news = async (t: Town, id: string) => (await t.told(id, EVERY)).map((e) => [e.kind, e.feelingText, e.text]);
  const ending = (...kinds: TimedKind[]): Mood => {
    const mood = moodOf(...kinds);
    return { ...mood, feelings: mood.feelings.map((f) => ({ ...f, left: MIN })) };
  };
  const talk = async (contract: string, ids = ['p:1', 'p:2']) => {
    const t = await town(ids.map((id, i) => ({ id, at: [3 + i, 8] as Cell, mood: freshMood(), ...fine })), Object.fromEntries(ids.map((id) => [id, contract])));
    await t.input('startConversation', { playerId: 'p:1', invitee: 'p:2' });
    const conversationId = [...t.game.world.conversations.keys()][0];
    await t.input('acceptInvite', { playerId: 'p:2', conversationId });
    for (let i = 0; i < 3; i++) await t.pass(500);
    const say = (playerId: string) => t.input('finishSendingMessage', { playerId, conversationId, timestamp: t.game.lastTick! });
    const leave = (playerId: string) => t.input('leaveConversation', { playerId, conversationId });
    await say('p:1');
    return { ...t, conversationId, say, leave };
  };

  test('each of them in words: cause, effect, how long, and the whole (criteria 1 to 4, 6)', () => {
    // Those of the other foods are worded as these are (town-eno.9).
    const worded = KINDS.filter((kind) => !['ateBakedPotato', 'atePumpkinSoup', 'ateFishTacos', 'ateFishStew', 'ateBlueberryMuffin', 'atePumpkinPie', 'ateBeanHotpot', 'atePickledCabbage', 'ateRockCandy', 'ateLollipop', 'ateChocolate', 'ateCandyCane', 'sharedTea', 'gaveGift', 'gotGift'].includes(kind));
    expect(worded.map((kind) => feelingView({ kind, who: { key: 'c:2', name: 'Sorrel' }, with: ['Clover', 'Rowan'] }))).toEqual([
      { id: 'sleptOnGround', cause: 'slept on the ground', effect: 'lowers your mood somewhat', lasts: 'for about a day', text: 'Slept on the ground: lowers your mood somewhat, for about a day.' },
      { id: 'malnourished', cause: 'starving', effect: 'lowers your mood a lot', lasts: 'while you are starving', text: 'Starving: lowers your mood a lot, while you are starving.' },
      { id: 'freezing', cause: 'freezing', effect: 'lowers your mood a lot', lasts: 'while you are freezing', text: 'Freezing: lowers your mood a lot, while you are freezing.' },
      { id: 'cold', cause: 'cold', effect: 'lowers your mood somewhat', lasts: 'while you are cold', text: 'Cold: lowers your mood somewhat, while you are cold.' },
      { id: 'ill', cause: 'ill', effect: 'lowers your mood a lot', lasts: 'while you are ill', text: 'Ill: lowers your mood a lot, while you are ill.' },
      { id: 'veryIll', cause: 'very ill', effect: 'lowers your mood a lot', lasts: 'while you are very ill', text: 'Very ill: lowers your mood a lot, while you are very ill.' },
      { id: 'gravelyIll', cause: 'gravely ill', effect: 'lowers your mood a lot', lasts: 'while you are gravely ill', text: 'Gravely ill: lowers your mood a lot, while you are gravely ill.' },
      { id: 'collapsed', cause: 'collapsed', effect: 'lowers your mood a lot', lasts: 'for about a day', text: 'Collapsed: lowers your mood a lot, for about a day.' },
      { id: 'rescued', cause: 'looked after by Clover and Rowan', effect: 'lifts your mood somewhat', lasts: 'for about a day', text: 'Looked after by Clover and Rowan: lifts your mood somewhat, for about a day.' },
      { id: 'helped', cause: 'helped Clover and Rowan', effect: 'lifts your mood somewhat', lasts: 'for about a day', text: 'Helped Clover and Rowan: lifts your mood somewhat, for about a day.' },
      { id: 'veryLonely', cause: 'very lonely', effect: 'lowers your mood a lot', lasts: 'while you are very lonely', text: 'Very lonely: lowers your mood a lot, while you are very lonely.' },
      { id: 'lonely', cause: 'lonely', effect: 'lowers your mood somewhat', lasts: 'while you are lonely', text: 'Lonely: lowers your mood somewhat, while you are lonely.' },
      { id: 'goodTalk', cause: 'had a good talk', effect: 'lifts your mood a little', lasts: 'for a few hours', text: 'Had a good talk: lifts your mood a little, for a few hours.' },
      { id: 'sleptInBed', cause: 'slept in a bed', effect: 'lifts your mood somewhat', lasts: 'for about a day', text: 'Slept in a bed: lifts your mood somewhat, for about a day.' },
      { id: 'sleptByFire', cause: 'slept by a fire', effect: 'lifts your mood somewhat', lasts: 'for about a day', text: 'Slept by a fire: lifts your mood somewhat, for about a day.' },
      { id: 'plainHome', cause: 'woke in a plain home', effect: 'lifts your mood a little', lasts: 'for about a day', text: 'Woke in a plain home: lifts your mood a little, for about a day.' },
      { id: 'comfortableHome', cause: 'woke in a comfortable home', effect: 'lifts your mood somewhat', lasts: 'for about a day', text: 'Woke in a comfortable home: lifts your mood somewhat, for about a day.' },
      { id: 'fineHome', cause: 'woke in a fine home', effect: 'lifts your mood somewhat', lasts: 'for about a day', text: 'Woke in a fine home: lifts your mood somewhat, for about a day.' },
      { id: 'ateBread', cause: 'ate a bread', effect: 'lifts your mood somewhat', lasts: 'for about a day', text: 'Ate a bread: lifts your mood somewhat, for about a day.' },
      { id: 'ateCookedFish', cause: 'ate a cooked fish', effect: 'lifts your mood a little', lasts: 'for about a day', text: 'Ate a cooked fish: lifts your mood a little, for about a day.' },
      { id: 'wellFed', cause: 'well fed', effect: 'lifts your mood somewhat', lasts: 'while you are well fed', text: 'Well fed: lifts your mood somewhat, while you are well fed.' },
      { id: 'wonAtDraughts', cause: 'beat Sorrel at draughts', effect: 'lifts your mood a little', lasts: 'for about a day', text: 'Beat Sorrel at draughts: lifts your mood a little, for about a day.' },
      { id: 'lostAtDraughts', cause: 'lost to Sorrel at draughts', effect: 'lowers your mood a little', lasts: 'for about a day', text: 'Lost to Sorrel at draughts: lowers your mood a little, for about a day.' },
      { id: 'sharedMeal', cause: 'shared a meal with Clover and Rowan', effect: 'lifts your mood a little', lasts: 'for about a day', text: 'Shared a meal with Clover and Rowan: lifts your mood a little, for about a day.' },
    ]);
  });

  test('the effect words follow the strength in the table (criterion 3)', () => {
    const at = (strength: number) => {
      const spy = jest.replaceProperty(FEELINGS.goodTalk as { strength: number }, 'strength', strength);
      const { effect } = feelingView({ kind: 'goodTalk' });
      spy.restore();
      return effect;
    };
    expect([5, 10, 15, 25, -5, -10, -15, -25].map(at)).toEqual([
      ...['a little', 'somewhat', 'somewhat', 'a lot'].map((w) => `lifts your mood ${w}`),
      ...['a little', 'somewhat', 'somewhat', 'a lot'].map((w) => `lowers your mood ${w}`),
    ]);
  });

  test('the sentence for each starting (criterion 7)', () => {
    expect(KINDS.map((k) => feelingText(k, 'Sorrel', ['Clover', 'Rowan']))).toEqual([
      'You slept on the ground: it lowers your mood somewhat.',
      'You are starving: it lowers your mood a lot.',
      'You are freezing: it lowers your mood a lot.',
      'You are cold: it lowers your mood somewhat.',
      'You are ill: it lowers your mood a lot.',
      'You are very ill: it lowers your mood a lot.',
      'You are gravely ill: it lowers your mood a lot.',
      'You had collapsed: it lowers your mood a lot.',
      'Clover and Rowan looked after you: it lifts your mood somewhat.',
      'You helped Clover and Rowan: it lifts your mood somewhat.',
      'You are very lonely: it lowers your mood a lot.',
      'You are lonely: it lowers your mood somewhat.',
      'You had a good talk: it lifts your mood a little.',
      'You slept in a bed: it lifts your mood somewhat.',
      'You slept by a fire: it lifts your mood somewhat.',
      'You woke in a plain home: it lifts your mood a little.',
      'You woke in a comfortable home: it lifts your mood somewhat.',
      'You woke in a fine home: it lifts your mood somewhat.',
      'You ate a bread: it lifts your mood somewhat.',
      'You ate a cooked fish: it lifts your mood a little.',
      'You ate a baked potato: it lifts your mood a little.',
      'You ate a pumpkin soup: it lifts your mood somewhat.',
      'You ate some fish tacos: it lifts your mood somewhat.',
      'You ate a fish stew: it lifts your mood somewhat.',
      'You ate a blueberry muffin: it lifts your mood somewhat.',
      'You ate a pumpkin pie: it lifts your mood somewhat.',
      'You ate a bean hotpot: it lifts your mood somewhat.',
      'You ate some pickled cabbage: it lifts your mood a little.',
      'You are well fed: it lifts your mood somewhat.',
      'You beat Sorrel at draughts: it lifts your mood a little.',
      'You lost to Sorrel at draughts: it lowers your mood a little.',
      'You shared a meal with Clover and Rowan: it lifts your mood a little.',
      'You ate a rock candy: it lifts your mood a little.',
      'You ate a lollipop: it lifts your mood a little.',
      'You ate a chocolate: it lifts your mood a little.',
      'You ate a candy cane: it lifts your mood a little.',
      'You shared a pot of tea with Clover and Rowan: it lifts your mood somewhat.',
      'You gave Clover and Rowan a gift: it lifts your mood somewhat.',
      'You got a gift from Clover and Rowan: it lifts your mood somewhat.',
    ]);
  });

  test('no number in anything told, and nothing that says what to do (criteria 3, 4, 6, 11)', () => {
    const all = KINDS.flatMap((feeling) => [
      ...Object.values(feelingView({ kind: feeling })),
      feelingText(feeling)!,
    ]);
    expect(all).toHaveLength(KINDS.length * 6);
    for (const text of all) {
      expect(text).not.toMatch(/\d/);
      expect(text).not.toMatch(/\btown \w|\b(try|should|could|better|instead|find|need|berr(y|ies)|oven|house|sleep|eat|talk to)\b/i);
    }
  });

  test('the list: those that lower first, each side strongest first, whatever order they came in', () => {
    const order = ['malnourished', 'sleptOnGround', 'lonely', 'sleptInBed', 'ateBread', 'goodTalk'];
    expect(feelingsView(moodOf('goodTalk', 'ateBread', 'lonely', 'malnourished', 'sleptInBed', 'sleptOnGround')).map((f) => f.id)).toEqual(order);
    expect(feelingsView(moodOf('sleptOnGround', 'sleptInBed', 'malnourished', 'lonely', 'ateBread', 'goodTalk')).map((f) => f.id)).toEqual(order);
    expect([feelingsView(freshMood()), feelingsView({ value: 20 })]).toEqual([[], []]);
  });

  test('a meal of bread and a waking tell of it at the end of their sentence (criterion 7)', async () => {
    const t = await town([{ id: 'p:1', at: BY_BED, mood: moodOf('goodTalk') }, { id: 'p:2', at: [3, 3], mood: freshMood() }], knows, [bread(5, 11, 3)]);
    await eat(t);
    await t.settle();
    const [ate, mood] = await t.told('p:1', EVERY);
    const lift = 'You ate a bread: it lifts your mood somewhat.';
    expect(ate).toMatchObject({ kind: 'ateBread', text: `You ate a bread, and you are full. ${lift}`, feelingText: lift, moodText: lift });
    expect(mood).toMatchObject({ kind: 'mood', state: 'content', text: 'You feel content.' });
    expect(Object.keys(mood).sort()).toEqual(['at', 'kind', 'seq', 'state', 'text', 'wakes']);
    await sleepOut(t);
    // A night in a bed outlasts the bread (town-4rn.15), so the bread's ending is told first.
    const wokeInBed = (await news(t, 'p:1')).find((n) => n[0] === 'wokeUp')!;
    expect([wokeInBed[0], wokeInBed[1], String(wokeInBed[2]).replace(/It is \w+\./, 'It is morning.')]).toEqual(['wokeUp', 'You slept in a bed: it lifts your mood somewhat.', 'You wake up rested. It is morning. You slept in a bed: it lifts your mood somewhat.']);
    await sleepOut(t, 'p:2');
    await t.settle('p:2');
    const drop = 'You slept on the ground: it lowers your mood somewhat.';
    const [woke, low, ...more] = await news(t, 'p:2');
    expect([woke[1], (woke[2] as string).endsWith(` ${drop}`)]).toEqual([drop, true]);
    expect([low, more]).toEqual([['mood', undefined, 'You feel low.'], []]);
  });

  test('becoming starving, lonely and very lonely: the event of the need tells of it, and no other does (criteria 7, 12)', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood() }, { id: 'p:2', at: [6, 3], mood: freshMood() }], knows);
    t.p('p:1').hunger = { value: 51, level: 0 };
    await t.pass(MIN, true);
    expect(await news(t, 'p:1')).toEqual([['hunger', undefined, undefined]]);
    t.p('p:1').hunger = { value: 26, level: 1 };
    await t.pass(MIN, true);
    await t.settle();
    expect(await news(t, 'p:1')).toEqual([
      ['hunger', 'You are starving: it lowers your mood a lot.', undefined],
      ['mood', undefined, 'You feel miserable.'],
    ]);
    t.p('p:2').social = { value: 51, level: 0 };
    await t.pass(MIN, true);
    await t.settle('p:2');
    const [social, mood] = await t.told('p:2', EVERY);
    expect(social).toMatchObject({ kind: 'social', state: 'lonely', feelingText: 'You are lonely: it lowers your mood somewhat.' });
    expect(mood.text).toBe('You feel low.');
    t.p('p:2').social!.value = 26;
    await t.pass(MIN, true);
    expect(await news(t, 'p:2')).toEqual([['social', 'You are very lonely: it lowers your mood a lot.', undefined]]);
  });

  test('a good talk: told by the end of the conversation, or by itself to one who is not told of that (criterion 7)', async () => {
    const lift = 'You had a good talk: it lifts your mood a little.';
    const t = await talk(FEELINGS_CONTRACT);
    await t.leave('p:1');
    await t.pass(100);
    expect(await news(t, 'p:1')).toEqual([['feeling', lift, lift]]);
    // Left behind, they can still reply: it is not over for them yet.
    expect(await news(t, 'p:2')).toEqual([['partnerLeft', undefined, undefined]]);
    await t.leave('p:2');
    await t.pass(100);
    expect(await news(t, 'p:2')).toEqual([['feeling', lift, lift]]);

    // Ended by nobody's act: each is told by the event of the end, once.
    const quiet = await talk(FEELINGS_CONTRACT);
    await quiet.pass(QUIET_CONVERSATION_NUDGE + QUIET_CONVERSATION_END + MIN);
    for (const id of ['p:1', 'p:2']) {
      const events = await quiet.told(id, EVERY);
      expect(events.map((e) => [e.kind, e.feelingText, e.text])).toEqual([['ended', lift, undefined]]);
      expect(JSON.stringify(events)).not.toContain('goodTalkFor');
    }
  });

  test('one who leaves town has no feeling to be told of', async () => {
    const t = await talk(FEELINGS_CONTRACT);
    await t.input('leave', { playerId: 'p:1' });
    await t.pass(100);
    expect(await news(t, 'p:1')).toEqual([]);
    expect(await news(t, 'p:2')).toEqual([['ended', 'You had a good talk: it lifts your mood a little.', undefined]]);
  });

  test('the word changing is told by itself: a mood that moves slowly has no one cause (town-eno.20, criterion 15)', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: ending('sleptOnGround') }, { id: 'p:2', at: [6, 3], mood: ending('goodTalk', 'sleptInBed') }], knows);
    await t.pass(2 * MIN);
    expect([await t.texts('p:1'), await t.texts('p:2')]).toEqual([[], []]);
    await t.pass(1.5 * DAY_MS);
    expect([await t.texts('p:1'), await t.texts('p:2')]).toEqual([['You feel neutral.'], ['You feel neutral.']]);
    // One logged before, with what moved it.
    const old = { kind: 'mood', playerId: 'p:1', state: 'low', was: 'neutral', moved: { feeling: 'ateBread', ended: true } };
    expect(tellEvent(1, { at: 0, data: old } as any, 'p:1', (id) => ({ playerId: id, name: id }), 0, { bandsOnly: true, contract: FEELINGS_CONTRACT }).text).toBe('You feel low.');
  });

  test('a feeling that starts and moves the word is told once; one that ends is not told', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood(), ...fine }, { id: 'p:2', at: [6, 3], mood: ending('sleptOnGround') }], knows);
    // Given by a host, so told by an event `feeling`, not by a cause's own.
    await t.input('setFeeling', { playerId: 'p:1', kind: 'sleptOnGround' });
    await t.pass(2 * MIN);
    await t.settle('p:1');
    await t.settle('p:2');
    const drop = 'You slept on the ground: it lowers your mood somewhat.';
    expect(await news(t, 'p:1')).toEqual([['feeling', drop, drop], ['mood', undefined, 'You feel low.']]);
    expect(await news(t, 'p:2')).toEqual([['mood', undefined, 'You feel neutral.']]);
  });

  test('one that ends without changing the word is not told, and is gone from the list (criterion 9)', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: ending('ateBread') }], { 'p:1': FEELINGS_CONTRACT });
    expect(feelingsView(t.p('p:1').mood!)).toHaveLength(1);
    await t.pass(2 * MIN);
    expect([await news(t, 'p:1'), feelingsView(t.p('p:1').mood!)]).toEqual([[], []]);
  });

  test('from very lonely back to lonely: told, but no worse, so it wakes nobody (criteria 7, 10)', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood(), ...fine }], { 'p:1': FEELINGS_CONTRACT });
    t.p('p:1').social = { value: 26, level: 1 };
    await t.pass(MIN, true);
    await t.settle();
    expect((await news(t, 'p:1')).map(([kind]) => kind)).toEqual(['social', 'mood']);
    t.p('p:1').social = { value: 40, level: 1 };
    await t.pass(1, true);
    expect((await t.told('p:1', EVERY)).map((e) => [e.kind, e.text, e.wakes])).toEqual([['feeling', 'You are lonely: it lowers your mood somewhat.', false]]);
  });

  test('only a drop starting or the word going down wakes a waiting player, once for one cause (criterion 10)', async () => {
    const base = (d: EventData) => baseScore(d, { id: 'p:1', position: { x: 0, y: 0 } }, () => 0, () => undefined).base;
    const wakes = KINDS.filter((feeling) => base({ kind: 'feeling', playerId: 'p:1', feeling }) > SHIELDS.waiting);
    expect(wakes).toEqual(['sleptOnGround', 'malnourished', 'freezing', 'cold', 'ill', 'veryIll', 'gravelyIll', 'collapsed', 'veryLonely', 'lonely', 'lostAtDraughts']);
    expect(base({ kind: 'feeling', playerId: 'p:1', feeling: 'lonely', noWorse: true })).toBe(0);
    // As much as a need getting worse, no more.
    expect(base({ kind: 'feeling', playerId: 'p:1', feeling: 'lonely' })).toBe(base({ kind: 'social', playerId: 'p:1', state: 'lonely' }));

    // Observing, waiting: starving wakes them once.
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood(), ...fine }], { 'p:1': FEELINGS_CONTRACT });
    let after: number | undefined;
    const observe = async () => {
      const args = { worldId: 'world' as any, player: t.keys['p:1'], listener: 'l', follow: false, tell: { bandsOnly: true, contract: FEELINGS_CONTRACT }, wake: { shield: SHIELDS.waiting } };
      const r = await listen(t.db as any, { ...args, after });
      if (r.status !== 'ok') throw new Error(r.status);
      after = r.upTo;
      return r.wake && r.events.map((e) => e.kind);
    };
    expect(await observe()).toEqual([]);
    t.p('p:1').hunger = { value: 26, level: 1 };
    await t.pass(MIN, true);
    expect(await observe()).toEqual(['hunger']);
    // And the word once their mood has come down to it (town-eno.20).
    await t.settle();
    expect(await observe()).toEqual(['mood']);
    await t.pass(MIN, true);
    expect(await observe()).toBeUndefined();
    // A lift starting waits for the next wake.
    await t.input('setFeeling', { playerId: 'p:1', kind: 'ateBread' });
    await t.pass(MIN, true);
    expect(await observe()).toBeUndefined();
    await t.input('setFeeling', { playerId: 'p:1', kind: 'sleptOnGround' });
    await t.pass(MIN, true);
    expect(await observe()).toEqual(['feeling', 'feeling']);
  });

  test('what they come with is not news: on loading the town, on joining, on their CLI learning of mood', async () => {
    const mood = moodOf('sleptOnGround', 'goodTalk');
    const t = await town([{ id: 'p:1', at: [3, 3], mood }, { id: 'p:2', at: [6, 3] }], knows);
    await t.input('startMood', { playerId: 'p:2', mood });
    await t.pass(MIN);
    expect([await news(t, 'p:1'), await news(t, 'p:2')]).toEqual([[], []]);
    expect(kindsOf(t.p('p:2').mood)).toEqual(['goodTalk', 'sleptOnGround']);
  });

  test('a CLI on 0.4.6 is told exactly what it was, of every start and every change (criteria 13, 17)', async () => {
    const t = await talk(MOOD_CONTRACT);
    await t.leave('p:1');
    await t.leave('p:2');
    t.p('p:1').hunger = { value: 26, level: 1 };
    t.p('p:1').social = { value: 51, level: 0 };
    await t.pass(MIN, true);
    await t.settle();
    const events = (await t.told('p:1', EVERY)).map(({ seq: _seq, at: _at, wakes: _wakes, ...e }) => e);
    expect(events).toEqual([
      { kind: 'hunger', state: 'starving' },
      { kind: 'social', state: 'lonely' },
      { kind: 'mood', state: 'miserable', text: 'You feel miserable.' },
    ]);
    const quiet = await talk(MOOD_CONTRACT);
    await quiet.pass(QUIET_CONVERSATION_NUDGE + QUIET_CONVERSATION_END + MIN);
    const [ended] = await quiet.told('p:1', ['ended']);
    expect(Object.keys(ended).sort()).toEqual(['afterLeave', 'at', 'by', 'canRemember', 'conversationId', 'kind', 'members', 'reached', 'reason', 'role', 'seq', 'wakes', 'with']);
    expect(KIND_SINCE.feeling).toBe(FEELINGS_CONTRACT);
  });

  test('others are told nothing of it, and a built-in character has none (criteria 15, 16)', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood(), ...fine }, { id: 'p:2', at: [6, 3], mood: freshMood(), ...fine }, { id: 'p:9', at: [9, 3] }], knows, [bread(5, 3, 4)]);
    await eat(t);
    await sleepOut(t);
    await t.input('setFeeling', { playerId: 'p:1', kind: 'goodTalk' });
    await t.pass(MIN);
    const all = await t.db.query('playerEvents').collect();
    const toOther = await Promise.all(all.filter((r: any) => r.player === t.keys['p:2']).map((r: any) => t.db.get(r.event)));
    expect(toOther.length).toBeGreaterThan(0);
    expect(JSON.stringify(toOther)).not.toMatch(/mood|feeling|goodTalk/i);
    await expect(t.input('setFeeling', { playerId: 'p:9', kind: 'goodTalk' })).rejects.toThrow('No player with a mood');
    expect(t.p('p:9').mood).toBeUndefined();
  });
});
