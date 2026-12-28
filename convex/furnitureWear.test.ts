// Better furniture, how furniture wears, and its repair (town-eno.28).
import { jest } from '@jest/globals';
import { RELEASED_CONTRACT } from './aiTown/busySpot.forTests';
import { spotsOf } from './aiTown/builds';
import { DAY_MS } from './aiTown/clock';
import { FURNITURE, isBetter } from './aiTown/furniture';
import { BEDS, BY, HOUSE, NEWEST, NOW, homesTown, inRoom } from './aiTown/homesTown.forTests';
import { freshMood } from './aiTown/mood';
import { RECIPES } from './aiTown/recipeTable';
import { wornTown } from './aiTown/toolTown.forTests';
import { repairOf } from './aiTown/upkeep';
import { deposit, drop, grab, look, place, rent, repair, sit, sleep, store, withdraw } from './town';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

/** The nth place for a piece in the house, with that piece in it. */
const placed = (kind: string, n = 0) => {
  const { x, y } = inRoom(...(spotsOf('house').filter((s) => s.kind === FURNITURE[kind].goes)[n].at as [number, number]));
  return { id: `${kind}:${x},${y}` };
};
/** Its id, once it is there. */
const idOf = (kind: string, n = 0) => placed(kind, n).id.replaceAll(' ', '-');
const TIRED = { energy: { value: 20 }, mood: freshMood() };
const HAMMER = { belt: [{ kind: 'mallet', count: 1 }] };
const BED = BEDS[0];
type Town = Awaited<ReturnType<typeof homesTown>>;
const wearOf = (t: Town, id: string) => t.rows('placed').find((r) => r.id === id)?.state?.wear ?? 0;
const homeOf = async (t: Town) => (await t.as('Bram', look)).me.inside.home;
const homeWith = async (fitted: string[], worn: Record<string, number> = {}) =>
  homeOf(await homesTown({ fitted: fitted.map((kind) => placed(kind)), states: Object.entries(worn).map(([kind, wear]) => ({ id: kind === HOUSE ? HOUSE : idOf(kind), wear })) }));

describe('how good a home is with them', () => {
  const FINE = ['iron bed', 'table', 'cushioned chair', 'iron lantern', 'copper hen', 'iron chest'];
  test('one can be fine; a better piece that is worn out makes it so no more, and one that is nearly so still does', async () => {
    const LIT = [{ id: 'fireplace:' + Object.values(inRoom(5, 4)).join(), burnsFor: DAY_MS }];
    const word = async (kinds: string[], states: object[] = []) => homeOf(await homesTown({ fitted: kinds.map((kind) => placed(kind)), states: [...LIT, ...states] as any }));
    expect(await word(FINE)).toBe('fine');
    const three = ['bed', 'table', 'chair', 'iron lantern', 'copper hen', 'iron chest'];
    expect(await word(three)).toBe('fine');
    expect(await word(three, [{ id: idOf('copper hen'), wear: 99 }])).toBe('fine');
    expect(await word(three, [{ id: idOf('copper hen'), wear: 100 }])).toBe('comfortable');
  });

  test('without a bed that is not worn out it is bare; a second bed counts in its place', async () => {
    expect(await homeWith(['bed'], { bed: 100 })).toBe('bare');
    const t = await homesTown({ fitted: [placed('bed'), placed('iron bed', 1)], states: [{ id: idOf('bed'), wear: 100 }] });
    expect(await homeOf(t)).toBe('plain');
  });

  test('a building that is worn out is a bare home, whatever is in it', async () => {
    expect([await homeWith(['bed', 'table', 'chair', 'chest'], { [HOUSE]: 99 }), await homeWith(['bed', 'table', 'chair', 'chest'], { [HOUSE]: 100 })]).toEqual(['comfortable', 'bare']);
  });
});

