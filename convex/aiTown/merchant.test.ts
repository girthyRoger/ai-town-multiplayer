// A visit of the merchant's in the engine, on the town's own map (town-3fb.18), and what treats do to mood (town-3fb.20). What the
// player API answers is in convex/merchant.test.ts.
import { DAY_MS, PHASES } from './clock';
import { EVERY_DAYS, FLUTE_OUT, PLAYS_FOR, Visit, isPlaying, nextVisit, priceAfter, standsAt, thingsWalking, walkingAt, waresFor } from './merchant';
import { STOP, WAY_IN, WAY_OUT, standOn } from './merchantPlace';
import { feelMeal, feelingsView, freshMood, strengthOf } from './mood';
import type { SerializedPlayer } from './player';
import { map, person, placedTown } from './placedTown.forTests';
import type { SerializedWorld } from './world';
import { TREATS } from './treats';

const RUNNING = { id: 5, firstDay: 1, days: 168, score: 'goodDays' as const };
const [MORNING, AFTERNOON] = PHASES.map((p) => p.ms);
/** The moment a day of the chapter begins. */
const dawn = (day: number) => (day - 1) * DAY_MS;

/** The town just before the morning of a visit. */
function town({ people = [person('p:1', 20, 10)], world = {} }: { people?: SerializedPlayer[]; world?: Partial<SerializedWorld> } = {}) {
  const t = placedTown(people, { world: { chapter: RUNNING, clock: { time: dawn(EVERY_DAYS) - 1000 }, ...world } });
  let now = t.now();
  const told: any[] = [];
  const { game } = t;
  /** So many seconds, in ticks of a quarter of one. `each`: looked at after every one. */
  const pass = (seconds: number, each: () => void = () => {}) => {
    for (let i = 0; i < seconds * 4; i++) {
      game.beginStep(now);
      game.tick((now += 250));
      told.push(...game.events.splice(0).map((e) => e.data));
      each();
    }
  };
  const visit = () => game.world.merchant?.visit as Visit | undefined;
  /** Until something is so; how many seconds it took. */
  const until = (so: () => boolean, most = 400) => {
    for (let s = 0; s < most; s++) {
      if (so()) return s;
      pass(1);
    }
    throw new Error('never');
  };
  const clockTo = (time: number) => void (game.world.clock.time = time);
  /** What was told or logged of these kinds since last asked for. */
  const events = (...kinds: string[]) => {
    const those = told.filter((e) => kinds.includes(e.kind));
    told.length = 0;
    return those;
  };
  return { ...t, pass, visit, until, clockTo, events };
}

test('a visit: in from the west as the seventh morning begins, stopping before the public house in about a minute, and out by the east the next', () => {
  const t = town();
  t.pass(2);
  expect(t.events('merchant')).toMatchObject([{ what: 'coming' }]);
  expect(t.visit()).toMatchObject({ state: 'coming' });
  const cells = new Set<string>();
  const walk = (seconds: number) => t.pass(seconds, () => thingsWalking(t.game.world, map).forEach(({ cells: [c] }) => cells.add(String(c))));
  walk(3);
  const took = t.until(() => t.visit()!.state === 'selling');
  expect([took > 40, took < 100, standsAt(t.game.world)]).toEqual([true, true, STOP]);
  // The horse has followed to where it stands.
  expect(t.visit()!.way.slice(-3)).toEqual([[33, 25], [32, 25], [31, 25]]);
  expect(t.events('merchant')).toMatchObject([{ what: 'selling', spot: STOP }]);
  for (const [x, y] of standOn(STOP)) expect(t.game.worldMap.objectTiles.some((layer) => layer[x][y] !== -1)).toBe(true);
  // They walked on open ground alone, from the edge on.
  const way = t.visit()!.way.filter(([x]) => x >= 0);
  expect(way[0]).toEqual([WAY_IN.at.x, WAY_IN.at.y]);
  expect(way.filter(([x, y]) => map.objectTiles.some((layer) => layer[x][y] !== -1))).toEqual([]);

  t.clockTo(dawn(EVERY_DAYS) + MORNING + AFTERNOON + PHASES[2].ms - 500);
  t.pass(2);
  expect(t.events('merchant')).toMatchObject([{ what: 'night', spot: STOP }]);
  t.clockTo(dawn(EVERY_DAYS + 1) - 500);
  t.pass(2);
  expect([t.visit()!.state, standsAt(t.game.world)]).toEqual(['leaving', undefined]);
  expect(t.events('merchantLeft')).toMatchObject([{ wares: Object.keys(TREATS).map((what) => ({ what, brought: 1, left: 1 })) }]);
  let last = walkingAt(t.game.world)!;
  const out = () => {
    last = walkingAt(t.game.world) ?? last;
    return !t.visit();
  };
  const left = t.until(out);
  expect([left > 40, left < 110, Math.round(last.merchant.x) > WAY_OUT.at.x, last.merchant.y]).toEqual([true, true, true, WAY_OUT.at.y]);
  // Nobody bought anything: it is cheaper next time.
  expect(t.game.world.merchant).toMatchObject({ prices: expect.arrayContaining([{ kind: 'lollipop', price: 8 }, { kind: 'wrapped gift', price: 24 }]) });
  expect(nextVisit(t.game.world)).toBe(14);
});

