// Looking after someone who has collapsed, and being ill (town-0jt.6): feeding them (feeding.ts), laying them in a bed (lifting.ts), what rest in one
// heals (body.ts), lying in by day (rest.ts), and what all of it does to spirits (mood.ts).
import { NOW, coinsTown as townOf } from './coinsTown.forTests';
import { Body, ConditionKind, conditionAt, conditionsTold, freshBody } from './body';
import { DAY_MS } from './clock';
import { EventData, tellEvent } from './eventLog';
import { ANY_BED, bedToLayIn } from './lifting';
import { BY, BEDS, HEARTH, homesTown, inRoom } from './homesTown.forTests';
import { freshMood } from './mood';
import { bedOf } from './rest';
import { SerializedPlayer } from './player';
import { CARE_CONTRACT } from '../contract';
import { character, feed, layDown, lift, look, moveTo, sleep, stop } from '../town';

const MIN = 60_000;
const coinsTown = (...args: Parameters<typeof townOf>) => {
  const t = townOf(...args);
  /** Minutes until a check holds, up to `most`. */
  const until = (done: () => boolean, most: number) => {
    for (let i = 1; i <= most; i++) {
      t.pass(MIN);
      if (done()) return i;
    }
    return Infinity;
  };
  return { ...t, until };
};
const severityOf = (body: Body, kind: ConditionKind, where?: string) => body.conditions.find((c) => c.kind === kind && c.where === where)?.severity ?? 0;
const full = () => ({ value: 100, level: 0 });
const STARVING = { value: 0, level: 2 };
const has = (kind: ConditionKind, severity: number, where?: 'hands' | 'feet') => ({ conditions: [conditionAt(kind, severity, where)] });
const bread = (count = 2) => ({ kind: 'bread', count });
type Start = Partial<SerializedPlayer> & { id: string };
/** Collapsed from hunger, and able to feel it. */
const hungry = (extra: Partial<SerializedPlayer> = {}): Start => ({ id: 'p:1', hunger: { ...STARVING }, energy: full(), body: has('starvation', 86), mood: freshMood(), ...extra });
const helper = (extra: Partial<SerializedPlayer> = {}): Start => ({ id: 'p:2', hunger: full(), energy: full(), body: freshBody(), mood: freshMood(), ...extra });
const names: Record<string, string> = { 'p:1': 'Bo', 'p:2': 'Ada', 'p:3': 'Rosa' };
const text = (data: EventData, me = 'p:1') => tellEvent(1, { at: 0, data } as any, me, (playerId) => ({ playerId, name: names[playerId] }), 0, { bandsOnly: true, contract: CARE_CONTRACT } as any).text as string;
const kinds = (p: { mood?: { feelings: Array<{ kind: string }> } }) => p.mood!.feelings.map((f) => f.kind);

