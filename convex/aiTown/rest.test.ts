// Day, night and rest (epic town-4rn): the clock, energy, and sleeping on the ground.
import { Game } from './game';
import { SerializedPlayer } from './player';
import { listen, tellEvent } from './eventLog';
import { memoryDb } from '../util/memoryDb.forTests';
import { DAY_MS, PHASES, advance, newClock, phaseStart, timeOfDay } from './clock';
import { NEEDS, drain, fill, meterAt } from './needs';
import { ARRIVAL_FLOOR, arrivalEnergy, energyState, freshEnergy } from './energy';
import { COLLAPSE_WAKE_AT, SLEEP_SPOTS, outCold } from './rest';
import { activityIn, SHIELDS } from './commitment';
import { viewFrom } from './vision';
import { decideWake, HEARTBEAT_MS } from './wake';
import { knows, REST_CONTRACT } from '../contract';
import { HUMAN_IDLE_TOO_LONG } from '../constants';

const MIN = 60_000;
const energyWord = (e: Parameters<typeof energyState>[0]) => energyState(e);
const SIZE = 20;
const emptyLayer = () => Array.from({ length: SIZE }, () => Array(SIZE).fill(-1));
const player = (id: string, x: number, y: number, extra: Partial<SerializedPlayer> = {}): SerializedPlayer => ({
  id,
  lastInput: 0,
  position: { x, y },
  facing: { dx: 1, dy: 0 },
  speed: 0,
  ...extra,
});

// A town saved after every step to an in-memory database, as the engine does. `contracts`: the
// contract each CLI player's CLI speaks (their character's); players without one are built-in.
async function town(players: SerializedPlayer[], contracts: Record<string, string | undefined>) {
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const game = new Game(engine, 'world' as any, {
    world: { nextId: 100, players, conversations: [], agents: [] },
    playerDescriptions: [],
    agentDescriptions: [],
    worldMap: {
      width: SIZE,
      height: SIZE,
      tileSetUrl: '',
      tileSetDimX: 32,
      tileSetDimY: 32,
      tileDim: 32,
      bgTiles: [emptyLayer()],
      objectTiles: [emptyLayer()],
      animatedSprites: [],
    },
  });
  const { db } = memoryDb();
  const keys: Record<string, string> = {};
  for (const [id, contract] of Object.entries(contracts)) {
    keys[id] = await db.insert('characters', { name: id, owner: `${id}@example.com`, ...(contract ? { contract } : {}) });
    game.world.players.get(id as any)!.human = keys[id];
    // Energy only for a CLI that knows about rest, as `join` and `listen` give it (town-4rn.2).
    if (knows(contract, REST_CONTRACT)) game.world.players.get(id as any)!.energy ??= freshEnergy();
    await db.insert('playerDescriptions', { worldId: 'world', playerId: id, name: id, description: '', character: 'f1' });
  }
  await db.insert('worlds', { _id: 'world', ...game.world.serialize() });
  let now = 1000;
  const save = () => Game.saveDiff({ db } as any, 'world' as any, game.takeDiff());
  const humans = Object.keys(contracts);
  // Game time passing, everyone staying active; saved as it goes.
  const pass = async (ms: number) => {
    const stride = Math.min(HUMAN_IDLE_TOO_LONG / 2, 30_000);
    for (let left = ms; left > 0; left -= stride) {
      for (const playerId of humans) if (game.world.players.has(playerId as any)) game.handleInput(now, 'touch', { playerId });
      game.beginStep(now);
      game.tick((now += Math.min(left, stride)));
      await save();
    }
  };
  // An input is applied within a step, as the engine does, so what others see change is noticed.
  const input = async (name: any, args: any) => {
    game.beginStep(now);
    game.handleInput(now, name, args);
    await save();
  };
  // What a player is told since the last check, as short lines.
  const told = async (id: string) => {
    const key = keys[id] ?? id;
    const tell = { bandsOnly: true, contract: contracts[id] };
    const r = await listen(db as any, { worldId: 'world' as any, player: key, listener: 'l', follow: false, tell });
    if (r.status !== 'ok') throw new Error(r.status);
    await listen(db as any, { worldId: 'world' as any, player: key, listener: 'l', follow: false, after: r.upTo, done: true });
    return r.events.map((e: any) => [e.kind, e.state ?? e.reason ?? e.phase ?? e.activity].filter((x) => x !== undefined).join(' '));
  };
  // The sentences a player is told since the last check, of one kind.
  const sentences = async (id: string, kind: string) => {
    const key = keys[id] ?? id;
    const tell = { bandsOnly: true, contract: contracts[id] };
    const r = await listen(db as any, { worldId: 'world' as any, player: key, listener: 's', follow: false, tell });
    if (r.status !== 'ok') throw new Error(r.status);
    await listen(db as any, { worldId: 'world' as any, player: key, listener: 's', follow: false, after: r.upTo, done: true });
    return r.events.filter((e: any) => e.kind === kind).map((e: any) => e.text as string);
  };
  const p = (id: string) => game.world.players.get(id as any)!;
  await pass(100); // the first tick only starts the clock
  return { game, db, keys, pass, input, told, sentences, p, now: () => now };
}

