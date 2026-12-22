// Mood (town-eno.1): the words, what moves it, what is told of it and to whom. What `character` and
// `look` show of it is in convex/town.test.ts.
import { Game } from './game';
import { EventData, KIND_SINCE, listen, tellEvent } from './eventLog';
import { SerializedPlayer } from './player';
import { Stack, stackId } from './stacks';
import { DAY_MS } from './clock';
import { EAT_BREAD_MS } from './things';
import { SLEEP_SPOTS } from './rest';
import { SHIELDS } from './commitment';
import { baseScore } from './salience';
import { decideWake } from './wake';
import { MOOD_DRIFT_MS, MOOD_MOVES, MOOD_WORDS, NEUTRAL, driftMood, freshMood, moodWord, moveMood } from './mood';
import { memoryDb } from '../util/memoryDb.forTests';
import { FARMING_CONTRACT, MOOD_CONTRACT } from '../contract';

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
      ...p,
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
  const texts = async (id: string) => (await told(id)).map((e) => e.text);
  const word = (id: string) => p(id).mood && moodWord(p(id).mood!);
  await pass(1);
  return { game, db, keys, load, pass, input, told, texts, p, word };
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

describe('the five words (criteria 1, 7, 8)', () => {
  test('miserable, low, neutral, content, happy; neutral is the middle and the start', () => {
    expect(MOOD_WORDS).toEqual(['miserable', 'low', 'neutral', 'content', 'happy']);
    expect(freshMood()).toEqual({ value: 50, level: 2 });
    expect([0, 15, 16, 35, 36, 50, 64, 65, 84, 85, 100].map((v) => moodWord(freshMood(v)))).toEqual([
      'miserable', 'miserable', 'low', 'low', 'neutral', 'neutral', 'neutral', 'content', 'content', 'happy', 'happy',
    ]);
    expect([freshMood(-5).value, freshMood(105).value]).toEqual([0, 100]);
  });

  test('back towards neutral a word changes only with a gap, from both sides', () => {
    // From `start`, drifting: the value at which each new word is first told.
    const changes = (start: number) => {
      const mood = freshMood(start);
      const out: Array<[string, number]> = [];
      for (let word = moodWord(mood), i = 0; i <= DAY_MS / 1000; i++) {
        driftMood(mood, 1000);
        if (moodWord(mood) !== word) out.push([(word = moodWord(mood)), Math.round(mood.value)]);
      }
      return out;
    };
    expect(changes(0)).toEqual([['low', 22], ['neutral', 42]]);
    expect(changes(100)).toEqual([['content', 78], ['neutral', 58]]);
  });

  test('one table says what moves it; one good thing takes neutral to content and a second to happy, one night on the ground to low and a second to miserable', () => {
    expect(Object.keys(MOOD_MOVES)).toEqual(['bread', 'bed', 'ground']);
    for (const [move, words] of [['bread', ['content', 'happy']], ['bed', ['content', 'happy']], ['ground', ['low', 'miserable']]] as const) {
      const mood = freshMood();
      const after = words.map(() => {
        moveMood(mood, move);
        return moodWord(mood);
      });
      expect(after).toEqual(words);
      // At the end of the scale nothing moves, so nothing would be told.
      expect(moveMood(mood, move)).toBe(false);
    }
  });

  test('left alone it is neutral again after a town day, from either end, and stays there', () => {
    expect(MOOD_DRIFT_MS).toBe(DAY_MS);
    for (const end of [0, 100]) {
      const mood = freshMood(end);
      driftMood(mood, DAY_MS * 0.9);
      expect(mood.value).not.toBe(NEUTRAL);
      driftMood(mood, DAY_MS * 0.1 + 1);
      expect(mood.value).toBeCloseTo(NEUTRAL);
      driftMood(mood, DAY_MS);
      expect(mood.value).toBeCloseTo(NEUTRAL);
    }
  });
});