describe('feeding', () => {
  test('hunger alone has someone collapse, told from what; fed, they come round, and unfed they die when they always would have', () => {
    const start = () => coinsTown([hungry({ body: has('starvation', 84.9) }), helper({ carrying: bread() })], { names });
    const t = start();
    t.pass(MIN);
    expect(t.events('collapsed').map((e) => text(e.data))).toEqual(['You have collapsed from hunger: you are too weak to stand. You can look, listen and speak, and nothing else.']);
    expect(t.attempt('feed', { playerId: 'p:2', other: 'p:1' })).toBe('done');
    expect([t.p('p:2').carrying?.count, t.p('p:1').hunger!.value]).toEqual([1, 100]);
    const back = t.until(() => !t.p('p:1').collapsed, 60);
    expect(back).toBeLessThan(10);
    expect(t.events('cameRound').map((e) => text(e.data))).toEqual([expect.stringMatching(/^You have come round, and can stand again\. /)]);
    // 15 of severity are left of the 112 minutes that it takes in all.
    const unfed = start();
    expect(unfed.until(() => unfed.events('died').length > 0, 60)).toBe(17);
  });

  test('it is a meal in every way, out of the arms of either; who is fed alone is told, by whom, of what and how it lifts them', () => {
    const t = coinsTown([hungry({ collapsed: { since: NOW }, carrying: { kind: 'pumpkin pie', count: 1 } }), helper({ carrying: bread() }), { id: 'p:3' }], { names });
    t.events();
    t.input('feed', { playerId: 'p:2', other: 'p:1' });
    t.p('p:1').hunger = { ...STARVING };
    t.input('feed', { playerId: 'p:2', other: 'p:1', food: 'pumpkin pie' });
    const all = t.events();
    const [told, logged] = ['fed', 'foodEaten'].map((kind) => all.filter((e) => e.data.kind === kind));
    expect(told.map((e) => e.to)).toEqual([['p:1'], ['p:1']]);
    expect(told.map((e) => text(e.data))).toEqual([
      'Ada fed you a bread. You are no longer hungry. You ate a bread: it lifts your mood somewhat.',
      'Ada fed you a pumpkin pie that you carry. You are no longer hungry. You ate a pumpkin pie: it lifts your mood somewhat.',
    ]);
    expect([t.p('p:1').carrying, t.p('p:2').carrying?.count, kinds(t.p('p:1'))]).toEqual([undefined, 1, expect.arrayContaining(['ateBread', 'atePumpkinPie', 'rescued'])]);
    expect(logged.map((e) => (e.data as any).what)).toEqual(['pumpkin pie']);
  });

  test('nobody on their feet is fed, nor by one who is down, too far, or has nothing', () => {
    const t = coinsTown([hungry({ body: freshBody() }), helper({ carrying: bread() }), { id: 'p:3', position: { x: 15, y: 15 }, carrying: bread() }], { names });
    const as = (playerId: string, more = {}) => t.attempt('feed', { playerId, other: 'p:1', ...more });
    expect(as('p:2')).toBe("Can't feed: standing");
    t.p('p:1').collapsed = { since: NOW };
    expect([as('p:3'), as('p:2', { food: 'fish stew' }), as('p:1')]).toEqual(["Can't feed: apart", "Can't feed: noFood", expect.stringMatching(/collapsed/)]);
    t.p('p:1').hunger = full();
    expect(as('p:2')).toBe("Can't feed: full");
  });
});

