// Health, and dying of hunger (town-0jt.1): how the meter moves, what death takes, keeps and ends, and who is told.
import { jest } from '@jest/globals';
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { EventData, tellEvent } from './eventLog';
import { HEALTH_MS, HEALTH_WORDS, diedText, healthState, healthText } from './health';
import { meterAt } from './needs';
import { SerializedPlayer } from './player';
import { baseScore, endsActivity, guaranteed, intensityOf, stimulusOf } from './salience';
import { SHIELDS } from './commitment';
import { HEALTH_CONTRACT } from '../contract';
import { characterDay, townDays } from '../playtestDays';

const MIN = 60_000;
const STARVING = { value: 0, level: 2 };
const full = () => ({ value: 100, level: 0 });
type Town = ReturnType<typeof coinsTown>;
type Start = Partial<SerializedPlayer> & { id: string };

/** Someone starving, with so much health. */
const starving = (id: string, health = 100, extra: Partial<SerializedPlayer> = {}): Start => ({ id, hunger: { ...STARVING }, health: meterAt(health), ...extra });
/** Someone who dies at the next tick. */
const last = (id: string, extra: Partial<SerializedPlayer> = {}) => starving(id, 0.00001, extra);
const of = (t: Town, id: string, ...kinds: string[]) =>
  t.events().filter((e) => e.to.includes(id) && kinds.includes(e.data.kind)).map((e) => e.data as any);
const text = (data: EventData, me: string, names: Record<string, string> = {}) =>
  tellEvent(1, { at: 0, data } as any, me, (playerId) => ({ playerId, name: names[playerId] ?? playerId }), 0, { bandsOnly: true, contract: HEALTH_CONTRACT }).text as string;
/** Minutes until a check holds, a minute at a time. */
const minutesUntil = (t: Town, done: () => boolean, most = 1000) => {
  for (let i = 1; i <= most; i++) {
    t.pass(MIN);
    if (done()) return i;
  }
  return Infinity;
};

describe('the meter', () => {
  test('town-0jt.1, criterion 1: from full to none in three bands, at the thresholds of the needs, better only with their gap', () => {
    expect(HEALTH_WORDS).toEqual(['healthy', 'weak', 'dying']);
    expect([100, 50.1, 50, 25.1, 25, 0].map((value) => healthState(meterAt(value)))).toEqual(['healthy', 'healthy', 'weak', 'weak', 'dying', 'dying']);
    const t = coinsTown([{ id: 'p:1', hunger: full(), energy: full(), health: { value: 0.1, level: 2 } }]);
    const at: number[] = [];
    let was = 'dying';
    while (was !== 'healthy') {
      t.p('p:1').hunger = full();
      t.pass(MIN / 10);
      const state = healthState(t.p('p:1').health!);
      if (state !== was) at.push(Math.round(t.p('p:1').health!.value));
      was = state;
    }
    expect(at).toEqual([35, 60]);
  });

  test('town-0jt.1, criterion 2: it falls while starving, all of it in 2 town days, awake or asleep alike', () => {
    expect(HEALTH_MS).toBe(2 * DAY_MS);
    const awake = coinsTown([starving('p:1')]);
    const asleep = coinsTown([starving('p:1', 100, { energy: { value: 5 }, sleep: { on: 'ground', since: 0 } })]);
    for (let i = 0; i < 30; i++) {
      awake.pass(MIN);
      asleep.p('p:1').energy = { value: 5, level: 2 };
      asleep.pass(MIN);
    }
    expect(asleep.p('p:1').outCold).toBe('asleep');
    expect(awake.p('p:1').health!.value).toBeCloseTo(75);
    expect(asleep.p('p:1').health!.value).toBeCloseTo(75);
    let died = false;
    const minutes = 30 + minutesUntil(awake, () => (awake.p('p:1').energy = full(), died ||= of(awake, 'p:1', 'died').length > 0));
    expect(minutes).toBe((2 * DAY_MS) / MIN);
  });

  test('town-0jt.1, criteria 3 and 4: it stands still while hungry, also at the edges of the bands, and rises only while hunger is fine, all of it in 2 town days', () => {
    const after = (hunger: SerializedPlayer['hunger'], health: number, ms = MIN) => {
      const t = coinsTown([{ id: 'p:1', hunger, health: meterAt(health) }]);
      t.pass(ms);
      return t.p('p:1').health!.value;
    };
    const perMinute = 100 / 120;
    // Hungry, on the way down and on the way up: a meter at 55 that was at 45 is hungry still, and one at 30 that was at 20, starving.
    for (const hunger of [{ value: 49, level: 1 }, { value: 27, level: 1 }, { value: 58, level: 1 }]) expect(after(hunger, 70, 1000)).toBe(70);
    expect(after({ value: 33, level: 2 }, 70)).toBeCloseTo(70 - perMinute);
    expect(after({ value: 55, level: 0 }, 70)).toBeCloseTo(70 + perMinute);
    expect(after(full(), 100)).toBe(100);
    const t = coinsTown([{ id: 'p:1', hunger: full(), health: { value: 0.0001, level: 2 } }]);
    const minutes = minutesUntil(t, () => ((t.p('p:1').hunger = full()), (t.p('p:1').energy = full()), t.p('p:1').health!.value >= 100 - 1e-3));
    expect(minutes).toBe((2 * DAY_MS) / MIN);
  });

  test('town-0jt.1: from a full meal with nothing more to eat, 142.5 minutes to death: weak for 30, then dying for 30', () => {
    const t = coinsTown([{ id: 'p:1', hunger: full(), health: full() }]);
    const at: Record<string, number> = {};
    for (let m = 1 / 12; !at.died; m += 1 / 12) {
      t.p('p:1').energy = full();
      t.pass(MIN / 12);
      for (const e of t.events()) if (['hunger', 'health', 'died'].includes(e.data.kind)) at[(e.data as any).state ?? e.data.kind] ??= Math.round(m * 2) / 2;
    }
    expect(at).toEqual({ hungry: 15, starving: 22.5, weak: 82.5, dying: 112.5, died: 142.5 });
  });
});