describe('what moves it, and how it is told (criteria 4 to 6, 9 to 11)', () => {
  test('eating a bread lifts it, and the event of the meal says so; a second makes happy', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood() }], { 'p:1': MOOD_CONTRACT }, [bread(5, 3, 4)]);
    await eat(t);
    expect(t.word('p:1')).toBe('content');
    const events = await t.told('p:1');
    expect(events).toMatchObject([
      { kind: 'ateBread', reason: 'full', text: 'You ate a bread, and you are full. The bread lifted your spirits.', moodText: 'The bread lifted your spirits.' },
      { kind: 'mood', state: 'content', text: 'You feel content.' },
    ]);
    expect(Object.keys(events[1]).sort()).toEqual(['at', 'kind', 'seq', 'state', 'text', 'wakes']);
    await eat(t);
    expect((await t.texts('p:1'))[1]).toBe('You feel happy.');
  });

  test('a bread cut short moves nothing', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood() }], { 'p:1': MOOD_CONTRACT }, [bread(1, 3, 4)]);
    t.p('p:1').hunger = { value: 40, level: 1 };
    await t.input('eat', { playerId: 'p:1', label: 'bread' });
    await t.pass(EAT_BREAD_MS - 1000);
    await t.input('moveTo', { playerId: 'p:1', destination: null });
    expect(t.p('p:1').mood).toEqual(freshMood());
    const [event, ...more] = await t.told('p:1');
    expect(event.text).toBe("You didn't finish the bread, and it is untouched. You stopped.");
    expect([event.moodText, more]).toEqual([undefined, []]);
  });

  test('berries do not move it', async () => {
    const t = await town([{ id: 'p:1', at: [15, 5], mood: freshMood() }], { 'p:1': MOOD_CONTRACT });
    t.p('p:1').hunger = { value: 20, level: 2 };
    await t.input('eat', { playerId: 'p:1', thingId: 'bush:1' });
    await t.pass(MIN);
    expect(t.p('p:1').mood).toEqual(freshMood());
    expect((await t.told('p:1')).map((e) => [e.kind, e.moodText])).toEqual([['stoppedEating', undefined]]);
  });

  test('waking after sleeping in a bed lifts it, and the event of the waking says so', async () => {
    const t = await town([{ id: 'p:1', at: BY_BED, mood: freshMood(), ...tired }], { 'p:1': MOOD_CONTRACT });
    expect(await sleepOut(t)).toBe('bed');
    expect(t.word('p:1')).toBe('content');
    expect(await t.texts('p:1')).toEqual(['You wake up rested. It is afternoon. Sleeping in a bed has lifted your spirits.', 'You feel content.']);
  });

  test('waking after sleeping on the ground lowers it, and a second sleep there soon after makes miserable', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood(), ...tired }], { 'p:1': MOOD_CONTRACT });
    expect(await sleepOut(t)).toBe('ground');
    expect(await t.texts('p:1')).toEqual(['You wake up, only half rested due to sleeping on the ground. It is morning. Sleeping on the ground has lowered your spirits.', 'You feel low.']);
    await t.pass(6 * MIN);
    await sleepOut(t);
    expect((await t.texts('p:1'))[1]).toBe('You feel miserable.');
  });

  test('a sleep not slept out moves nothing: up by choice, or woken by hunger', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood(), ...tired }], { 'p:1': MOOD_CONTRACT });
    await t.input('sleep', { playerId: 'p:1' });
    await t.pass(MIN);
    await t.input('moveTo', { playerId: 'p:1', destination: null });
    expect(t.p('p:1').sleep).toBeUndefined();
    await t.input('sleep', { playerId: 'p:1' });
    t.p('p:1').hunger = { value: 25.2, level: 1 };
    await t.pass(MIN, true);
    expect(t.p('p:1').sleep).toBeUndefined();
    expect(t.p('p:1').mood).toEqual(freshMood());
    expect(await t.texts('p:1')).toEqual(['Hunger wakes you: you are starving. It is morning.']);
  });

  test('a change of word is told once, both ways, as it drifts back', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood(0) }, { id: 'p:2', at: [6, 3], mood: freshMood(100) }], { 'p:1': MOOD_CONTRACT, 'p:2': MOOD_CONTRACT });
    await t.pass(DAY_MS);
    expect(await t.texts('p:1')).toEqual(['You feel low.', 'You feel neutral.']);
    expect(await t.texts('p:2')).toEqual(['You feel content.', 'You feel neutral.']);
    expect([t.p('p:1').mood!.value, t.p('p:2').mood!.value]).toEqual([expect.closeTo(50), expect.closeTo(50)]);
  });

  test('only a change downward wakes a player who is waiting', async () => {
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
    // And so for a CLI that listens without observing.
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood(21) }, { id: 'p:2', at: [6, 3], mood: freshMood(79) }], { 'p:1': MOOD_CONTRACT, 'p:2': MOOD_CONTRACT });
    // Just inside the gap: still miserable, still happy.
    t.p('p:1').mood!.level = 0;
    t.p('p:2').mood!.level = 4;
    await t.pass(3 * MIN);
    expect((await t.told('p:1')).map((e) => [e.state, e.wakes])).toEqual([['low', false]]);
    expect((await t.told('p:2')).map((e) => [e.state, e.wakes])).toEqual([['content', true]]);
  });

  test('nothing told of it names a remedy: only what happened and how they feel', () => {
    const feelings = MOOD_WORDS.map((state) =>
      tellEvent(1, { at: 0, data: { kind: 'mood', playerId: 'p:1', state, was: 'neutral' } } as any, 'p:1', (id) => ({ playerId: id, name: id }), 0, { bandsOnly: true, contract: MOOD_CONTRACT }).text,
    );
    expect(feelings).toEqual(MOOD_WORDS.map((w) => `You feel ${w}.`));
    expect(Object.values(MOOD_MOVES).map((m) => m.told)).toEqual([
      'The bread lifted your spirits.',
      'Sleeping in a bed has lifted your spirits.',
      'Sleeping on the ground has lowered your spirits.',
    ]);
  });
});