describe('beds', () => {
  const bed = (id: string, x: number, kind = 'bed') => ({ id, kind, cells: [[x, 4], [x, 3]] as Array<[number, number]> });
  const row = (id: string, x: number, who?: string, price?: number) => ({ id, kind: 'bed', x, y: 3, ...(who ? { owner: { character: `human ${who}`, name: names[who] } } : {}), ...(price === undefined ? {} : { price }), asOf: 0 });
  const down = (extra: Partial<SerializedPlayer> = {}) => hungry({ collapsed: { since: NOW }, liftedBy: 'p:2', position: { x: 10, y: 5 }, ...extra });
  const carrier = (extra: Partial<SerializedPlayer> = {}) => helper({ lifting: 'p:1', position: { x: 10, y: 5 }, ...extra });
  const why = (who: string | undefined, price?: number, more: Start[] = []) => {
    const t = coinsTown([down(), carrier(), ...more], { things: [bed('bed:10', 10)], placed: [row('bed:10', 10, who, price)] as any });
    const found = bedToLayIn({ things: t.game.worldMap.things, world: t.game.world as any, players: () => t.game.world.players.values() }, t.p('p:2') as any, t.p('p:1') as any);
    return 'why' in found ? found.why : found.id;
  };

  test("the carrier's own, their own, and one that is nobody's will do; a stranger's, one let at a price and a taken one will not", () => {
    expect([why('p:2'), why('p:1'), why(undefined)]).toEqual(['bed:10', 'bed:10', 'bed:10']);
    expect([why('p:3'), why('p:3', 2), why('p:2', 2)]).toEqual(['bedNotYours', 'bedLet', 'bedLet']);
    expect(why('p:2', undefined, [{ id: 'p:3', sleep: { on: 'bed', since: 0, thingId: 'bed:10', from: { x: 11, y: 5 } } }])).toBe('bedTaken');
    const none = coinsTown([down(), carrier()]);
    expect(none.attempt('layDown', { playerId: 'p:2', bed: ANY_BED })).toBe("Can't layDown: noBed");
  });

  test('they lie in it, told where and by whom; nobody else can have it; they stand beside it once they come round', () => {
    const t = coinsTown([down(), carrier({ carrying: undefined }), { id: 'p:3', position: { x: 11, y: 5 }, energy: { value: 10, level: 2 }, carrying: bread() }], { names, things: [bed('bed:10', 10)] });
    t.events();
    expect(t.attempt('layDown', { playerId: 'p:2', bed: ANY_BED })).toBe('done');
    expect(t.events('lifted').map((e) => [e.to, text(e.data)])).toEqual([[['p:1'], 'Ada laid you in a bed.']]);
    t.pass(1000);
    expect([bedOf(t.p('p:1')), t.p('p:1').position, t.p('p:1').liftedBy, t.p('p:2').lifting]).toEqual(['bed:10', { x: 10, y: 4 }, undefined, undefined]);
    t.attempt('sleep', { playerId: 'p:3', thingId: 'bed:10' });
    expect(t.p('p:3').sleep?.thingId).toBeUndefined();
    delete t.p('p:3').sleep;
    // Picked up again, the bed is free; laid back, and fed there.
    t.input('lift', { playerId: 'p:2', other: 'p:1' });
    expect(bedOf(t.p('p:1'))).toBeUndefined();
    t.input('layDown', { playerId: 'p:2', bed: ANY_BED });
    t.p('p:3').carrying = bread();
    expect(t.attempt('feed', { playerId: 'p:3', other: 'p:1' })).toBe('done');
    expect(t.until(() => !t.p('p:1').collapsed, 30)).toBeLessThan(10);
    // Whoever laid them there stands where they would.
    expect([t.p('p:1').position, bedOf(t.p('p:1'))]).toEqual([{ x: 10, y: 6 }, undefined]);
  });

  test('out of energy, they come round sooner in a bed than on the ground', () => {
    const spent = () => ({ body: freshBody(), hunger: full(), energy: { value: 0, level: 2 } });
    const minutes = (inBed: boolean) => {
      const t = coinsTown([down(spent()), carrier()], { things: [bed('bed:10', 10)] });
      t.input('layDown', { playerId: 'p:2', ...(inBed ? { bed: ANY_BED } : {}) });
      return t.until(() => !t.p('p:1').collapsed, 60);
    };
    expect(minutes(true)).toBeLessThan(minutes(false));
  });

  test('frostbite heals half as fast again in a bed, a quarter faster on straw, and they are told that it helps, not how much', () => {
    const healed = (on: 'ground' | 'bed' | 'straw bed') => {
      const t = coinsTown([{ id: 'p:1', hunger: full(), energy: { value: 20, level: 2 }, body: has('frostbite', 25, 'feet'), sleep: { on, since: 0, ...(on === 'ground' ? {} : { thingId: 'bed:10', from: { x: 10, y: 5 } }) } }], { things: [bed('bed:10', 10, on === 'ground' ? 'bed' : on)] });
      t.pass(5 * MIN);
      return 25 - severityOf(t.p('p:1').body!, 'frostbite', 'feet');
    };
    const ground = healed('ground');
    expect([healed('bed') / ground, healed('straw bed') / ground]).toEqual([expect.closeTo(1.5), expect.closeTo(1.25)]);
    const told = conditionsTold(has('frostbite', 40, 'feet'), true)[0].text;
    expect(told).toMatch(/Resting in a bed is helping it heal\.$/);
    expect([told, conditionsTold(has('frostbite', 40, 'feet'))[0].text].map((s) => /\d/.test(s))).toEqual([false, false]);
  });

  test('someone with a moderate condition may lie in a bed by day, untired, until they are better or get up; a sound one or a slight condition may not', () => {
    const day = (severity: number, more = {}) => coinsTown([{ id: 'p:1', position: { x: 10, y: 5 }, hunger: full(), energy: full(), body: has('frostbite', severity, 'hands') }], { things: [bed('bed:10', 10)], world: { clock: { time: DAY_MS * 0.3 } }, ...more });
    const ill = day(45);
    expect(ill.attempt('sleep', { playerId: 'p:1', thingId: 'bed:10' })).toBe('done');
    ill.pass(5 * MIN);
    expect(ill.p('p:1').sleep).toMatchObject({ on: 'bed', liesIn: true });
    expect(ill.attempt('moveTo', { playerId: 'p:1', destination: null })).toBe('done');
    expect(ill.p('p:1').sleep).toBeUndefined();
    expect(day(20).attempt('sleep', { playerId: 'p:1', thingId: 'bed:10' })).toMatch(/Not tired/);
    const better = day(45);
    better.input('sleep', { playerId: 'p:1', thingId: 'bed:10' });
    better.p('p:1').body = { conditions: [{ ...conditionAt('frostbite', 31, 'hands'), severity: 24 }] };
    better.pass(2000);
    better.pass(2000);
    expect(better.p('p:1').sleep).toBeUndefined();
    ill.p('p:1').position = { x: 15, y: 15 };
    expect(ill.attempt('sleep', { playerId: 'p:1' })).toMatch(/Not tired/);
  });
});