describe('a night', () => {
  const night = async (t: Town, who = 'Bram') => {
    await t.change(who, { sleep: undefined, ...TIRED });
    expect(await t.as(who, sleep)).toMatchObject({ already: false });
    await t.engine();
  };

  test('wears what is placed in that home once, whoever sleeps and however often, and nothing that is carried or lies about', async () => {
    const t = await homesTown({ bram: { at: BY.beds[0], ...TIRED }, rosa: { at: BY.middle, carrying: { kind: 'chair', count: 1 }, ...TIRED }, fitted: [placed('bed'), placed('iron chest')] });
    await night(t);
    await night(t, 'Rosa');
    expect([wearOf(t, BED), wearOf(t, idOf('iron chest'))]).toEqual([5, 2.5]);
    expect(t.rows('worlds')[0].stacks?.map((s: any) => [s.kind, s.wear])).toEqual([['chair', undefined]]);
    await t.db.patch(t.worldId, { clock: { time: DAY_MS } });
    await night(t);
    expect([wearOf(t, BED), wearOf(t, idOf('iron chest'))]).toEqual([10, 5]);
  });

  test('a simple piece is worn out after 20, a better one after 40; the last one still counts', async () => {
    for (const [kind, nights] of [['bed', 20], ['iron bed', 40]] as const) {
      const each = 100 / nights;
      const t = await homesTown({ bram: { at: BY.beds[0], ...TIRED }, fitted: [placed(kind)], states: [{ id: idOf(kind), wear: 100 - 2 * each }] });
      await night(t);
      expect([await homeOf(t), (await t.thing('Bram', idOf(kind))).wear]).toEqual(['plain', 'nearly worn out']);
      await t.db.patch(t.worldId, { clock: { time: DAY_MS } });
      await night(t);
      expect([await homeOf(t), (await t.thing('Bram', idOf(kind))).wear]).toEqual(['bare', 'worn out']);
      await t.change('Bram', { energy: { value: 99.9 } });
      await t.engine(60_000);
      expect((await t.me('Bram')).mood.feelings.map((f: any) => f.kind)).toContain('sleptInBed');
    }
  });

  test('in a worn-out bed rests as well as in any, in a home that counts as bare', async () => {
    const t = await homesTown({ bram: { at: BY.beds[0], ...TIRED }, fitted: [placed('bed')], states: [{ id: BED, wear: 100 }] });
    expect(await t.as('Bram', sleep)).toMatchObject({ on: 'bed' });
    await t.engine();
    await t.change('Bram', { energy: { value: 99.9 } });
    await t.engine(60_000);
    const { sleep: still, energy } = await t.me('Bram');
    expect([still, energy.value > 98]).toEqual([undefined, true]);
    expect(wearOf(t, BED)).toBe(100);
  });
});

test('a cushioned chair is sat on at a table as any other, worn out or not, and not taken up meanwhile', async () => {
  const chair = placed('cushioned chair');
  const t = await homesTown({ bram: { at: inRoom(5, 8) }, fitted: [placed('table'), chair], states: [{ id: idOf('cushioned chair'), wear: 100 }] });
  expect(await homeOf(t)).toBe('bare');
  await t.as('Bram', sit);
  await t.engine();
  expect((await t.me('Bram')).seat).toMatchObject({ thingId: placed('table').id });
  await t.change('Rosa', { position: inRoom(5, 5) });
  expect(await t.refused('Bram', grab, { kind: 'cushioned chair' })).toMatch(/chair/);
});

describe('repair', () => {
  test('takes half of what each is made of, rounded up, and a hammer', () => {
    expect(Object.fromEntries(Object.keys(FURNITURE).map((kind) => [kind, repairOf(kind)]))).toEqual(
      Object.fromEntries(Object.keys(FURNITURE).map((kind) => [kind, { takes: Object.fromEntries(Object.entries(RECIPES[kind].takes).map(([goods, count]) => [goods, Math.ceil(count / 2)])), tool: 'hammer' }])),
    );
    expect(repairOf('iron bed')).toEqual({ takes: { plank: 2, iron: 2 }, tool: 'hammer' });
  });

  test('a piece is mended with each kind it takes, in any order, and then the home is as it was', async () => {
    const iron = idOf('iron bed');
    const t = await homesTown({ bram: { at: BY.beds[0], carrying: { kind: 'plank', count: 2 } }, fitted: [placed('iron bed')], states: [{ id: iron, wear: 100 }] });
    expect(await t.refused('Bram', repair)).toMatch(/hammer/);
    await t.change('Bram', HAMMER);
    expect((await t.thing('Bram', iron)).actions).toContain('repair');
    for (const kind of ['plank', 'iron']) {
      expect([await homeOf(t), wearOf(t, iron)]).toEqual(['bare', 100]);
      await t.change('Bram', { carrying: { kind, count: 2 } });
      await t.as('Bram', repair);
      await t.engine(60_000);
    }
    expect([await homeOf(t), wearOf(t, iron), (await t.me('Bram')).carrying]).toEqual(['plain', 0, undefined]);
    expect((await t.thing('Bram', iron)).wear).toBeUndefined();
  });
});