describe('the town gets tired together (town-4rn.12)', () => {
  test('a character new to energy arrives with that of the time of day, never exhausted', () => {
    expect(arrivalEnergy({ time: 0 }).value).toBe(100);
    expect(arrivalEnergy({ time: 15 * MIN }).value).toBeCloseTo(75);
    // Arriving as night starts: tired, and exhausted only later in the night.
    expect(arrivalEnergy({ time: 40 * MIN }).value).toBeCloseTo(100 / 3);
    expect(energyWord(arrivalEnergy({ time: 40 * MIN }))).toBe('tired');
    expect(arrivalEnergy({ time: 59 * MIN }).value).toBe(ARRIVAL_FLOOR);
    expect(energyWord(arrivalEnergy({ time: 59 * MIN }))).toBe('tired');
    // The second day as the first.
    expect(arrivalEnergy({ time: DAY_MS + 15 * MIN }).value).toBeCloseTo(75);
  });

  test('joining: saved energy is kept; without it, the time of day decides; an older CLI has none', async () => {
    const t = await town([player('p:1', 2, 2)], { 'p:1': REST_CONTRACT });
    await t.pass(30 * MIN);
    const join = (name: string, extra: object) =>
      t.input('join', { name, character: 'f1', description: '', tokenIdentifier: name, ...extra });
    await join('new', { rests: true });
    await join('back', { rests: true, energy: freshEnergy(90) });
    await join('old', {});
    const byHuman = (h: string) => [...t.game.world.players.values()].find((p) => p.human === h)!;
    expect(byHuman('new').energy!.value).toBeCloseTo(50, 0);
    expect(byHuman('back').energy!.value).toBe(90);
    expect(byHuman('old').energy).toBeUndefined();
  });

  test('a host starts a new day: the next daybreak, everyone rested, a sleeper wakes, and the morning is told', async () => {
    const t = await town([player('p:1', 2, 2), player('p:2', 10, 10)], { 'p:1': REST_CONTRACT, 'p:2': REST_CONTRACT });
    // Fed as they go: starving would wake the sleeper.
    const awake = async (minutes: number) => {
      for (let left = minutes; left > 0; left -= 15) {
        for (const id of ['p:1', 'p:2']) await t.input('setHunger', { playerId: id, value: 100 });
        await t.pass(Math.min(left, 15) * MIN);
      }
    };
    await awake(45);
    await t.input('sleep', { playerId: 'p:2' });
    expect(t.p('p:2').sleep).toBeDefined();
    expect(t.p('p:1').energy!.value).toBeLessThan(30);
    await t.told('p:1');
    await t.input('startDay', {});
    expect(timeOfDay(t.game.world.clock)).toMatchObject({ phase: 'morning', day: 2, dayProgress: 0 });
    expect(t.p('p:1').energy!.value).toBe(100);
    expect(t.p('p:2').energy!.value).toBe(100);
    expect(await t.told('p:1')).toContain('timeOfDay morning');
    await t.pass(2000);
    expect(t.p('p:2').sleep).toBeUndefined();
    // Then a day awake brings the night's tiredness: tired by the evening, exhausted in the night.
    await awake(31);
    expect(timeOfDay(t.game.world.clock).phase).toBe('evening');
    expect(energyWord(t.p('p:1').energy!)).toBe('tired');
    await awake(15);
    expect(timeOfDay(t.game.world.clock).phase).toBe('night');
    expect(energyWord(t.p('p:1').energy!)).toBe('exhausted');
  });
});