describe('spirits', () => {
  test('the worst that they suffer from weighs on them, and nothing else that they do', () => {
    const t = coinsTown([helper({ body: { conditions: [conditionAt('frostbite', 40, 'hands'), conditionAt('frostbite', 70, 'feet')] } })]);
    t.pass(1000);
    expect(kinds(t.p('p:2'))).toEqual(['veryIll']);
    t.p('p:2').body = has('frostbite', 20, 'feet');
    t.pass(1000);
    expect(kinds(t.p('p:2'))).toEqual([]);
  });

  test('looked after, both are lifted for a day, whoever did it is named, and the helper once a day', () => {
    const t = coinsTown([hungry({ collapsed: { since: NOW }, position: { x: 10, y: 6 } }), helper({ carrying: bread(3) }), helper({ id: 'p:3', carrying: bread(3) })], { names });
    const of = (id: string, kind: string) => t.p(id).mood!.feelings.find((f) => f.kind === kind)!;
    t.input('feed', { playerId: 'p:2', other: 'p:1' });
    expect(of('p:1', 'rescued')).toMatchObject({ with: ['Ada'] });
    t.p('p:1').hunger = { ...STARVING };
    t.p('p:1').body = has('starvation', 95);
    t.pass(3 * MIN);
    const left = of('p:2', 'helped').left!;
    t.input('feed', { playerId: 'p:2', other: 'p:1' });
    t.p('p:1').hunger = { ...STARVING };
    t.input('feed', { playerId: 'p:3', other: 'p:1' });
    expect([of('p:2', 'helped').left, of('p:3', 'helped').with, of('p:1', 'rescued').with]).toEqual([left, ['Bo'], ['Ada', 'Rosa']]);
  });
});

