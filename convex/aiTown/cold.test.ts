// A hard winter that is on (cold.ts, winterWork.ts): how cold each place is, what that does to whoever is there, what the frost
// stops, and dying in it, run by the engine.
import { changedRows, SOIL_BLOCKS, byKey } from './asOf';
import { DAY_MS, phaseStart } from './clock';
import { COMES_BACK_ABOVE, DEGREES, MILD, Shelter, shelterOf, stepWarmth, temperatureTold, warmthState } from './cold';
import { coinsTown } from './coinsTown.forTests';
import { handSpeed } from './practice';
import { Body, conditionAt, freshBody } from './body';
import { meterAt } from './needs';
import { WAKES, tellsAll } from './cold.forTests';
import { PUBLIC_HOUSE_ID, runDownState } from './publicHouse';
import { plotOf, sow } from './soil';
import type { SerializedPlayer } from './player';
import type { SerializedWorld } from './world';
import type { ThingDef } from './things';
import { WINTER_DAYS } from './winter';

const MIN = 60_000;
const DAY = 45;
const morningOf = (day: number) => ({ time: (day - 1) * DAY_MS });
const nightOf = (day: number) => ({ time: (day - 1) * DAY_MS + phaseStart('night') });
const NAMES = { 'p:1': 'Ada', 'p:2': 'Bo', 'p:3': 'Cy' };
const FED = { value: 100, level: 0 };
const someone = (id: string, extra: Partial<SerializedPlayer> = {}) => ({ id, body: freshBody(), hunger: { ...FED }, ...extra });

/** A town on a day of a chapter for which a winter is announced. `begun`: it was on already as the engine started. */
function winterTown(players: Array<Partial<SerializedPlayer> & { id: string }>, { day = DAY, clock = morningOf(day), begun = day > DAY, world = {}, ...opts }: { day?: number; clock?: { time: number }; begun?: boolean; world?: Partial<SerializedWorld>; soil?: any; things?: ThingDef[]; placed?: any } = {}) {
  const t = coinsTown(players, { names: NAMES, world: { clock, chapter: { id: 5, firstDay: 1, days: 168, score: 'goodDays' }, winter: { day: DAY, people: 3, ...(begun ? { begun } : {}) }, ...world }, ...opts });
  /** Minutes until a check holds, up to `most`; who is about stays fed and awake. */
  const until = (done: () => boolean, most: number, fed = true) => {
    for (let s = 1; s <= most * 60; s++) {
      if (fed) for (const p of t.game.world.players.values()) { p.hunger = { ...FED }; if (!p.sleep) p.energy = { ...FED }; }
      t.pass(1000);
      if (done()) return Math.round(s / 60);
    }
    return Infinity;
  };
  return { ...t, until };
}
const kinds = (t: { events: ReturnType<typeof coinsTown>['events'] }, ...of: string[]) => t.events(...of).map((e) => ({ ...e.data, to: e.to }) as any);