test('they come in no chapter that is won by coins, on no other day, and in none that has ended', () => {
  const others: Array<Partial<SerializedWorld>> = [{ chapter: { id: 5, firstDay: 1, days: 168 } }, { clock: { time: dawn(6) - 1000 } }, { chapter: { ...RUNNING, ended: true } }, { chapter: undefined }];
  for (const world of others) {
    const t = town({ world });
    t.pass(3);
    expect([t.visit(), t.events('merchant')]).toEqual([undefined, []]);
  }
});

test('one who stands in the way can\'t hold them up: a narrow place is walked past, and a new chapter sends them off', () => {
  const free = town();
  free.until(() => free.visit()?.state === 'selling');
  const { way } = free.visit()!;
  // On every cell of the way over the bridge.
  const bridge = way.filter(([x]) => x >= 17 && x <= 22);
  const people = bridge.map(([x, y], i) => person(`p:${i + 1}`, x, y));
  const t = town({ people });
  const took = t.until(() => t.visit()?.state === 'selling');
  expect(took).toBeLessThan(150);
  expect(people.map(({ id, position }) => t.p(id).position.x === position.x)).toEqual(people.map(() => true));
  t.input('endChapter', {});
  t.input('startChapter', { score: 'goodDays' });
  t.pass(1);
  expect(t.visit()!.state).toBe('leaving');
  t.until(() => !t.visit());
  expect(t.game.world.merchant).toMatchObject({ prices: [] });
});

test('with someone or goods where they would stand, they stop at the nearest place that is free', () => {
  const stack = { id: 'stack:33,25', kind: 'wood', count: 1, x: 33, y: 25 };
  for (const more of [{ people: [person('p:1', 31, 25)] }, { world: { stacks: [stack] } }]) {
    const t = town(more);
    t.until(() => t.visit()?.state === 'selling');
    const at = standsAt(t.game.world)!;
    expect(at).not.toEqual(STOP);
    expect(Math.hypot(at.x - STOP.x, at.y - STOP.y)).toBeLessThan(8);
  }
});

test('what is built across the way is walked round', () => {
  const free = town();
  free.until(() => free.visit()?.state === 'selling');
  // Things on some cells of the way, before the bridge.
  const blocked = [5, 9, 13].map((i) => free.visit()!.way.filter(([x]) => x >= 0)[i]);
  const t = town();
  t.pass(2);
  for (const [x, y] of blocked) t.game.worldMap.objectTiles[0][x][y] = 1;
  t.until(() => t.visit()?.state === 'selling');
  const walked = new Set(t.visit()!.way.map(String));
  expect(blocked.filter((c) => walked.has(String(c)))).toEqual([]);
});