describe('the ground is a poor rest (town-4rn.13)', () => {
  test('SLEEP_SPOTS says how rested one gets: fully in a bed, to 60 on the ground', () => {
    expect(SLEEP_SPOTS.bed.fillTo).toBe(100);
    expect(SLEEP_SPOTS.ground.fillTo).toBe(60);
  });

  test('on the ground she wakes at 60, told she is only half rested because she slept on the ground, and nothing of beds; a day later she is tired sooner than after a full rest', async () => {
    const t = await town([player('p:1', 2, 2, { energy: { value: 30 } })], { 'p:1': REST_CONTRACT });
    await t.input('sleep', { playerId: 'p:1' });
    expect(t.p('p:1').sleep).toMatchObject({ on: 'ground' });
    await t.pass(9 * MIN + 2000);
    expect(t.p('p:1').sleep).toBeUndefined();
    expect(t.p('p:1').energy!.value).toBeCloseTo(60, 0);
    const told = await t.sentences('p:1', 'wokeUp');
    expect(told).toHaveLength(1);
    expect(told[0]).toMatch(/^You wake up, only half rested due to sleeping on the ground\. /);
    expect(told[0]).not.toMatch(/bed|house/i);
    // Why is told only for the ground (town-4rn.14): a bed, and hunger, read as before.
    const wakeLine = (data: object) =>
      (tellEvent(0, { _id: 'e', at: 0, data: { kind: 'wokeUp', playerId: 'p:1', phase: 'night', ...data } } as any, 'p:1', (id: string) => ({ playerId: id, name: id }), 0, { bandsOnly: true }) as any).text;
    expect(wakeLine({ reason: 'rested', half: true })).toBe('You wake up, only half rested due to sleeping on the ground. It is still night.');
    expect(wakeLine({ reason: 'rested' })).toBe('You wake up rested. It is still night.');
    expect(wakeLine({ reason: 'hungry' })).toBe('Hunger wakes you: you are starving. It is still night.');
    // Tired again (50) after 6 minutes awake; from a full rest it takes 30.
    await t.pass(7 * MIN);
    expect(energyWord(t.p('p:1').energy!)).toBe('tired');
  });

  test('a sleeper on the ground with more energy than the ground gives keeps it, and wakes', async () => {
    const t = await town([player('p:1', 2, 2, { energy: { value: 30 } })], { 'p:1': REST_CONTRACT });
    await t.input('sleep', { playerId: 'p:1' });
    await t.input('setEnergy', { playerId: 'p:1', value: 100 });
    await t.pass(2000);
    expect(t.p('p:1').sleep).toBeUndefined();
    expect(t.p('p:1').energy!.value).toBeGreaterThan(99);
  });
});