describe('places', () => {
  const pit = (area?: string): ThingDef => ({ id: `fire-pit${area ?? ''}`, kind: 'fire pit', cells: [[5, 5]], ...(area ? { area } : {}) });
  const lit = (...ids: string[]) => new Map(ids.map((id) => [id, { id, burnsFor: MIN }]));
  const at = (x: number, extra: object = {}) => ({ position: { x, y: 5 }, ...extra });

  test('the shelter and the fires there are say how cold it is, by day and in the dark', () => {
    const [out, fireplace, stove] = [pit(), { ...pit('house:1'), kind: 'fireplace' }, { ...pit(PUBLIC_HOUSE_ID), kind: 'stove' }];
    const cases: Array<[object, ThingDef, boolean, Shelter]> = [
      [at(6), out, false, 'open'],
      [at(6), out, true, 'fire'],
      [at(11), out, true, 'open'],
      [at(6, { sleep: { on: 'lean-to' } }), out, false, 'leanTo'],
      [at(6, { sleep: { on: 'lean-to' } }), out, true, 'leanToByFire'],
      [at(6, { inside: 'house:1' }), out, true, 'building'],
      // A fire warms all of its building, on either floor.
      [at(19, { inside: 'house:1' }), fireplace, true, 'heated'],
      [at(19, { inside: 'house:1:upstairs' }), fireplace, true, 'heated'],
      [at(6, { inside: 'house:2' }), fireplace, true, 'building'],
      [at(6, { inside: PUBLIC_HOUSE_ID }), stove, true, 'publicHouse'],
    ];
    for (const [who, thing, isLit, shelter] of cases) expect(shelterOf(who as any, [thing], isLit ? lit(thing.id) : new Map())).toBe(shelter);
    // Run-down, the public house is as cold with its stove lit as any building with no fire.
    const runDown = new Map([...lit(stove.id), [PUBLIC_HOUSE_ID, runDownState()]]);
    expect(shelterOf(at(6, { inside: PUBLIC_HOUSE_ID }) as any, [stove], runDown)).toBe('runDown');
    expect(DEGREES.runDown).toEqual(DEGREES.building);
    expect(temperatureTold('runDown', nightOf(1), true, runDown).text).toBe('It is -5 °C in here, and -15 °C out in the open. The public house is run-down, and holds no heat until it is repaired. Anyone can repair it from outside with wood and bare hands: 30 in all, 30 still wanted.');
    const none = new Map();
    expect(Object.entries(DEGREES).map(([k, { day, dark }]) => `${k} ${day} ${dark}`)).toEqual(['open 0 -15', 'fire 10 -5', 'leanTo 5 -10', 'leanToByFire 15 0', 'building 10 -5', 'publicHouse 10 8', 'runDown 10 -5', 'heated 18 18']);
    expect([temperatureTold('open', morningOf(1), true, none).text, temperatureTold('heated', nightOf(1), true, none).text]).toEqual(['It is 0 °C here, out in the open.', 'It is 18 °C in here, with a fire lit, and -15 °C out in the open.']);
    // Outside a winter nobody would cool anywhere, and nowhere is colder than out in the open.
    for (const at of ['day', 'dark'] as const) for (const place of Object.values(MILD)) expect(place[at]).toBeGreaterThanOrEqual(Math.max(COMES_BACK_ABOVE, MILD.open[at]));
    expect(temperatureTold('building', nightOf(1), false, none).text).toBe('It is 20 °C in here, with no fire lit, and 18 °C out in the open.');
  });

  test('warm people are cold after 13 minutes in the open by day and freezing after 20; a fire indoors warms them in 10; the public house stops them freezing, no more', () => {
    const minutes = (from: number, shelter: Shelter, to: string, clock = morningOf(1)) => {
      const warmth = meterAt(from);
      for (let m = 1; m <= 60; m++) {
        stepWarmth(warmth, shelter, clock, MIN);
        if (warmthState(warmth) === to) return m;
      }
      return Infinity;
    };
    expect([minutes(100, 'open', 'cold'), minutes(100, 'open', 'freezing'), minutes(100, 'open', 'freezing', nightOf(1))]).toEqual([14, 20, 8]);
    expect([minutes(0, 'heated', 'warm'), minutes(100, 'fire', 'cold'), minutes(100, 'building', 'cold')]).toEqual([6, Infinity, Infinity]);
    expect([minutes(0, 'publicHouse', 'cold', nightOf(1)), minutes(0, 'publicHouse', 'warm'), minutes(45, 'open', 'freezing')]).toEqual([4, Infinity, 6]);
  });
});