test('they play the flute now and then, those near who are awake are told, and more often from the evening on', () => {
  const near = person('p:1', 31, 27);
  const t = town({ people: [near, person('p:2', 5, 40), person('p:3', 30, 27, { sleep: { on: 'ground', since: 0 }, energy: { value: 10 } })] });
  t.until(() => t.visit()?.state === 'selling');
  t.events();
  const wait = t.visit()!.flute.left;
  expect(wait).toBeGreaterThan(7 * 60_000);
  t.visit()!.flute.left = 200;
  t.pass(1);
  expect(t.events('merchantPlays')).toMatchObject([{ viewer: 'p:1', spot: standsAt(t.game.world) }]);
  expect(isPlaying(t.visit()!)).toBe(false);
  t.pass(FLUTE_OUT / 1000);
  expect(isPlaying(t.visit()!)).toBe(true);
  t.pass((PLAYS_FOR + FLUTE_OUT) / 1000);
  expect(t.visit()!.flute.playing).toBeUndefined();
  t.clockTo(dawn(EVERY_DAYS) + MORNING + AFTERNOON + 1000);
  t.pass(1);
  expect(t.visit()!.flute.left).toBeLessThanOrEqual(6 * 60_000);
});

test('one of each candy and one gift for everyone who has been in the town since, a pot of tea for every four', () => {
  const t = town({ world: { merchant: { chapter: 5, been: ['a', 'b', 'c', 'd'], prices: [{ kind: 'lollipop', price: 13 }] } } });
  t.pass(2);
  expect(t.visit()!.wares.map(({ kind, brought, price }) => [kind, brought, price])).toEqual([['rock candy', 5, 10], ['lollipop', 5, 13], ['chocolate', 5, 10], ['candy cane', 5, 10], ['pot of tea', 2, 20], ['wrapped gift', 5, 30]]);
});

test('sold out it costs a quarter more next time, with most of it left a fifth less, and never under half of the first price', () => {
  const [candy] = waresFor(4, []);
  expect([0, 1, 2, 3, 4].map((left) => priceAfter({ ...candy, left }))).toEqual([13, 10, 10, 8, 8]);
  expect(priceAfter({ ...candy, price: 6 })).toBe(5);
  expect(priceAfter({ ...candy, price: 5 })).toBe(5);
});

describe('treats and mood (town-3fb.20)', () => {
  test('of several only the strongest counts, and is told of', () => {
    const mood = freshMood();
    expect(feelMeal(mood, 'ateLollipop', 'lollipop')).toEqual({ started: true });
    expect(feelMeal(mood, 'ateChocolate', 'chocolate')).toMatchObject({ started: true, under: true });
    expect(strengthOf(mood.feelings)).toBe(5);
    expect(feelMeal(mood, 'sharedTea', 'pot of tea', ['Bo'])).toEqual({ started: true });
    expect(feelMeal(mood, 'gotGift', 'wrapped gift', ['Bo'])).toMatchObject({ under: true });
    expect(strengthOf(mood.feelings)).toBe(10);
    expect(feelingsView(mood).filter((f) => /candy|lollipop|chocolate|tea|gift/.test(f.text))).toHaveLength(1);
    expect(strengthOf([...mood.feelings, { kind: 'ateBread' }])).toBe(20);
  });

  test('the same one day after day wears thin as a food does, each candy by itself, and gifts given and got as one', () => {
    const mood = freshMood();
    const day = () => void (mood.feelings = []);
    const lifts = (['ateLollipop', 'ateLollipop', 'ateLollipop', 'ateLollipop'] as const).map((kind) => {
      feelMeal(mood, kind, 'lollipop');
      const lift = strengthOf(mood.feelings);
      day();
      return lift;
    });
    expect(lifts.every((l, i) => i === 0 || l <= lifts[i - 1])).toBe(true);
    expect(lifts[3]).toBeLessThan(5);
    feelMeal(mood, 'ateChocolate', 'chocolate');
    expect(strengthOf(mood.feelings)).toBe(5);
    day();
    feelMeal(mood, 'gaveGift', 'wrapped gift', ['Bo']);
    expect(feelMeal(mood, 'gotGift', 'wrapped gift', ['Bo'])).toEqual({ started: false, worn: 'nothing' });
  });
});