describe('the clock (town-4rn.1)', () => {
  test('a day is 60 game-minutes: morning, afternoon, evening, then a night of 20; the time of day is a word', () => {
    expect(DAY_MS).toBe(60 * MIN);
    expect(PHASES.map((p) => p.id)).toEqual(['morning', 'afternoon', 'evening', 'night']);
    expect(PHASES.find((p) => p.id === 'night')!.ms).toBe(20 * MIN);
    expect(timeOfDay(undefined)).toMatchObject({ phase: 'morning', day: 1, dark: false });
    expect(timeOfDay({ time: 14 * MIN - 1 }).phase).toBe('morning');
    expect(timeOfDay({ time: 14 * MIN }).phase).toBe('afternoon');
    expect(timeOfDay({ time: 28 * MIN }).phase).toBe('evening');
    expect(timeOfDay({ time: 40 * MIN })).toMatchObject({ phase: 'night', dark: true, day: 1 });
    expect(timeOfDay({ time: 60 * MIN })).toMatchObject({ phase: 'morning', day: 2 });
    expect(timeOfDay({ time: 50 * MIN }).phaseProgress).toBeCloseTo(0.5);
    expect(phaseStart('night')).toBe(40 * MIN);
    const clock = newClock();
    expect(advance(clock, 13 * MIN)).toBeUndefined();
    expect(advance(clock, 2 * MIN)).toBe('afternoon');
  });

  test('it runs on game time and tells every CLI player who is awake when the time of day changes, but not a CLI from before it', async () => {
    const t = await town(
      [player('p:1', 2, 2), player('p:2', 10, 10), player('p:3', 15, 15)],
      { 'p:1': REST_CONTRACT, 'p:2': '0.4.3' },
    );
    await t.pass(14 * MIN);
    expect(timeOfDay(t.game.world.clock).phase).toBe('afternoon');
    expect((await t.told('p:1')).filter((l) => l.startsWith('timeOfDay'))).toEqual(['timeOfDay afternoon']);
    expect((await t.told('p:2')).filter((l) => l.startsWith('timeOfDay'))).toEqual([]);
    // The clock is saved with the world, and a host can move it on.
    expect((await t.db.get('world')).clock.time).toBeGreaterThanOrEqual(14 * MIN);
    await t.input('setClock', { phase: 'night' });
    expect(timeOfDay(t.game.world.clock)).toMatchObject({ phase: 'night', day: 1 });
    expect((await t.told('p:1')).filter((l) => l.startsWith('timeOfDay'))).toEqual(['timeOfDay night']);
    await t.input('setClock', { phase: 'morning' });
    expect(timeOfDay(t.game.world.clock)).toMatchObject({ phase: 'morning', day: 2 });
  });
});

describe('needs as one table (town-4rn.2)', () => {
  test('every need has its words and rates in NEEDS; draining tells a worse band once, filling is better only with a gap', () => {
    expect(NEEDS.energy).toMatchObject({ words: ['fine', 'tired', 'exhausted'], drainMs: 60 * MIN, asleepRate: 0 });
    expect(NEEDS.hunger.asleepRate).toBeCloseTo(1 / 3);
    const m = meterAt(51);
    expect(drain(m, NEEDS.energy, MIN)).toBe(1); // 51 -> 49.3: tired
    expect(drain(m, NEEDS.energy, MIN)).toBeUndefined();
    fill(m, 8); // about 55.7: still tired
    expect(m.level).toBe(1);
    fill(m, 8);
    expect(m.level).toBe(0);
    // Asleep, hunger runs at a third and energy not at all.
    const h = meterAt(100);
    drain(h, NEEDS.hunger, 15 * MIN, true);
    expect(h.value).toBeCloseTo(100 - 50 / 3);
    const e = meterAt(40);
    drain(e, NEEDS.energy, 15 * MIN, true);
    expect(e.value).toBe(40);
  });
});