describe('the winter comes and goes', () => {
  test('on its day everyone is told once, and 14 days later that it is over; until then nobody has warmth', () => {
    const t = winterTown([someone('p:1'), someone('p:2')], { day: DAY - 1, clock: { time: morningOf(DAY).time - 2000 } });
    expect(t.p('p:1').warmth).toBeUndefined();
    t.pass(1500);
    expect(kinds(t, 'winterNews')).toEqual([]);
    t.pass(1500);
    t.pass(1500);
    expect(kinds(t, 'winterNews', 'timeOfDay')).toEqual([expect.objectContaining({ phase: 'morning' }), { kind: 'winterNews', what: 'came', to: ['p:1', 'p:2'] }]);
    expect(t.p('p:1').warmth!.value).toBeLessThan(100);
    t.game.world.moveClock(WINTER_DAYS * DAY_MS);
    t.pass(1000);
    t.pass(1000);
    expect(kinds(t, 'winterNews')).toEqual([{ kind: 'winterNews', what: 'over', to: ['p:1', 'p:2'] }]);
    expect(t.p('p:1').warmth).toBeUndefined();
  });

  test('crops, bushes, fishing and the work on the soil stand still while it is on, and go on afterwards from where they were', () => {
    const things: ThingDef[] = [{ id: 'bush', kind: 'berry bush', cells: [[3, 3]] }, { id: 'spot', kind: 'fishing spot', cells: [[9, 6]] }];
    const plot = plotOf(8, 5, { is: 'growing', crop: 'wheat', age: 5000, water: 9e6 }, { character: 'human p:1', name: 'Ada' });
    const t = winterTown([someone('p:1'), someone('p:2', { crafting: { doing: 'fishing', thingId: 'spot', done: 0, seed: 1, left: 9e6, wait: 9e6 } as any })], { things, soil: [plot, plotOf(7, 5, sow('wheat'), plot.owner)] });
    const cell = () => [...t.game.world.soil.values()].find((p) => p.x === 8)!.cell as any;
    t.game.takeDiff();
    t.pass(MIN);
    expect(kinds(t, 'fished')).toHaveLength(0); // Told as it came, with the first tick.
    expect(t.p('p:2').crafting).toBeUndefined();
    expect([cell().age, t.game.world.things.get('bush')]).toEqual([5000, { id: 'bush', berries: 0, frozen: true }]);
    // Nor is any row of the soil written while nothing changes in it, and what is read from the saved ones is the same.
    expect(changedRows(SOIL_BLOCKS, t.game.savedRows.soil, byKey(SOIL_BLOCKS, t.game.world.rows().soil))).toEqual({ put: [], gone: [] });
    const refused = [t.attempt('water', { playerId: 'p:1' }), t.attempt('plant', { playerId: 'p:1', crop: 'wheat' }), t.attempt('till', { playerId: 'p:1' }), t.attempt('fish', { playerId: 'p:2', seed: 1 })];
    expect(refused.map((r) => /frozen/.test(r))).toEqual([true, true, true, true]);
    t.input('callOffWinter');
    t.pass(MIN);
    expect([cell().age, t.game.world.things.get('bush')]).toEqual([5000 + MIN, undefined]);
    expect(changedRows(SOIL_BLOCKS, t.game.savedRows.soil, byKey(SOIL_BLOCKS, t.game.world.rows().soil))).toEqual({ put: [], gone: [] });
  });

  test('a host can move one that is on: it lifts, everyone is told to when, and it comes again on that day', () => {
    const t = winterTown([someone('p:1')], { day: DAY + 2 });
    t.input('announceWinter', { day: 60, people: 3 });
    t.pass(1000);
    expect(kinds(t, 'winterNews')).toEqual([{ kind: 'winterNews', what: 'over', next: 60, to: ['p:1'] }]);
    expect([t.game.world.winter, t.p('p:1').warmth]).toEqual([{ day: 60, people: 3, was: DAY }, undefined]);
  });
});