describe('as they are asked and answered', () => {
  const down = { collapsed: { since: 1 }, hunger: { ...STARVING }, energy: { value: 90 }, body: has('starvation', 90) };

  test('by the bed in a house with a fire: laid in it, seen in it, fed there, and frostbite heals twice as fast', async () => {
    const t = await homesTown({ bram: { at: BY.beds[0], carrying: undefined, body: freshBody() }, rosa: { ...down, body: { conditions: [conditionAt('starvation', 90), conditionAt('frostbite', 25, 'feet')] }, at: inRoom(5, 6) }, fitted: [{ id: BEDS[0] }], states: [{ id: HEARTH, burnsFor: 1e9 }] });
    const rosa = async () => (await t.as('Bram', look)).players.find((p: any) => p.name === 'Rosa');
    expect((await rosa()).actions).toEqual(expect.arrayContaining(['carry']));
    expect((await rosa()).actions).not.toContain('feed');
    await t.heard('Rosa');
    await t.as('Bram', lift, { name: 'Rosa' });
    await t.engine();
    expect(await t.as('Bram', layDown, { bed: true })).toMatchObject({ did: 'laidDown', with: 'Rosa', bed: 'bed', text: 'You lay Rosa in a bed.' });
    await t.engine();
    expect((await t.me('Rosa')).collapsed.bed).toMatchObject({ thingId: BEDS[0], on: 'bed' });
    expect([(await rosa()).liesIn, (await t.as('Rosa', look)).me.liesIn, (await t.thing('Bram', BEDS[0])).sleeper]).toEqual(['a bed', 'a bed', 'Rosa']);
    expect((await t.heard('Rosa')).filter((e) => e.kind === 'lifted').map((e) => e.text)).toEqual(['Bram picked you up, and is carrying you.', expect.stringMatching(/^Bram laid you in a bed in .*house/)]);
    expect((await t.as('Rosa', character)).conditions.find((c: any) => c.name.startsWith('frostbite')).text).toMatch(/Resting in a bed is helping/);
    await t.change('Bram', { carrying: bread() });
    // From across the room, going to them ends where they can be fed.
    await t.change('Bram', { position: BY.middle });
    const { destination } = await t.as('Bram', moveTo, { target: 'Rosa' });
    await t.change('Bram', { position: destination });
    expect((await rosa()).actions).toContain('feed');
    expect(await t.as('Bram', feed, {})).toMatchObject({ did: 'fed', with: 'Rosa', food: 'bread', text: 'You feed Rosa a bread.' });
    await t.change('Rosa', { energy: { value: 1, level: 2 } });
    const before = severityOf((await t.me('Rosa')).body, 'frostbite', 'feet');
    await t.engine(MIN);
    const after = severityOf((await t.me('Rosa')).body, 'frostbite', 'feet');
    expect((before - after) / ((30 * MIN) / DAY_MS)).toBeCloseTo(2, 1);
    expect((await t.heard('Rosa')).find((e) => e.kind === 'fed')).toMatchObject({ by: { name: 'Bram' }, food: 'bread' });
    // Nobody else lies down in it.
    await t.change('Bram', { energy: { value: 5, level: 2 }, carrying: undefined });
    await t.as('Bram', sleep, {});
    await t.engine();
    expect((await t.me('Bram')).sleep?.thingId).toBeUndefined();
  });

  test('untired and ill, they are let lie in, and up again; refused in words where nothing can be done', async () => {
    const t = await homesTown({ bram: { at: BY.beds[0], energy: { value: 100, level: 0 }, body: has('frostbite', 45, 'hands') }, rosa: { at: inRoom(5, 6) }, fitted: [{ id: BEDS[0] }], world: { clock: { time: DAY_MS * 0.3 } } });
    expect(await t.refused('Bram', feed, { name: 'Rosa' })).toBe('Rosa has not collapsed, and can eat by themselves.');
    expect(await t.refused('Bram', layDown, { bed: true })).toBe('You are not carrying anyone.');
    await t.as('Bram', sleep, {});
    await t.engine();
    expect((await t.me('Bram')).sleep).toMatchObject({ on: 'bed', liesIn: true });
    await t.as('Bram', stop, {});
    await t.engine();
    expect((await t.me('Bram')).sleep).toBeUndefined();
    await t.change('Rosa', { ...down });
    expect(await t.refused('Bram', feed, { name: 'Rosa' })).toBe('You hold nothing that can be eaten, and neither does Rosa.');
    expect(await t.refused('Bram', feed, { food: 'rope' })).toMatch(/can't be eaten/);
  });
});