describe('energy and sleep (town-4rn.2, town-4rn.3)', () => {
  test('energy runs down over a day awake, says tired and exhausted once each, and at 0 the player falls asleep where they stand: the conversation ends, they cannot act, and cannot get up until they have slept a while', async () => {
    const t = await town(
      [player('p:1', 2, 2, { hunger: { value: 100 }, social: { value: 100 } }), player('p:2', 3, 2)],
      { 'p:1': REST_CONTRACT },
    );
    const needs = async () => (await t.told('p:1')).filter((l) => /^(energy|fellAsleep|wokeUp)/.test(l));
    expect(t.p('p:1').energy).toMatchObject({ value: 100, level: 0 }); // a new character starts rested
    expect(t.p('p:2').energy).toBeUndefined(); // built-in characters have none
    // Keep her fed and in company, so only energy is in play.
    const fed = () => {
      t.p('p:1').hunger = { value: 100, level: 0 };
      t.p('p:1').social = { value: 100, level: 0 };
    };
    await t.pass(29 * MIN);
    expect(await needs()).toEqual([]);
    fed();
    await t.pass(2 * MIN);
    expect(await needs()).toEqual(['energy tired']);
    await t.pass(15 * MIN);
    expect(await needs()).toEqual(['energy exhausted']);
    fed();

    // Talking with Theo when her energy runs out.
    await t.pass(13 * MIN);
    await t.input('startConversation', { playerId: 'p:1', invitee: 'p:2' });
    await t.input('acceptInvite', { playerId: 'p:2', conversationId: 'c:100' });
    await t.pass(2000);
    expect(t.game.world.activeConversation('p:1' as any)).toBeDefined();
    await t.pass(2 * MIN);
    expect(t.p('p:1').sleep).toMatchObject({ on: 'ground', collapsed: true });
    expect(outCold(t.p('p:1'))).toBe('asleep');
    expect(await needs()).toEqual(['fellAsleep']);
    expect(t.game.world.activeConversation('p:1' as any)).toBeUndefined();
    expect((await t.told('p:2')).at(-1)).toBe('ended asleep');

    // Asleep she can't move, eat, wait or be invited; stop doesn't get her up yet.
    const now = t.now();
    expect(() => t.game.handleInput(now, 'moveTo', { playerId: 'p:1', destination: { x: 9, y: 9 } })).toThrow('asleep');
    expect(() => t.game.handleInput(now, 'wait', { playerId: 'p:1', condition: { kind: 'while' } })).toThrow('asleep');
    expect(() => t.game.handleInput(now, 'startConversation', { playerId: 'p:2', invitee: 'p:1' })).toThrow('asleep');
    expect(() => t.game.handleInput(now, 'moveTo', { playerId: 'p:1', destination: null })).toThrow('exhausted');

    // On the ground energy fills in 30 minutes: back to a quarter after 7.5, and then she can get up.
    fed();
    await t.pass((SLEEP_SPOTS.ground.fillMs * COLLAPSE_WAKE_AT) / 100 + 30_000);
    expect(t.p('p:1').energy!.value).toBeGreaterThanOrEqual(COLLAPSE_WAKE_AT);
    await t.input('moveTo', { playerId: 'p:1', destination: null });
    expect(t.p('p:1').sleep).toBeUndefined();
    expect(await needs()).toEqual([]); // getting up is her own act: not news

    // Leaving keeps her energy with her character.
    await t.input('leave', { playerId: 'p:1' });
    expect((await t.db.get(t.keys['p:1'])).energy.value).toBeGreaterThanOrEqual(COLLAPSE_WAKE_AT);
  });

  test('sleeping by choice: only when tired; energy fills, hunger runs at a third, nothing is noticed; she wakes rested by herself, told the time of day; starving wakes a sleeper; a player whose CLI is from before energy has none and is told none of it', async () => {
    const t = await town(
      [
        player('p:1', 2, 2, { hunger: { value: 100 }, social: { value: 100 }, energy: { value: 70 } }),
        player('p:2', 3, 3, { hunger: { value: 100 }, social: { value: 100 } }),
        player('p:3', 5, 5, { hunger: { value: 100 }, social: { value: 100 }, energy: { value: 100 } }),
      ],
      { 'p:1': REST_CONTRACT, 'p:2': '0.4.3', 'p:3': REST_CONTRACT },
    );
    const lines = async (id: string) => (await t.told(id)).filter((l) => !/^(inView|outOfView|hunger|social)/.test(l));
    // Not tired: refused.
    expect(() => t.game.handleInput(t.now(), 'sleep', { playerId: 'p:1' })).toThrow('Not tired');
    await t.input('setEnergy', { playerId: 'p:1', value: 5 });
    expect(t.p('p:1').energy).toEqual({ value: 5, level: 2 });
    await t.input('sleep', { playerId: 'p:1', because: 'it is late' });
    expect(t.p('p:1').sleep).toMatchObject({ on: 'ground' });
    expect(t.p('p:1').commitment).toMatchObject({ kind: 'sleep', because: 'it is late' });
    const world = () => ({ conversations: [...t.game.world.conversations.values()].map((c) => c.serialize()) });
    expect(activityIn(world(), t.p('p:1').serialize(), (id) => id)).toEqual({ kind: 'asleep', text: 'asleep on the ground', because: 'it is late' });
    expect(SHIELDS.asleep).toBe(Infinity);

    // Whoever is in view sees her fall asleep; `look` shows her asleep.
    await t.pass(1000);
    expect(await lines('p:3')).toEqual(['activityChanged asleep']);
    const view = viewFrom({
      me: t.p('p:3').serialize(),
      players: [...t.game.world.players.values()].map((q) => q.serialize()),
      conversations: [],
      places: [],
      info: () => undefined,
      agentPlayerIds: new Set(),
    });
    expect(view.players.find((q) => q.playerId === 'p:1')).toMatchObject({ asleep: true });

    // The ground is a poor rest (town-4rn.13): she sleeps to 60 and no further. 5 to 60 there takes
    // 16.5 minutes. Meanwhile the time of day changes, and she isn't told.
    await t.pass(15 * MIN);
    expect(t.p('p:1').energy!.value).toBeCloseTo(55, 0);
    expect(t.p('p:1').hunger!.value).toBeCloseTo(100 - (15 / 30) * 100 * (1 / 3), 0);
    expect(await lines('p:1')).toEqual([]);
    expect(await lines('p:3')).toContain('timeOfDay afternoon');
    await t.pass(1.5 * MIN + 2000);
    expect(t.p('p:1').sleep).toBeUndefined();
    // As rested as the ground gets her, no longer tired, and running down again.
    expect(t.p('p:1').energy!.value).toBeGreaterThan(59);
    expect(t.p('p:1').energy!.value).toBeLessThanOrEqual(60);
    expect(t.p('p:1').energy!.level).toBe(0);
    expect(t.p('p:1').commitment).toBeUndefined();
    expect(await lines('p:1')).toEqual(['wokeUp rested']);

    // Theo's CLI is from before energy: he has none, so he never tires or falls asleep, and is told nothing.
    expect(t.p('p:2').energy).toBeUndefined();
    expect(t.p('p:2').sleep).toBeUndefined();
    expect((await t.told('p:2')).filter((l) => /^(energy|fellAsleep|wokeUp|timeOfDay)/.test(l))).toEqual([]);

    // Starving wakes a sleeper; hunger at its bottom does nothing more (town-eno.2).
    await t.input('setEnergy', { playerId: 'p:3', value: 30 });
    await t.input('sleep', { playerId: 'p:3' });
    t.p('p:3').hunger = { value: 25.2, level: 1 };
    await t.pass(2 * MIN);
    expect(t.p('p:3').sleep).toBeUndefined();
    expect((await lines('p:3')).filter((l) => l.startsWith('wokeUp'))).toEqual(['wokeUp hungry']);
    await t.input('sleep', { playerId: 'p:3' });
    t.p('p:3').hunger = { value: 0.01, level: 2 };
    await t.pass(MIN);
    expect(t.p('p:3').hunger).toEqual({ value: 0, level: 2 });
    expect(outCold(t.p('p:3'))).toBe('asleep');
  });

  test('nothing but a break-through or the end of the sleep wakes a player who is out cold: no heartbeat', () => {
    const quiet = { items: [], lastWake: 0, now: HEARTBEAT_MS + 1 };
    expect(decideWake({ ...quiet, shield: SHIELDS.nothing })).toEqual(['heartbeat']);
    expect(decideWake({ ...quiet, shield: SHIELDS.asleep })).toEqual([]);
  });
});

describe('what a CLI knows (contract additions)', () => {
  test('an addition is known by the same line at that addition or later, and by any newer line', () => {
    expect(knows('0.4.4', REST_CONTRACT)).toBe(true);
    expect(knows('0.4.5', REST_CONTRACT)).toBe(true);
    expect(knows('0.5.0', REST_CONTRACT)).toBe(true);
    expect(knows('0.4.3', REST_CONTRACT)).toBe(false);
    expect(knows('0.3.0', REST_CONTRACT)).toBe(false);
    expect(knows(undefined, REST_CONTRACT)).toBe(false);
    expect(knows('0.4.0', '0.4.0')).toBe(true);
  });
});