describe('who is cold', () => {
  test('is told so once each time, and woken by it, works more slowly, and is in lower spirits', () => {
    const t = winterTown([someone('p:1', { sleep: { on: 'ground', since: 0 }, energy: { value: 0 }, warmth: { value: 50.1, level: 0 }, mood: { feelings: [], level: 2 } })], { day: DAY + 1 });
    const fast = handSpeed({}, 'chopping');
    t.until(() => t.p('p:1').warmth!.level === 1, 2);
    expect(kinds(t, 'warmth', 'wokeUp', 'feeling')).toEqual([
      { kind: 'warmth', playerId: 'p:1', state: 'cold', was: 'warm', to: ['p:1'] },
      expect.objectContaining({ kind: 'wokeUp', reason: 'cold' }),
    ]);
    expect([t.p('p:1').sleep, t.p('p:1').mood!.feelings.map((f) => f.kind), fast / handSpeed(t.p('p:1'), 'chopping')]).toEqual([undefined, ['cold'], 1.25]);
    expect(t.until(() => t.p('p:1').warmth!.level === 2, 20)).toBe(7);
    expect([t.p('p:1').mood!.feelings.map((f) => f.kind), fast / handSpeed(t.p('p:1'), 'chopping')]).toEqual([['freezing', 'ill'], 1.5]);
    expect(tellsAll(t.events('warmth'))).toEqual(['You are freezing: work takes you half as long again, and your mood is a lot lower.']);
  });

  test('left outdoors, fed: cold after 13 minutes, freezing after 20; the cold in the body is moderate at 20, severe at 30 with frostbite, extreme at 40, when they collapse, and kills at 60', () => {
    const t = winterTown([someone('p:1'), someone('p:2', { inside: 'house', position: { x: 2, y: 2 } })], { day: DAY + 1 });
    const at: Record<string, number> = {};
    for (let m = 0.25; t.p('p:1'); m += 0.25) {
      for (const id of ['p:1', 'p:2']) Object.assign(t.p(id), { hunger: { ...FED }, energy: { ...FED }, lastInput: 1e15 });
      t.pass(MIN / 4);
      for (const { data, to } of t.game.events as any[]) {
        if (!to.includes('p:1')) continue;
        const name = data.kind === 'warmth' ? data.state : data.kind === 'condition' ? `${data.condition} ${data.stage}` : ['collapsed', 'died'].includes(data.kind) ? data.kind : undefined;
        if (name) at[name] ??= Math.round(m);
      }
      t.events();
      if (m > 70) break;
    }
    const near = (name: string, minutes: number) => expect([name, Math.abs(at[name] - minutes) <= 2]).toEqual([name, true]);
    Object.entries({ cold: 13, 'hypothermia 0': 13, freezing: 20, 'hypothermia 1': 20, 'hypothermia 2': 30, 'frostbite 1': 30, 'hypothermia 3': 40, collapsed: 40, died: 60 }).forEach(([name, minutes]) => near(name, minutes));
  });

  test('hypothermia falls by a lit fire, about as fast as it rose; frostbite stays when they are warm, and heals over days', () => {
    const bitten: Body = { conditions: [conditionAt('hypothermia', 50), conditionAt('frostbite', 40, 'hands')] };
    const t = winterTown([someone('p:1', { body: bitten, warmth: meterAt(100) })], { day: DAY + 1, things: [{ id: 'fire-pit:1', kind: 'fire pit', cells: [[9, 6]] }], world: { things: [{ id: 'fire-pit:1', burnsFor: 1e9 }] as any } });
    t.until(() => false, 10);
    const [cold, frost] = t.p('p:1').body!.conditions;
    expect([Math.round(cold.severity), frost.severity > 38]).toEqual([25, true]);
    t.until(() => false, 15);
    expect(t.p('p:1').body!.conditions.map((c) => [c.kind, c.where])).toEqual([['frostbite', 'hands']]);
    expect(t.until(() => !t.p('p:1').body!.conditions.length, 9 * 60)).toBeLessThan(4 * 60);
  });

  test('outside a winter nobody gets it, and what they have falls', () => {
    const t = winterTown([someone('p:1', { body: { conditions: [conditionAt('hypothermia', 50)] } }), someone('p:2')], { day: DAY - 3 });
    t.until(() => false, 10);
    expect([Math.round(t.p('p:1').body!.conditions[0].severity), t.p('p:2').body]).toEqual([25, freshBody()]);
  });
});