describe('how worn a piece is goes along with it', () => {
  const STATE = { wear: 90, mended: [{ kind: 'iron', wear: 40 }] };
  const PIECE = { kind: 'iron chest', count: 1, ...STATE };

  test('taken up, put down, stored between others of its kind, and placed again', async () => {
    const id = idOf('iron chest', 1);
    const t = await homesTown({ bram: { at: BY.chests[1] }, fitted: [placed('chest'), placed('iron chest', 1)], states: [{ id, ...STATE }] });
    expect(await t.as('Bram', grab, { kind: 'iron chest' })).toMatchObject({ taken: 1, text: expect.stringMatching(/nearly worn out/) });
    await t.engine();
    expect((await t.me('Bram')).carrying).toEqual(PIECE);
    expect((await t.as('Bram', look)).me.carrying).toMatchObject({ kind: 'iron chest', wear: 'nearly worn out' });
    await t.as('Bram', drop);
    await t.engine();
    await t.as('Bram', grab, { kind: 'iron chest' });
    await t.engine();
    expect((await t.me('Bram')).carrying).toEqual(PIECE);
    await t.change('Bram', { position: BY.chests[0] });
    await t.as('Bram', deposit);
    await t.engine();
    await t.change('Bram', { carrying: { kind: 'iron chest', count: 1 } });
    await t.as('Bram', deposit);
    await t.engine();
    expect((await t.as('Bram', store)).items).toMatchObject([{ kind: 'iron chest', count: 2, told: '2 iron chests (1 nearly worn out)' }]);
    // The least worn first.
    for (const carrying of [{ kind: 'iron chest', count: 1 }, PIECE]) {
      await t.change('Bram', { carrying: undefined });
      await t.as('Bram', withdraw, { kind: 'iron chest' });
      await t.engine();
      expect((await t.me('Bram')).carrying).toEqual(carrying);
    }
    await t.as('Bram', place);
    await t.engine();
    expect(t.rows('placed').find((r) => r.id === id).state).toEqual(STATE);
  });

  test('sold as it was offered, and not otherwise', () => {
    const one = { what: 'iron chest', count: 1, when: 'now' as const };
    const offer = (wear?: 'nearly worn out' | 'worn out') => ({ id: 'an offer', from: 'p:1', to: 'p:2', at: 5, left: 50_000, give: [{ ...one, ...(wear ? { wear } : {}) }], want: [{ what: 'coins', count: 3, when: 'now' as const }] });
    const sold = (wear?: 'nearly worn out' | 'worn out') => {
      const t = wornTown({ rosa: { carrying: PIECE }, bo: { coins: 3 }, offers: [offer(wear)] });
      t.attempt('answerTrade', { playerId: 'p:2', offer: 'an offer', what: 'accept', done: true });
      return t.p('p:2').carrying;
    };
    expect([sold(), sold('nearly worn out')]).toEqual([undefined, PIECE]);
  });
});

test('an older CLI is told of a better bed as a bed, which it sleeps in and rents, and of a better chest as a chest; of the rest nothing', async () => {
  const BEFORE = '0.4.25';
  const fitted = [{ ...placed('iron bed'), price: 3 }, ...['iron chest', 'iron lantern', 'copper hen', 'cushioned chair'].map((kind) => placed(kind))];
  const t = await homesTown({ bram: { at: BY.beds[1] }, rosa: { at: BY.beds[0], coins: 5, ...TIRED }, fitted });
  const kinds = async (contract: string) => (await t.as('Rosa', look, {}, contract)).things.map((x: any) => x.kind).filter((k: string) => k in FURNITURE).sort();
  expect((await kinds(NEWEST)).filter(isBetter)).toHaveLength(5);
  expect([await kinds(BEFORE), await kinds(RELEASED_CONTRACT)]).toEqual([['bed', 'chest'], ['bed', 'chest']]);
  const all = JSON.stringify([await t.as('Rosa', look, {}, BEFORE), await t.as('Bram', look, {}, BEFORE)]);
  expect(all.match(/iron (bed|chest|lantern)|\bhen\b|cushioned/g)).toBeNull();
  expect((await t.as('Rosa', rent, {}, BEFORE)).text).toMatch(/^You paid 3 coins for a night in the bed\./);
  await t.engine();
  expect(await t.as('Rosa', sleep, {}, BEFORE)).toMatchObject({ on: 'bed' });
  await t.engine();
  expect((await t.me('Rosa')).sleep).toMatchObject({ on: 'bed', thingId: idOf('iron bed') });
});
