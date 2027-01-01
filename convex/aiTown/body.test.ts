// What a body suffers from (body.ts), what that keeps someone from, collapsing and being carried (lifting.ts); and dying (town-0jt.1): what
// death takes, keeps and ends, and who is told.
import { jest } from '@jest/globals';
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { EventData, knowsKind, tellEvent } from './eventLog';
import { Body, ConditionKind, bodyOf, cantStand, conditionAt, conditionsTold, freshBody, functionsOf, healthState, isTooWeak, paceOf, tooWeakText } from './body';
import { diedText } from './dying';
import { settleLifting } from './lifting';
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
const starving = (id: string, health = 100, extra: Partial<SerializedPlayer> = {}): Start => ({ id, hunger: { ...STARVING }, body: { conditions: health < 100 ? [conditionAt('starvation', 100 - health)] : [] }, ...extra });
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

/** A body with one condition. */
const has = (kind: ConditionKind, severity: number, where?: 'hands' | 'feet') => ({ conditions: [conditionAt(kind, severity, where)] });
const severities = (p: { body?: Body }) => p.body!.conditions.map(({ kind, severity, where }) => [kind, ...(where ? [where] : []), Math.round(severity)]);

describe('conditions', () => {
  test('starvation begins with no food in them, rises to death in 112 minutes, and falls as fast once they have eaten; a hungry person who has something in them has none', () => {
    const t = coinsTown([{ id: 'p:1', hunger: full(), body: freshBody() }]);
    const at: Record<string, number> = {};
    for (let m = 1 / 4; !at.died; m += 1 / 4) {
      t.p('p:1').energy = full();
      t.pass(MIN / 4);
      for (const e of t.events()) if (['hunger', 'condition', 'died'].includes(e.data.kind)) at[(e.data as any).state ?? (e.data as any).stage ?? e.data.kind] ??= Math.round(m);
    }
    // About two town days from a full meal, as it always was.
    expect(at).toEqual({ hungry: 15, starving: 23, 0: 30, 1: 64, 2: 97, 3: 125, died: 142 });
    const eats = coinsTown([{ id: 'p:1', hunger: full(), body: has('starvation', 50) }]);
    eats.pass(28 * MIN);
    expect(severities(eats.p('p:1'))).toEqual([['starvation', 25]]);
    const hungry = coinsTown([{ id: 'p:1', hunger: { value: 20, level: 2 }, body: freshBody() }]);
    hungry.pass(MIN);
    expect(severities(hungry.p('p:1'))).toEqual([]);
  });

  test('each is told by its name, its stage, what it comes from and what it does, when it begins, changes its stage and is gone; never what to do, nor a number', () => {
    const t = coinsTown([{ id: 'p:1', hunger: { ...STARVING }, body: freshBody() }]);
    const tell = () => of(t, 'p:1', 'condition').map((e) => text(e, 'p:1'));
    t.pass(MIN);
    expect(tell()).toEqual([expect.stringMatching(/^You have starvation: minor, from hunger\. /)]);
    t.p('p:1').body = has('starvation', 29.9);
    t.pass(MIN);
    expect(tell()).toEqual([expect.stringMatching(/^Your starvation is worse: moderate, from hunger\. /)]);
    t.pass(MIN);
    expect(tell()).toEqual([]);
    t.p('p:1').hunger = full();
    t.p('p:1').body = { conditions: [{ ...conditionAt('starvation', 31), severity: 25.1 }] };
    t.pass(MIN);
    expect(tell()).toEqual([expect.stringMatching(/^Your starvation is better: minor, /)]);
    t.p('p:1').body = has('starvation', 0.1);
    t.pass(MIN);
    expect(tell()).toEqual(['Your starvation is gone.']);
    const all = (['starvation', 'hypothermia', 'frostbite'] as const).flatMap((kind) => [5, 40, 70, 90].map((n) => conditionsTold(has(kind, n, kind === 'frostbite' ? 'hands' : undefined))[0].text));
    expect(all.filter((words) => /\d|%|town |should/.test(words))).toEqual([]);
    expect(all[6]).toMatch(/^Hypothermia, severe, from the cold\./);
  });

  test('getting worse to moderate and beyond gets through whatever they are at; getting better wakes nobody', () => {
    const event = (stage: number | undefined, was: number | undefined) => ({ kind: 'condition' as const, playerId: 'p:1', condition: 'hypothermia' as const, stage, was });
    expect([event(0, undefined), event(1, 0), event(3, 2), event(1, 2), event(undefined, 0)].map((e) => [guaranteed(e), endsActivity(e), intensityOf(e) > 0])).toEqual([
      [false, false, true], [true, false, true], [true, false, true], [false, false, false], [false, false, false],
    ]);
  });

  test('healthy, weak and dying are still told, by what they have; a CLI from before conditions gets the words as they change', () => {
    const word = (body: Body, collapsed?: object) => healthState({ body, collapsed });
    expect([freshBody(), has('hypothermia', 20), has('hypothermia', 40), has('hypothermia', 70), has('hypothermia', 90), has('frostbite', 90, 'feet')].map((b) => word(b))).toEqual(['healthy', 'healthy', 'weak', 'weak', 'dying', 'weak']);
    expect(word(freshBody(), {})).toBe('dying');
    const t = coinsTown([starving('p:1', 70.1)]);
    t.pass(MIN);
    expect(of(t, 'p:1', 'health').map((e) => text(e, 'p:1'))).toEqual(['You are weak.']);
    expect(['0.4.35', '0.4.36'].map((contract) => ['health', 'condition', 'collapsed'].filter((kind) => knowsKind(contract, kind)))).toEqual([['health', 'condition', 'collapsed'], ['condition', 'collapsed']]);
  });

  test('two at once weigh more than either', () => {
    const f = (body: Body) => functionsOf({ body });
    const both = { conditions: [...has('hypothermia', 40).conditions, ...has('starvation', 40).conditions] };
    expect(f(both).consciousness).toBeLessThan(Math.min(f(has('hypothermia', 40)).consciousness, f(has('starvation', 40)).consciousness));
    expect(isTooWeak({ body: { conditions: [...has('hypothermia', 70).conditions, ...has('starvation', 40).conditions] } })).toBe(true);
    expect([has('hypothermia', 70), has('starvation', 40)].map((body) => isTooWeak({ body }))).toEqual([false, false]);
  });

  test('someone saved with the health there was before has the stage that matches, and does not die of the change', () => {
    const was = (value: number, more: object = {}) => bodyOf({ health: meterAt(value), hunger: full(), ...more })!.conditions.map(({ kind, stage }) => [kind, stage]);
    expect([was(100), was(80), was(40), was(10, { hunger: STARVING }), was(0, { warmth: meterAt(5) })]).toEqual([[], [], [['starvation', 2]], [['starvation', 2]], [['hypothermia', 2]]]);
    expect(bodyOf({})).toBeUndefined();
  });
});