describe('what they are told', () => {
  test('town-0jt.1, criterion 6: each change of band, once; getting worse gets through whatever they are at, getting better wakes nobody', () => {
    const t = coinsTown([starving('p:1', 50.1)]);
    const tell = () => of(t, 'p:1', 'health').map((e) => [e.state, text(e, 'p:1')]);
    t.pass(MIN);
    expect(tell()).toEqual([['weak', 'You are weak.']]);
    t.pass(MIN);
    expect(tell()).toEqual([]);
    t.p('p:1').health!.value = 25.1;
    t.pass(MIN);
    expect(tell()).toEqual([['dying', 'You are dying.']]);
    for (const [value, words] of [[34.9, ['weak', 'You are no longer dying. You are weak.']], [59.9, ['healthy', 'You are healthy again.']]] as const) {
      t.p('p:1').health!.value = value;
      t.p('p:1').hunger = full();
      t.pass(MIN);
      expect(tell()).toEqual([words]);
    }
    const event = (state: 'healthy' | 'weak' | 'dying', was: 'healthy' | 'weak' | 'dying') => ({ kind: 'health' as const, playerId: 'p:1', state, was });
    expect([event('weak', 'healthy'), event('dying', 'weak'), event('weak', 'dying'), event('healthy', 'weak')].map((e) => [guaranteed(e), endsActivity(e), intensityOf(e)])).toEqual([
      [true, false, 1], [true, false, 1], [true, false, 1], [false, false, 0],
    ]);
    expect(healthText('weak', 'healthy')).toBe('You are weak.');
  });

  test('town-0jt.1, criteria 2, 6 and 7: starving, weak and dying each wake a sleeper; who sleeps on dies of it, and is awake at the arrival spot', () => {
    const t = coinsTown([{ id: 'p:1', hunger: { value: 25.01, level: 1 }, health: meterAt(51.2), energy: { value: 5 }, sleep: { on: 'ground', since: 0 } }]);
    const again = () => {
      t.p('p:1').energy = meterAt(5);
      t.input('sleep', { playerId: 'p:1' });
      t.events();
    };
    const woken = () => t.events().filter((e) => ['hunger', 'health', 'wokeUp', 'died'].includes(e.data.kind)).map((e) => [e.data.kind, (e.data as any).state ?? (e.data as any).reason]);
    t.pass(MIN);
    expect([woken(), t.p('p:1').outCold]).toEqual([[['hunger', 'starving'], ['wokeUp', 'hungry']], undefined]);
    again();
    t.pass(MIN);
    expect([woken(), t.p('p:1').outCold]).toEqual([[['health', 'weak'], ['wokeUp', 'hungry']], undefined]);
    again();
    t.p('p:1').health!.value = 25.1;
    t.pass(MIN);
    expect([woken(), t.p('p:1').outCold]).toEqual([[['health', 'dying'], ['wokeUp', 'hungry']], undefined]);
    again();
    t.p('p:1').health!.value = 0.1;
    t.pass(MIN);
    expect([woken().map(([kind]) => kind), t.p('p:1').outCold]).toEqual([['died'], undefined]);
  });

  test('town-0jt.1, criterion 7: at no health they die, told why, what is gone and what is not, and where they are', () => {
    const t = coinsTown([last('p:1', { coins: 12, carrying: { kind: 'wheat', count: 3 } })]);
    t.pass(1);
    const [died] = of(t, 'p:1', 'died');
    const { x, y } = t.p('p:1').position;
    expect(died).toMatchObject({ coins: 12, dropped: { kind: 'wheat', count: 3 }, at: { x, y } });
    expect(text(died, 'p:1')).toBe(
      `You starved: you had no health left, and you died. You dropped 3 wheat where you died. The 12 coins you had are gone. Your memories, your store, what the town keeps for you and your debts are as they were. You are in the town again, at (${x}, ${y}). Your needs and your health are those of someone new to the town, and what you felt is behind you.`,
    );
    expect(diedText({ coins: 1, at: { x: 2, y: 3 }, talking: true }, 'You spilled 2 water.')).toBe(
      'You starved: you had no health left, and you died. You spilled 2 water where you died. The 1 coin you had is gone. The conversation you were in is over. Your memories, your store, what the town keeps for you and your debts are as they were. You are in the town again, at (2, 3). Your needs and your health are those of someone new to the town, and what you felt is behind you.',
    );
    // It is a break-through, and first of what the tick told them.
    expect([guaranteed(died), endsActivity(died), stimulusOf(died)]).toEqual([true, false, null]);
  });

  test('town-0jt.1, criterion 7: who eats at the last moment lives, and who is eating as it runs out does not', () => {
    const bread = { carrying: { kind: 'bread', count: 2 } };
    const eats = coinsTown([starving('p:1', 0.1, { ...bread, eating: { breadLeft: 500 } })]);
    eats.pass(1000);
    expect([of(eats, 'p:1', 'died'), eats.p('p:1').carrying?.count, eats.p('p:1').health!.value > 0.1]).toEqual([[], 1, true]);
    const late = coinsTown([starving('p:1', 0.0001, { ...bread, eating: { breadLeft: 5000 } })]);
    late.pass(1000);
    const told = late.events().filter((e) => e.to.includes('p:1'));
    expect(told.map((e) => e.data.kind)).toEqual(['died', 'ateBread']);
    expect(text(told[1].data, 'p:1')).toBe("You didn't finish the bread, and it is untouched. You died.");
    expect([...late.game.world.stacks.values()]).toMatchObject([{ kind: 'bread', count: 2, x: 9, y: 5 }]);
  });

  test('town-0jt.1, criterion 12: whoever could see them is told that they died, once, and nobody else', () => {
    const t = coinsTown([last('p:1'), { id: 'p:2', position: { x: 12, y: 5 } }, { id: 'p:3', position: { x: 9, y: 19 } }, { id: 'p:4', sleep: { on: 'ground', since: 0 } }, { id: 'p:5', inside: 'house' }, { id: 'p:9' }]);
    t.pass(1);
    const seen = t.events('deathSeen');
    expect(seen).toMatchObject([{ to: ['p:2'], data: { viewer: 'p:2', other: 'p:1', direction: 'west', cells: 3 } }]);
    expect(text(seen[0].data, 'p:2', { 'p:1': 'Bo' })).toBe('Bo died.');
    // It wakes whoever waits, stands or walks in sight of it, and never wears down.
    const score = (cells: number) => baseScore({ ...(seen[0].data as any), cells }, { id: 'p:2', position: { x: 0, y: 0 } }, () => 0, () => undefined).base;
    expect(score(12)).toBeGreaterThan(Math.max(SHIELDS.waiting, SHIELDS.nothing, SHIELDS.walking));
    expect(score(4)).toBeGreaterThan(SHIELDS.talking);
    expect(stimulusOf(seen[0].data)).toBeNull();
  });
});