describe('dying in the winter', () => {
  const HOUSE = { id: 'house:3,12', kind: 'house', x: 3, y: 12, owner: { character: 'human p:1', name: 'Ada' }, idleFor: 0, asOf: morningOf(DAY + 3).time };
  const dying = (severity: number) => winterTown(
    [someone('p:1', { body: { conditions: [conditionAt('hypothermia', severity)] }, warmth: meterAt(5), carrying: { kind: 'wood', count: 3 }, coins: 7 }), someone('p:2', { warmth: meterAt(100) }), someone('p:3', { warmth: meterAt(100), sleep: { on: 'ground', since: 0 }, energy: { value: 0 } })],
    { day: DAY + 3, placed: [HOUSE] },
  );

  test('everyone awake is told who is dying of what, and where', () => {
    const t = dying(84.9);
    t.until(() => t.p('p:1').body!.conditions[0].stage === 3, 2);
    const told = t.events('winterNews');
    expect([told.map((e) => e.to), tellsAll(told)]).toEqual([[['p:2']], ['Ada is dying of the cold, at (9, 5).']]);
  });

  test('they are out of the town until the next chapter, everyone is told, what they carried lies there, and what they built is given up', () => {
    const t = dying(99.99999);
    t.pass(1000);
    expect(t.p('p:1')).toBeUndefined();
    const news = t.game.events.filter((e) => e.data.kind === 'winterNews');
    expect([news.map((e) => e.to), tellsAll(news)]).toEqual([[['p:2', 'p:3']], ['Ada has died of the cold, at (9, 5), and is gone until the next chapter.']]);
    expect(tellsAll(t.game.events.filter((e) => e.data.kind === 'died'))[0]).toBe('You froze to death. You dropped 3 wood where you died. The 7 coins you had are gone. Your memories, your store, what the town keeps for you and your debts are as they were. Whoever dies in the hard winter is gone until the next chapter: you are out of the town, and can come back when that starts.');
    expect(t.game.events.some((e) => e.data.kind === 'deathSeen')).toBe(false);
    expect(t.game.world.winter!.dead).toEqual([{ character: 'human p:1', name: 'Ada', day: DAY + 3, of: 'cold' }]);
    expect([...t.game.world.stacks.values()].map(({ kind, count }) => [kind, count])).toEqual([['wood', 3]]);
    expect(t.game.keptCoins).toEqual([expect.objectContaining({ character: 'human p:1', coins: 0, gone: { chapter: 5, day: DAY + 3, of: 'cold' } })]);
    t.pass(1000);
    expect(t.game.world.placed.get(HOUSE.id)?.owner).toBeUndefined();
  });

  test('hunger kills too, and outside a winter whoever dies is back in the town as before', () => {
    const starved = (begun: boolean) => {
      const t = winterTown([someone('p:1', { body: { conditions: [conditionAt('starvation', 99.99999)] }, hunger: { value: 0, level: 2 } })], { day: begun ? DAY + 3 : DAY - 3 });
      t.pass(1000);
      return [!!t.p('p:1'), t.game.world.winter!.dead?.map((d) => d.of)];
    };
    expect([starved(true), starved(false)]).toEqual([[false, ['hunger']], [true, undefined]]);
  });
});

test('what of it gets through to someone whatever they are at', () => {
  expect(WAKES).toEqual({ 'warm cold': true, 'cold freezing': true, 'freezing cold': false, 'cold warm': false, winterNews: true });
});