describe('too weak, and hardly able to walk', () => {
  const things = [{ id: 'tree:9,3', kind: 'tree', cells: [[9, 4], [9, 3]] as Array<[number, number]> }];
  test('under half their strength they can neither fell nor go on felling, and are told why; they can still eat and talk', () => {
    const t = coinsTown([{ id: 'p:1', hunger: { ...STARVING }, body: has('starvation', 70), carrying: { kind: 'bread', count: 2 } }], { things });
    expect(isTooWeak(t.p('p:1'))).toBe(true);
    expect(t.attempt('chop', { playerId: 'p:1', seed: 1 })).toBe("Can't chop: tooWeak");
    expect(tooWeakText(t.p('p:1'))).toBe('You are too weak for that: you have severe starvation.');
    expect(t.attempt('eat', { playerId: 'p:1', food: 'bread' })).toBe('done');
    const chopping = { doing: 'chopping', thingId: 'tree:9,3', left: 1e8, done: 0, seed: 7 } as any;
    const at = coinsTown([{ id: 'p:1', hunger: { ...STARVING }, body: has('starvation', 59.9), crafting: chopping }], { things });
    at.pass(MIN);
    expect(at.p('p:1').crafting).toBeUndefined();
    expect(text(of(at, 'p:1', 'chopped')[0], 'p:1')).toContain('too weak');
  });

  test('frostbite in the feet slows a walk; hardly able to walk, they get no farther than the nearest building', () => {
    const feet = { body: has('frostbite', 90, 'feet') };
    expect([paceOf({}), paceOf(feet), paceOf({ ...feet, lifting: 'p:2' })]).toEqual([1, 0.3, 0.15]);
    const door = { id: 'door:1', kind: 'door', cells: [[12, 5]] as Array<[number, number]>, leads: 'house' };
    const t = coinsTown([{ id: 'p:1', hunger: full(), ...feet }], { things: [door] });
    expect(t.attempt('moveTo', { playerId: 'p:1', destination: { x: 9, y: 12 } })).toBe("Can't walk farther than the nearest building");
    expect(t.attempt('moveTo', { playerId: 'p:1', destination: { x: 11, y: 5 } })).toBe('done');
  });
});