describe('what death takes, keeps and ends', () => {
  test('town-0jt.1, criteria 8 and 9: the coins are nowhere, the goods lie where they died, for anyone; the store, what is kept and the debts stay', () => {
    const rosa = { character: 'human p:1', name: 'Rosa' };
    const bo = { character: 'human p:2', name: 'Bo' };
    const debt = { what: 'flour', count: 4, left: 4, by: 9, at: 1, state: 'open' as const, offer: 'o:1' };
    const debts = [{ number: 1, owes: rosa, owed: bo, ...debt }, { number: 2, owes: bo, owed: rosa, ...debt }];
    const kept = [{ character: 'human p:1', items: [{ kind: 'flour', count: 2 }] }];
    const stores = [{ store: 'chest', character: 'human p:1', items: [{ kind: 'wheat', count: 9 }] }];
    const t = coinsTown([last('p:1', { coins: 12, carrying: { kind: 'bread', count: 3, age: 50 } }), { id: 'p:2', coins: 5 }], {
      world: { chapter: { id: 5, firstDay: 1, days: 168 }, debts: debts as any, kept: kept as any, stores },
    });
    const before = structuredClone(t.game.world.serialize());
    t.pass(1);
    const after = t.game.world.serialize();
    expect(after.players.map((p) => p.coins)).toEqual([0, 5]);
    expect([after.debts, after.stores, after.kept]).toEqual([before.debts, before.stores, before.kept]);
    expect(after.stacks).toMatchObject([{ kind: 'bread', count: 3, x: 9, y: 5 }]);
    expect(t.game.takeDiff().keptCoins).toBeUndefined();
    // Bo takes the bread.
    t.p('p:2').position = { x: 9, y: 6 };
    expect(t.attempt('grab', { playerId: 'p:2' })).toBe('done');
    expect(t.p('p:2').carrying).toMatchObject({ kind: 'bread', count: 3 });
    // The board's next writing has what they hold now.
    t.game.writeBoard('now');
    expect(t.game.takeDiff().board!.held).toEqual([{ character: 'human p:1', coins: 0 }, { character: 'human p:2', coins: 5 }]);
  });

  test('town-0jt.1, criteria 9 and 10: the same player, at once somewhere open in the town, awake', () => {
    const t = coinsTown(
      [last('p:1', { inside: 'house', position: { x: 2, y: 2 }, energy: { value: 5, level: 2 }, sleep: { on: 'bed', since: 0, thingId: 'bed:1', from: { x: 2, y: 3 } }, knowsDebts: true })],
      { names: { 'p:1': 'Bo' }, things: [{ id: 'bed:1', kind: 'bed', cells: [[2, 2], [2, 1]], area: 'house' }] },
    );
    const { human } = t.p('p:1');
    t.pass(1);
    const p = t.p('p:1');
    expect(p).toMatchObject({ human, coins: 0, knowsDebts: true });
    expect([p.inside, p.sleep, p.seat, p.commitment, p.carrying, p.pathfinding]).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(t.game.worldMap.objectTiles[0][p.position.x][p.position.y]).toBe(-1);
    expect(t.game.world.sleeperIn('bed:1')).toBeUndefined();
    expect(t.game.playerDescriptions.get('p:1' as any)!.name).toBe('Bo');
  });

  const FELT = { feelings: [{ kind: 'malnourished' }, { kind: 'veryLonely' }, { kind: 'sleptOnGround', left: 1e9 }, { kind: 'ateBread', left: 1e9 }], level: 0 };
  const stats = ({ hunger, social, energy, health, mood, unwellFor }: Partial<SerializedPlayer>) => structuredClone({ hunger, social, energy, health, mood, unwellFor });

  test.each([['in the morning', 0, 100], ['at night', DAY_MS - 1, undefined]])('town-0jt.1: their needs, health and mood are what one who enters for the first time has, %s, and nothing more is told of it', (_when, time, energy) => {
    const random = jest.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const worn = { social: { value: 5, level: 2 }, energy: { value: 5, level: 2 }, mood: FELT, unwellFor: 5000 };
      const t = coinsTown([last('p:1', worn)], { world: { clock: { time } } });
      t.events();
      const { clock } = structuredClone(t.game.world.serialize());
      t.pass(1);
      const told = t.events().filter((e) => e.to.includes('p:1')).map((e) => e.data.kind);
      expect(told.filter((kind) => kind !== 'timeOfDay')).toEqual(['died']);
      const died = stats(t.p('p:1').serialize());
      const other = coinsTown([], { world: { clock } });
      other.input('join', { name: 'New', character: 'f1', description: '', tokenIdentifier: 'human new', rests: true, moods: true, health: full() });
      const [arrival] = other.game.world.players.values();
      expect(died).toEqual(stats(arrival.serialize()));
      expect(died).toMatchObject({ hunger: full(), social: { value: 80, level: 0 }, health: full(), mood: { feelings: [], level: 2 } });
      if (energy) expect(died.energy!.value).toBeCloseTo(energy);
      else expect([died.energy!.level, died.energy!.value < 50]).toEqual([1, true]);
      // Nor in the steps after it.
      t.pass(1000);
      expect(t.events('mood', 'feeling', 'energy', 'social', 'hunger', 'health')).toEqual([]);
    } finally {
      random.mockRestore();
    }
  });

  test('town-0jt.1: a conversation that dying ends leaves them no good talk, and the others theirs, of two and of three', () => {
    for (const ids of [['p:1', 'p:2'], ['p:1', 'p:2', 'p:3']]) {
      const participants = ids.map((playerId) => ({ playerId, invited: 0, status: { kind: 'participating' as const, started: 0 } }));
      const mood = () => ({ feelings: [], level: 2, height: 0, standard: 0, used: 0 });
      const t = coinsTown([last('p:1', { mood: mood() }), { id: 'p:2', mood: mood() }, { id: 'p:3', mood: mood() }], {
        world: { conversations: [{ id: 'c:1', creator: 'p:1', created: 0, numMessages: 1, lastMessage: { author: 'p:1', timestamp: 5 }, participants }] },
      });
      t.events();
      t.pass(1);
      expect(t.p('p:1').mood).toEqual(mood());
      expect(t.events('feeling', 'mood').filter((e) => e.to.includes('p:1'))).toEqual([]);
      // Of three, the other two talk on.
      expect(t.p('p:2').mood!.feelings.map((f) => f.kind)).toEqual(ids.length === 2 ? ['goodTalk'] : []);
    }
  });

  test('town-0jt.1: a character without energy or mood, as on an older CLI, is given none by dying', () => {
    const t = coinsTown([last('p:1', { energy: undefined })]);
    t.pass(1);
    expect(of(t, 'p:1', 'died')).toHaveLength(1);
    expect([t.p('p:1').energy, t.p('p:1').mood]).toEqual([undefined, undefined]);
  });

  test('town-0jt.1, criterion 11: a conversation ends for both, the other told why; one of three goes on; an invite and a way in close', () => {
    const talk = (id: string, ...ids: string[]) => ({ id, creator: ids[0], created: 0, numMessages: 0, participants: ids.map((playerId) => ({ playerId, invited: 0, status: { kind: 'participating' as const, started: 0 } })) });
    const two = coinsTown([last('p:1'), { id: 'p:2' }], { world: { conversations: [talk('c:1', 'p:1', 'p:2')] } });
    two.pass(1);
    const told = two.events('ended', 'died', 'deathSeen');
    expect(told.map((e) => [e.data.kind, e.to])).toEqual([['died', ['p:1']], ['deathSeen', ['p:2']], ['ended', ['p:2']]]);
    expect([told[0].data, told[2].data]).toMatchObject([{ talking: true }, { reason: 'died', by: 'p:1', reached: 'talking' }]);
    expect([two.game.world.conversations.size, two.game.takeDiff().endedConversations]).toMatchObject([0, [{ endReason: 'died', endedBy: 'p:1' }]]);

    const three = coinsTown([last('p:1'), { id: 'p:2' }, { id: 'p:3' }], { world: { conversations: [talk('c:1', 'p:1', 'p:2', 'p:3')] } });
    three.pass(1);
    expect(three.events('memberLeft')).toMatchObject([{ to: ['p:2', 'p:3'], data: { leaver: 'p:1', reason: 'died' } }]);
    expect([...three.game.world.conversations.values()].map((c) => [...c.participants.keys()])).toEqual([['p:2', 'p:3']]);

    const invite = coinsTown([{ id: 'p:1', hunger: { ...STARVING }, health: meterAt(1) }, { id: 'p:2' }]);
    invite.input('startConversation', { playerId: 'p:2', invitee: 'p:1' });
    invite.p('p:1').health!.value = 1e-6;
    invite.events();
    invite.pass(1);
    expect(invite.events('ended')).toMatchObject([{ to: ['p:2'], data: { reason: 'died', reached: 'invited' } }]);

    const way = coinsTown([last('p:1'), { id: 'p:2' }, { id: 'p:3' }], { world: { conversations: [{ ...talk('c:1', 'p:2', 'p:3'), arrivals: [{ playerId: 'p:1', via: 'joinIn', status: 'walking', since: 0, until: 1e12 }] }] } });
    way.pass(1);
    expect(way.events('joinEnded')).toMatchObject([{ to: ['p:2', 'p:3'], data: { joiner: 'p:1', reason: 'died' } }]);
  });

  test('town-0jt.1, criterion 11: offers either way end, both told, and logged', () => {
    const t = coinsTown([starving('p:1', 1, { coins: 3 }), { id: 'p:2', coins: 3 }], { names: { 'p:1': 'Rosa', 'p:2': 'Bo' } });
    const names = { 'p:1': 'Rosa', 'p:2': 'Bo' };
    const side = (what: string, count: number) => [{ what, count, when: 'now' }];
    const over = (from: string, to: string) => {
      t.p('p:1').position = { x: 9, y: 5 };
      t.p('p:1').coins = 3;
      t.input('offerTrade', { playerId: from, to, offer: `o ${from}`, give: side('coins', 1), want: side('wheat', 2), at: 0 });
      t.p('p:1').hunger = { ...STARVING };
      t.p('p:1').health!.value = 1e-6;
      t.events();
      t.pass(1);
      expect(t.game.world.offers).toEqual([]);
      expect(t.game.takeDiff().trades!.map((o) => o.end)).toEqual([{ how: 'died', by: 'p:1' }]);
    };
    const told: string[][] = [];
    const record = t.game.recordEvent.bind(t.game);
    t.game.recordEvent = (data, to) => (data.kind === 'tradeOver' && told.push([to[0], text(data, to[0], names)]), record(data, to));
    over('p:1', 'p:2');
    over('p:2', 'p:1');
    expect(told).toEqual([
      ['p:1', 'Your offer to Bo of 1 coin for 2 wheat is over: you died.'],
      ['p:2', "Rosa's offer of 1 coin for 2 wheat is over: Rosa died."],
      ['p:2', 'Your offer to Rosa of 1 coin for 2 wheat is over: Rosa died.'],
      ['p:1', "Bo's offer of 1 coin for 2 wheat is over: you died."],
    ]);
  });

  test('town-0jt.1, criterion 11: work is over, its place free, and what was in the oven stays there', () => {
    const things = [
      { id: 'fishing-spot:1', kind: 'fishing spot', cells: [[9, 5]] as Array<[number, number]> },
      { id: 'fire-pit:1', kind: 'fire pit', cells: [[9, 6]] as Array<[number, number]> },
      { id: 'oven:1', kind: 'oven', cells: [[8, 6]] as Array<[number, number]> },
      { id: 'tree:9,3', kind: 'tree', cells: [[9, 4], [9, 3]] as Array<[number, number]> },
    ];
    const at = (crafting: SerializedPlayer['crafting'], extra: Partial<SerializedPlayer> = {}) => {
      const t = coinsTown([last('p:1', { crafting, commitment: { kind: crafting!.doing, since: 0 } as any, ...extra })], { things, world: { things: [{ id: 'oven:1', flour: 5, water: 2, burnsFor: 1e6 }, { id: 'fire-pit:1', burnsFor: 1e6 }] } });
      t.pass(1);
      const told = t.events().filter((e) => e.to.includes('p:1'));
      expect(told[0].data.kind).toBe('died');
      expect([t.p('p:1').crafting, t.p('p:1').commitment]).toEqual([undefined, undefined]);
      return { t, told: told.slice(0, 2).map((e) => text(e.data, 'p:1')) };
    };
    const fish = at({ doing: 'fishing', thingId: 'fishing-spot:1', left: 1e6, done: 2, seed: 7 } as any, { carrying: { kind: 'raw fish', count: 2 } });
    expect(fish.told[0]).toContain('You dropped 2 raw fish where you died.');
    expect(fish.told[1]).toBe('You are no longer fishing. You caught 2 raw fish. You died.');
    const chop = at({ doing: 'chopping', thingId: 'tree:9,3', left: 1e6, done: 3, seed: 7 } as any);
    expect(chop.told[1]).toBe("You didn't finish cutting the tree down, and it still stands. You died.");
    const bake = at({ doing: 'baking', thingId: 'oven:1', left: 1e6, done: 0 } as any);
    expect(bake.told[1]).toBe('You baked no bread. You died.');
    expect(bake.t.game.world.things.get('oven:1')).toMatchObject({ flour: 5, water: 2 });
    // Raw fish that was on the fire is theirs, and is dropped with the rest.
    const cook = at({ doing: 'cooking', thingId: 'fire-pit:1', left: 1e6, done: 0, raw: { count: 3 } } as any);
    expect(cook.told).toEqual([expect.stringContaining('You dropped 3 raw fish where you died.'), 'You cooked no fish. You died.']);
    expect([...cook.t.game.world.stacks.values()].reduce((n, s) => n + s.count, 0)).toBe(3);
    const both = at({ doing: 'cooking', thingId: 'fire-pit:1', left: 1e6, done: 1, raw: { count: 2 } } as any, { carrying: { kind: 'cooked fish', count: 1 } });
    expect([...both.t.game.world.stacks.values()].map((s) => [s.kind, s.count]).sort()).toEqual([['cooked fish', 1], ['raw fish', 2]]);
  });

  test('town-0jt.1, criterion 11: a game of draughts is lost by it, and the chair is free', () => {
    const table = { id: 'table:1', kind: 'draughts table', cells: [[9, 5], [10, 5], [11, 5]] as Array<[number, number]> };
    const t = coinsTown([{ id: 'p:1', hunger: { ...STARVING }, health: full(), position: { x: 9, y: 6 } }, { id: 'p:2', position: { x: 11, y: 6 } }], { things: [table], names: { 'p:1': 'Rosa', 'p:2': 'Bo' } });
    t.input('askToPlay', { playerId: 'p:1', to: 'p:2', sit: { thingId: 'table:1', chair: 0 } });
    t.input('askToPlay', { playerId: 'p:2', to: 'p:1', sit: { thingId: 'table:1', chair: 1 } });
    t.p('p:1').health!.value = 1e-6;
    t.events();
    t.pass(1);
    const over = t.events('draughts').map((e) => text(e.data, e.to[0], { 'p:1': 'Rosa', 'p:2': 'Bo' }));
    expect(over.sort()).toEqual(['Bo beat you at draughts: you died.', 'You beat Rosa at draughts: Rosa died.']);
    expect([t.p('p:1').seat, t.game.takeDiff().savedDraughts]).toMatchObject([undefined, [{ pair: 'human p:1|human p:2' }]]);
  });

  test('town-0jt.1, criterion 13: without health, as on an older CLI or built in, nobody weakens or dies', () => {
    const t = coinsTown([{ id: 'p:1', hunger: { ...STARVING } }, { id: 'p:9' }]);
    for (let i = 0; i < 300; i++) t.pass(MIN);
    expect(t.events('health', 'died', 'deathSeen')).toEqual([]);
    expect(['p:1', 'p:9'].map((id) => t.p(id).health)).toEqual([undefined, undefined]);
  });
});