describe('whose it is, and when it moves (criteria 3, 14, 15)', () => {
  test('it changes nothing else: two players who differ only in mood fare the same', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood(0), ...tired }, { id: 'p:2', at: [6, 3], mood: freshMood(100), ...tired }], { 'p:1': MOOD_CONTRACT, 'p:2': MOOD_CONTRACT });
    await t.pass(10 * MIN, true);
    const rest = (id: string) => {
      const { hunger, energy, speed } = t.p(id).serialize();
      return { hunger, energy, speed };
    };
    expect(rest('p:1')).toEqual(rest('p:2'));
  });

  test('it stands still while the town is stopped: the time in between never counts', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood(20) }], { 'p:1': MOOD_CONTRACT });
    const before = t.p('p:1').mood!.value;
    const later = t.load(t.game.world.serialize());
    later.tick(5 * DAY_MS);
    expect(later.world.players.get('p:1' as any)!.mood!.value).toBe(before);
  });

  test('it is saved with the character on leaving, and restored on joining; a character new to it starts neutral; an older CLI gets none', async () => {
    const t = await town([{ id: 'p:1', at: [3, 3], mood: freshMood(20) }, { id: 'p:2', at: [6, 3] }], { 'p:1': MOOD_CONTRACT, 'p:2': MOOD_CONTRACT });
    const { mood } = t.p('p:1').serialize();
    await t.input('leave', { playerId: 'p:1' });
    expect((await t.db.get(t.keys['p:1'])).mood).toEqual(mood);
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

  test('a player on the contract before it is told exactly what they were, even with a mood; a built-in character never has one', async () => {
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
});
