// How good a home is (town-eno.27): its word, what a night in it does for the mood of whoever sleeps in its bed, and who is told of it.
import { jest } from '@jest/globals';
import { spotsOf } from './aiTown/builds';
import { DAY_MS } from './aiTown/clock';
import { homeWordOf, wordFor } from './aiTown/comfort';
import { FIREPLACE, FIRES } from './aiTown/fires';
import { FURNITURE } from './aiTown/furniture';
import { BEDS, BY, HEARTH, HOUSE, NOW, homesTown, inRoom } from './aiTown/homesTown.forTests';
import { FEELINGS, freshMood, livingOf, startFeeling } from './aiTown/mood';
import { LOTS, BRAM, standing } from './aiTown/placedTown.forTests';
import { look, read, sleep } from './town';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

/** The nth place for a piece in the house. */
const place = (kind: string, n = 0) => {
  const [x, y] = spotsOf('house').filter((s) => s.kind === FURNITURE[kind].goes)[n].at;
  const at = inRoom(x, y);
  return { id: `${kind}:${at.x},${at.y}` };
};
const LIT = [{ id: HEARTH, burnsFor: FIRES[FIREPLACE].logMs }];
const REST = [place('table'), place('chair'), place('candlestick'), place('potted plant'), place('chest')];

describe('the word', () => {
  test.each([
    ['nothing', [], false, 'bare'],
    ['all but a bed', REST, true, 'bare'],
    ['a bed', [place('bed')], false, 'plain'],
    ['two beds and a fire: each kind counts once', [place('bed'), place('bed', 1)], true, 'plain'],
    ['a bed, a table with no chair, and a light', [place('bed'), place('table'), place('candlestick')], false, 'plain'],
    ['a bed, a table with a chair, and a light', [place('bed'), place('table'), place('chair'), place('candlestick')], false, 'comfortable'],
    ['a bed, a chest, and a fire that is out', [place('bed'), place('chest')], false, 'plain'],
    ['a bed, a chest, and a lit fire', [place('bed'), place('chest')], true, 'comfortable'],
    ['all six, none of them better', [place('bed'), ...REST], true, 'comfortable'],
  ] as const)('with %s', async (_, fitted, fire, word) => {
    const t = await homesTown({ fitted: [...fitted], states: fire ? LIT : [] });
    expect((await t.as('Rosa', look)).me.inside).toMatchObject({ id: HOUSE, home: word });
  });

  test('a house is fine with all six and three better pieces; a workshop never is', () => {
    const all = new Set(['bed', 'warmth', 'table', 'light', 'decoration', 'storage']);
    expect([wordFor('house', all, 3), wordFor('house', all, 2), wordFor('smithy', all, 3)]).toEqual(['fine', 'comfortable', 'comfortable']);
    expect(wordFor('house', new Set([...all].filter((kind) => kind !== 'light')), 3)).toBe('comfortable');
  });

  test('a building with no place for a bed has none', () => {
    const placed = standing({ kind: 'sawmill', ...LOTS[0], owner: BRAM });
    expect(homeWordOf(placed, new Map(), [...placed.keys()][0])).toBeUndefined();
  });
});

describe('a night in its bed', () => {
  const tired = { energy: { value: 20 }, mood: freshMood() };
  /** Rosa has paid for the night in Bram's bed, and sleeps it out. `during`: what happens meanwhile. */
  async function night({ fitted = [] as Array<{ id: string }>, states = LIT, at = BY.beds[0] as { x: number; y: number }, who = 'Bram' as 'Bram' | 'Rosa' } = {}) {
    const rosa = (await homesTown()).characters.Rosa;
    const guest = { price: 3, guest: { character: rosa, name: 'Rosa', until: DAY_MS } };
    const t = await homesTown({ [who.toLowerCase()]: { at, ...tired }, fitted: [{ ...place('bed'), ...(who === 'Rosa' ? guest : {}) } as any, ...fitted], states });
    if (who === 'Rosa') expect(t.characters.Rosa).toBe(rosa);
    await t.heard(who);
    const { on } = await t.as(who, sleep);
    await t.engine();
    // The fire goes out as they sleep: it was judged as they fell asleep.
    for (const row of t.rows('placed').filter((r) => r.id === HEARTH)) await t.db.patch(row._id, { state: undefined });
    await t.change(who, { energy: { value: 99.9 } });
    await t.engine(60_000);
    const { mood, sleep: still } = await t.me(who);
    const texts = (await t.heard(who)).map((e) => e.text);
    return { on, still, texts, kinds: mood.feelings.map((f: any) => f.kind).sort(), mood };
  }

  test('lifts its owner by the word, on top of the bed and the fire, and they get used to it', async () => {
    const { on, still, kinds, texts, mood } = await night({ fitted: [place('chest')] });
    expect([on, still, kinds]).toEqual(['bed', undefined, ['comfortableHome', 'sleptByFire', 'sleptInBed']]);
    expect(texts).toContain('You woke in a comfortable home: it lifts your mood somewhat.');
    expect(livingOf(mood)).toBeCloseTo(30, 1);
  });

  test('a guest the same; and a plain one by less', async () => {
    expect((await night({ who: 'Rosa', fitted: [place('chest')] })).kinds).toEqual(['comfortableHome', 'sleptByFire', 'sleptInBed']);
    const plain = await night({ who: 'Rosa', states: [] });
    expect([plain.kinds, plain.texts]).toEqual([['plainHome', 'sleptInBed'], expect.arrayContaining(['You woke in a plain home: it lifts your mood a little.'])]);
  });

  test('who sleeps on its floor slept on the ground, whatever stands around them', async () => {
    const { on, kinds } = await night({ fitted: REST, at: inRoom(7, 8), who: 'Rosa', states: [] });
    expect([on, kinds]).toEqual(['ground', ['sleptOnGround']]);
  });

  test('of two nights within a day the last counts', () => {
    const mood = freshMood();
    startFeeling(mood, 'comfortableHome');
    startFeeling(mood, 'sleptInBed');
    startFeeling(mood, 'plainHome');
    expect(mood.feelings.map(({ kind }) => kind)).toEqual(['sleptInBed', 'plainHome']);
    expect([FEELINGS.plainHome.strength, FEELINGS.comfortableHome.strength, FEELINGS.fineHome.strength]).toEqual([5, 10, 15]);
  });
});

test('where a bed is to let, the board and the house in view say what home it is in', async () => {
  const t = await homesTown({ rosa: { outside: true, at: { x: 7, y: 12 } }, fitted: [{ ...place('bed'), price: 5 } as any, place('chest')], states: LIT, things: [{ id: 'board:1', kind: 'board', cells: [[8, 12]] }] });
  expect((await t.thing('Rosa', HOUSE)).text).toBe("Bram's house: a bed to let in a comfortable home, free now, 5 coins a night. Its door is at (7, 10).");
  const { sections } = await t.as('Rosa', read);
  expect(sections.find((s: any) => s.kind === 'beds')).toMatchObject({ lines: ["Bram's house, its door at (7, 10): a bed to let in a comfortable home, free now, 5 coins a night"], beds: [{ home: 'comfortable' }] });
  // With none to let, whoever passes is not told.
  const own = await homesTown({ rosa: { outside: true, at: { x: 7, y: 12 } }, fitted: [{ id: BEDS[0] }] });
  expect((await own.thing('Rosa', HOUSE)).text).toBe("Bram's house. Its door is at (7, 10).");
});