test("town-0jt.1, criterion 15: the town's own log has each death, and how long someone was weak and dying, by town day", () => {
  const t = coinsTown([starving('p:1', 50, { coins: 4, carrying: { kind: 'wheat', count: 3 } })], { world: { clock: { time: DAY_MS - 10.5 * MIN } } });
  const rows: any[] = [];
  let at = 0;
  const step = () => {
    t.p('p:1').energy = full();
    t.pass(MIN);
    at += MIN;
    rows.push(...(t.game.takeDiff().events ?? []).map(({ data }: any) => ({ at, kind: data.kind, data })));
  };
  for (let i = 0; i < 75; i++) step();
  const days = townDays(rows, 0, at).map((d) => characterDay(d, 'human p:1', String).health);
  // Day 1 has the 11 minutes until its end; day 2 the other 19 or so, 30 dying, and the death.
  expect(days).toEqual([{ deaths: 0, weakMinutes: 11, dyingMinutes: 0 }, { deaths: 1, weakMinutes: 19, dyingMinutes: 30 }]);
  expect(rows.filter((r) => r.kind === 'death').map((r) => r.data)).toEqual([{ kind: 'death', playerId: 'p:1', character: 'human p:1', coins: 4, what: 'wheat', count: 3, day: 2 }]);
});