describe('collapsing', () => {
  const down = (id: string, extra: Partial<SerializedPlayer> = {}): Start => ({ id, hunger: { ...STARVING }, body: { conditions: [conditionAt('hypothermia', 90), conditionAt('starvation', 65)] }, ...extra });

  test('too cold and too hungry to stand, they lie where they are with all they carry, and whoever sees it is told where', () => {
    const t = coinsTown([down('p:1', { carrying: { kind: 'wood', count: 2 } }), { id: 'p:2' }, { id: 'p:3', position: { x: 9, y: 19 } }]);
    t.pass(1);
    expect([!!t.p('p:1').collapsed, t.p('p:1').carrying]).toEqual([true, { kind: 'wood', count: 2 }]);
    expect(text(of(t, 'p:1', 'collapsed')[0] ?? { kind: 'collapsed', playerId: 'p:1' }, 'p:1')).toBe('You have collapsed from the cold: you are too weak to stand. You can look, listen and speak, and nothing else.');
    const again = coinsTown([down('p:1'), { id: 'p:2' }, { id: 'p:3', position: { x: 9, y: 19 } }]);
    again.pass(1);
    const seen = again.events('collapseSeen');
    expect(seen.map((e) => e.to)).toEqual([['p:2']]);
    expect(text(seen[0].data, 'p:2', { 'p:1': 'Bo' })).toMatch(/^Bo collapsed .+, and can't get up\.$/);
  });

  test('they can talk and be talked to, and the other comes to them; everything else is refused', () => {
    const t = coinsTown([down('p:1', { carrying: { kind: 'bread', count: 2 }, energy: full() }), { id: 'p:2', position: { x: 14, y: 5 } }]);
    t.pass(1);
    const refused = [t.attempt('moveTo', { playerId: 'p:1', destination: { x: 9, y: 9 } }), t.attempt('eat', { playerId: 'p:1', food: 'bread' }), t.attempt('drop', { playerId: 'p:1' }), t.attempt('sleep', { playerId: 'p:1' }), t.attempt('moveTo', { playerId: 'p:1', destination: null })];
    expect(refused.filter((why) => !/collapsed/.test(why))).toEqual([]);
    t.input('startConversation', { playerId: 'p:1', invitee: 'p:2' });
    const [c] = t.game.world.conversations.values();
    t.input('acceptInvite', { playerId: 'p:2', conversationId: c.id });
    const at = { ...t.p('p:1').position };
    for (let i = 0; i < 12; i++) t.pass(1000);
    expect([c.state()?.state, t.p('p:1').position]).toEqual(['talking', at]);
  });

  test('no energy left is the same collapse: they come round by themselves once they have lain a while, and are told', () => {
    const t = coinsTown([{ id: 'p:1', hunger: full(), energy: { value: 0.01, level: 2 }, body: freshBody() }, { id: 'p:2' }]);
    t.pass(MIN);
    expect([!!t.p('p:1').collapsed, t.p('p:1').sleep]).toEqual([true, undefined]);
    expect(t.events('fellAsleep')).toEqual([]);
    // Nobody plays them any more, and they stay for all that.
    t.p('p:1').lastInput = 0;
    const minutes = minutesUntil(t, () => !t.p('p:1').collapsed, 30);
    expect(minutes).toBeGreaterThan(5);
    expect(minutes).toBeLessThan(10);
    const told = t.events('cameRound', 'collapseSeen');
    expect(told.map((e) => [e.data.kind, e.to])).toEqual([['cameRound', ['p:1']], ['collapseSeen', ['p:2']]]);
    t.pass(1000);
    expect(t.p('p:1').collapsed).toBeUndefined();
  });

  test('hunger, cold and tiredness add up to it, where each alone does not', () => {
    const exhausted = { value: 10, level: 2 };
    expect([cantStand({ body: has('hypothermia', 70), energy: full() }), cantStand({ body: has('starvation', 70), energy: full() }), cantStand({ body: freshBody(), energy: exhausted })]).toEqual([false, false, false]);
    expect(cantStand({ body: { conditions: [conditionAt('hypothermia', 70), conditionAt('starvation', 70)] }, energy: exhausted })).toBe(true);
  });

  test('anyone near with empty arms and the strength can carry them, at half speed, and put them down; nobody on their feet can be carried', () => {
    const t = coinsTown([down('p:1'), { id: 'p:2', hunger: full(), body: freshBody() }, { id: 'p:3', body: freshBody() }]);
    t.pass(1);
    expect(t.attempt('lift', { playerId: 'p:2', other: 'p:3' })).toBe("Can't lift: standing");
    expect(t.attempt('lift', { playerId: 'p:2', other: 'p:1' })).toBe('done');
    expect(t.attempt('lift', { playerId: 'p:3', other: 'p:1' })).toBe("Can't lift: carried");
    expect(t.attempt('drop', { playerId: 'p:2' })).toBe("Can't drop: lifting");
    const start = { ...t.p('p:2').position };
    t.input('moveTo', { playerId: 'p:2', destination: { x: start.x, y: start.y + 8 } });
    for (let i = 0; i < 6; i++) t.pass(1000);
    const walked = t.p('p:2').position.y - start.y;
    expect(walked).toBeGreaterThan(1);
    expect(walked).toBeLessThan(4);
    expect(t.p('p:1').position).toEqual(t.p('p:2').position);
    t.input('moveTo', { playerId: 'p:2', destination: null });
    t.events();
    expect(t.attempt('layDown', { playerId: 'p:2' })).toBe('done');
    t.pass(1);
    expect([t.p('p:1').liftedBy, t.p('p:2').lifting]).toEqual([undefined, undefined]);
    expect(t.p('p:1').position).not.toEqual(t.p('p:2').position);
    const weak = coinsTown([down('p:1'), { id: 'p:2', hunger: { ...STARVING }, body: has('starvation', 70) }]);
    weak.pass(1);
    expect(weak.attempt('lift', { playerId: 'p:2', other: 'p:1' })).toBe("Can't lift: tooWeak");
  });

  test('they go through a door with who carries them, are put down if that one collapses too, and nobody can trade with them', () => {
    const t = coinsTown([down('p:1', { liftedBy: 'p:2', collapsed: { since: 0 }, coins: 9 }), { id: 'p:2', hunger: full(), body: freshBody(), energy: { value: 0.001, level: 2 }, lifting: 'p:1', coins: 9 }, { id: 'p:3', coins: 9 }]);
    t.p('p:2').inside = 'house' as any;
    settleLifting(t.game);
    expect(t.p('p:1').inside).toBe('house');
    delete t.p('p:2').inside;
    t.pass(MIN);
    expect([!!t.p('p:2').collapsed, t.p('p:1').liftedBy, t.p('p:2').lifting]).toEqual([true, undefined, undefined]);
    t.input('offerTrade', { playerId: 'p:3', to: 'p:1', offer: 'o', give: [{ what: 'coins', count: 1, when: 'now' }], want: [{ what: 'coins', count: 9, when: 'now' }], at: 0 });
    expect(t.game.world.offers).toEqual([]);
  });
});

describe('what they are told of dying', () => {
  test('town-0jt.1: getting worse wakes a sleeper, who sleeps on dies of it, and is awake at the arrival spot', () => {
    const t = coinsTown([{ id: 'p:1', hunger: { ...STARVING }, body: has('starvation', 29.9), energy: { value: 5 }, sleep: { on: 'ground', since: 0 } }]);
    t.pass(MIN);
    expect([of(t, 'p:1', 'wokeUp').map((e) => e.reason), t.p('p:1').outCold]).toEqual([['hungry'], undefined]);
    t.p('p:1').energy = meterAt(5);
    t.input('sleep', { playerId: 'p:1' });
    t.p('p:1').body = has('starvation', 99.9);
    t.events();
    t.pass(MIN);
    expect([of(t, 'p:1', 'died').length, t.p('p:1').outCold]).toEqual([1, undefined]);
  });

  test('town-0jt.1, criterion 7: at no health they die, told why, what is gone and what is not, and where they are', () => {
    const t = coinsTown([last('p:1', { coins: 12, carrying: { kind: 'wheat', count: 3 } })]);
    t.pass(1);
    const [died] = of(t, 'p:1', 'died');
    const { x, y } = t.p('p:1').position;
    expect(died).toMatchObject({ coins: 12, dropped: { kind: 'wheat', count: 3 }, at: { x, y } });
    expect(text(died, 'p:1')).toBe(
      `You starved to death. You dropped 3 wheat where you died. The 12 coins you had are gone. Your memories, your store, what the town keeps for you and your debts are as they were. You are in the town again, at (${x}, ${y}). Your needs and your body are those of someone new to the town, and what you felt is behind you.`,
    );
    expect(diedText({ coins: 1, at: { x: 2, y: 3 }, talking: true }, 'You spilled 2 water.')).toBe(
      'You starved to death. You spilled 2 water where you died. The 1 coin you had is gone. The conversation you were in is over. Your memories, your store, what the town keeps for you and your debts are as they were. You are in the town again, at (2, 3). Your needs and your body are those of someone new to the town, and what you felt is behind you.',
    );
    // It is a break-through, and first of what the tick told them.
    expect([guaranteed(died), endsActivity(died), stimulusOf(died)]).toEqual([true, false, null]);
  });

  test('town-0jt.1, criterion 7: who eats at the last moment lives, and who is eating as it runs out does not', () => {
    const bread = { carrying: { kind: 'bread', count: 2 } };
    const eats = coinsTown([starving('p:1', 0.1, { ...bread, eating: { breadLeft: 500 } })]);
    eats.pass(1000);
    expect([of(eats, 'p:1', 'died'), eats.p('p:1').carrying?.count, eats.p('p:1').body!.conditions[0].severity < 99.9]).toEqual([[], 1, true]);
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
  const stats = ({ hunger, social, energy, body, mood, unwellFor }: Partial<SerializedPlayer>) => structuredClone({ hunger, social, energy, body, mood, unwellFor });

  test.each([['in the morning', 0, 100], ['at night', DAY_MS - 1, undefined]])('town-0jt.1: their needs, body and mood are what one who enters for the first time has, %s, and nothing more is told of it', (_when, time, energy) => {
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
      other.input('join', { name: 'New', character: 'f1', description: '', tokenIdentifier: 'human new', rests: true, moods: true, body: freshBody() });
      const [arrival] = other.game.world.players.values();
      expect(died).toEqual(stats(arrival.serialize()));
      expect(died).toMatchObject({ hunger: full(), social: { value: 80, level: 0 }, body: freshBody(), mood: { feelings: [], level: 2 } });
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

    const invite = coinsTown([{ id: 'p:1', hunger: { ...STARVING }, body: has('starvation', 99) }, { id: 'p:2' }]);
    invite.input('startConversation', { playerId: 'p:2', invitee: 'p:1' });
    invite.p('p:1').body = has('starvation', 100 - 1e-6);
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
      t.p('p:1').body = has('starvation', 100 - 1e-6);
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
    const t = coinsTown([{ id: 'p:1', hunger: { ...STARVING }, body: freshBody(), position: { x: 9, y: 6 } }, { id: 'p:2', position: { x: 11, y: 6 } }], { things: [table], names: { 'p:1': 'Rosa', 'p:2': 'Bo' } });
    t.input('askToPlay', { playerId: 'p:1', to: 'p:2', sit: { thingId: 'table:1', chair: 0 } });
    t.input('askToPlay', { playerId: 'p:2', to: 'p:1', sit: { thingId: 'table:1', chair: 1 } });
    t.p('p:1').body = has('starvation', 100 - 1e-6);
    t.events();
    t.pass(1);
    const over = t.events('draughts').map((e) => text(e.data, e.to[0], { 'p:1': 'Rosa', 'p:2': 'Bo' }));
    expect(over.sort()).toEqual(['Bo beat you at draughts: you died.', 'You beat Rosa at draughts: Rosa died.']);
    expect([t.p('p:1').seat, t.game.takeDiff().savedDraughts]).toMatchObject([undefined, [{ pair: 'human p:1|human p:2' }]]);
  });

  test('town-0jt.1, criterion 13: without a body, as on an older CLI or built in, nobody weakens or dies', () => {
    const t = coinsTown([{ id: 'p:1', hunger: { ...STARVING } }, { id: 'p:9' }]);
    for (let i = 0; i < 300; i++) t.pass(MIN);
    expect(t.events('health', 'died', 'deathSeen')).toEqual([]);
    expect(['p:1', 'p:9'].map((id) => t.p(id).body)).toEqual([undefined, undefined]);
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
  for (let i = 0; i < 68; i++) step();
  const days = townDays(rows, 0, at).map((d) => characterDay(d, 'human p:1', String).health);
  // Day 1 has the 11 minutes until its end; day 2 the other 29, 16 dying, and the death.
  expect(days).toEqual([{ deaths: 0, weakMinutes: 11, dyingMinutes: 0 }, { deaths: 1, weakMinutes: 29, dyingMinutes: 16 }]);
  expect(rows.filter((r) => r.kind === 'death').map((r) => r.data)).toEqual([{ kind: 'death', playerId: 'p:1', character: 'human p:1', coins: 4, what: 'wheat', count: 3, day: 2 }]);
});
