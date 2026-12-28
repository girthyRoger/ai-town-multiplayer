// What the player API answers and shows of the life of what stands (town-beo.5, town-b4k.10): how it is told in `look`, `repair`, and
// taking it down, with the engine taking the commands in. The rules are tested in aiTown/upkeep.test.ts.
import { jest } from '@jest/globals';
import { PIECE_MS } from '../aiTown/building';
import { RELEASED_CONTRACT } from '../aiTown/busySpot.forTests';
import { DAY_MS } from '../aiTown/clock';
import { BEDS, BY, CHESTS, HEARTH, HOUSE, homesTown } from '../aiTown/homesTown.forTests';
import { UNUSED } from '../aiTown/upkeep';
import { look, make, repair, takeDown } from '../town';
import { MALLET, NOW, grass, site, wood } from './grass.forTests';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

const BRAMS = { owner: { character: '', name: 'Bram' } };
const stands = (kind: string, more: object = {}) => site(kind, {}, { site: undefined, ...BRAMS, ...more });

describe('how it is told', () => {
  test('a building: whose it is and how it has worn, in a word; what can be done only to whoever can', async () => {
    const t = await grass({ bram: { ...MALLET, ...wood(3) }, placed: [stands('smithy', { state: { wear: 80 } })] });
    expect(await t.thing('Bram', 'smithy')).toMatchObject({ text: expect.stringMatching(/^Your smithy\. Its door is at /), wear: 'nearly worn out', actions: ['repair', 'take down'] });
    expect(await t.thing('Rosa', 'smithy')).toMatchObject({ text: expect.stringMatching(/^Bram's smithy\./), wear: 'nearly worn out', actions: [] });
    // Never a number.
    expect(JSON.stringify(await t.thing('Rosa', 'smithy'))).not.toMatch(/80/);
  });

  test('an oven too, to a CLI that can repair it', async () => {
    const t = await grass({ rosa: { ...MALLET, carrying: { kind: 'plank', count: 1 } }, placed: [stands('oven', { id: 'oven:4,6', y: 6, state: { wear: 80 } })] });
    expect(await t.thing('Rosa', 'oven')).toMatchObject({ wear: 'nearly worn out', actions: expect.arrayContaining(['repair']) });
    const [old] = (await t.as('Rosa', look, {}, RELEASED_CONTRACT)).things.filter((x: any) => x.kind === 'oven');
    expect(old.wear).toBeUndefined();
    expect(old.actions).not.toContain('repair');
  });

  test('to repair it is not offered while a log would take off more than there is; asked for, it is done all the same', async () => {
    const t = await grass({ bram: { ...MALLET, ...wood(3) }, placed: [stands('smithy', { state: { wear: 2 } })] });
    expect(await t.thing('Bram', 'smithy')).toMatchObject({ actions: ['take down'] });
    expect(await t.as('Bram', repair)).toMatchObject({ did: 'repairing', already: false });
  });

  test('one that nobody used for seven days is abandoned, and anyone may take it down', async () => {
    const t = await grass({ placed: [stands('smithy', { idleFor: UNUSED.building.ms - 1000 })] });
    await t.heard('Bram');
    await t.engine(2000);
    expect(await t.thing('Rosa', 'smithy')).toMatchObject({ state: 'abandoned', text: expect.stringMatching(/^An abandoned smithy: nobody looks after it, and anyone may take it down\./), actions: ['take down'] });
    expect((await t.as('Rosa', look)).places.map((p: any) => p.name)).toContain('an abandoned smithy');
    // The row that the page is sent says so by having no owner.
    expect(t.rows('placed').map(({ id, owner }: any) => ({ id, owner }))).toEqual([{ id: 'smithy:4,4', owner: undefined }]);
    expect((await t.heard('Bram')).filter((e) => e.kind === 'lapsed')).toMatchObject([{ now: 'abandoned', text: expect.stringContaining('It is abandoned') }]);
  });

  test('a workbench: whose it is, that anyone uses it, and whether they may take it down', async () => {
    const t = await grass({ rosa: wood(2), placed: [stands('workbench', { id: 'workbench:4,6', y: 6 })] });
    expect(await t.thing('Rosa', 'workbench')).toMatchObject({ text: "Bram's workbench, for anyone to use.", actions: expect.not.arrayContaining(['take down']) });
    expect((await t.thing('Bram', 'workbench'))).toMatchObject({ text: 'Your workbench, for anyone to use.', actions: ['take down'] });
    const left = await grass({ placed: [stands('workbench', { id: 'workbench:4,6', y: 6, owner: undefined })] });
    expect(await left.thing('Rosa', 'workbench')).toMatchObject({ text: "A workbench that is nobody's: anyone may use it, and anyone may take it down.", actions: ['take down'] });
  });
});

describe('repair', () => {
  test('it is begun, told as such, and done; its end is told', async () => {
    const t = await grass({ rosa: wood(2), placed: [stands('workbench', { id: 'workbench:4,6', y: 6, state: { wear: 60 } })] });
    expect(await t.as('Rosa', repair, { count: 2, because: 'it wobbles' })).toEqual({ did: 'repairing', already: false, id: 'workbench:4,6', kind: 'workbench', count: 2, text: "You begin to repair Bram's workbench." });
    expect(await t.as('Rosa', repair)).toMatchObject({ already: true, text: 'You are repairing this already.' });
    await t.heard('Rosa');
    await t.engine(2 * PIECE_MS + 1000);
    expect((await t.heard('Rosa')).find((e) => e.kind === 'worked')).toMatchObject({ doing: 'repairing', thing: 'workbench', count: 2, reason: 'done', text: 'You worked 2 pieces into the workbench. It wants more repair. The book "A Toolmaker\'s Primer" (tools), at the bookshelf in the public house, tells what a workbench is repaired with.' });
    expect(t.rows('placed')[0].state).toEqual({ wear: 20 });
  });

  test('a refusal says why, and never what it takes', async () => {
    const worn = { state: { wear: 60 } };
    const why = async (rosa: object, placed: any[]) => (await grass({ rosa, placed })).refused('Rosa', repair);
    const all = [
      await why({}, []),
      await why({}, [stands('smithy', worn)]),
      await why({ carrying: { kind: 'wheat', count: 2 }, ...MALLET }, [stands('smithy', worn)]),
      await why(wood(2), [stands('smithy', worn)]),
      await why({ ...wood(2), ...MALLET }, [stands('smithy')]),
    ];
    expect(all).toEqual([
      "There's nothing within reach that can be repaired.",
      'You carry nothing that the smithy is repaired with. The book "From Logs to Lodgings" (building), at the bookshelf in the public house, tells what a smithy is repaired with.',
      'You carry nothing that the smithy is repaired with. The book "From Logs to Lodgings" (building), at the bookshelf in the public house, tells what a smithy is repaired with.',
      'The smithy is repaired with a hammer, and there is none on your belt. A mallet is one.',
      'The smithy is as good as new: it wants no repair.',
    ]);
    for (const text of all) expect(text).not.toMatch(/\d|log|wood|plank/);
  });

  test('at a workbench that is worn out no tool is made, and that is said', async () => {
    const t = await grass({ rosa: wood(2), placed: [stands('workbench', { id: 'workbench:4,6', y: 6, state: { wear: 100 } })] });
    expect(await t.refused('Rosa', make, { what: 'wooden axe' })).toBe('This workbench is worn out: it wants repair.');
    expect(await t.thing('Rosa', 'workbench')).toMatchObject({ wear: 'worn out', actions: ['repair'] });
  });
});

describe('take down', () => {
  test('what stands, by its owner: half of it lies there', async () => {
    const t = await grass({ placed: [stands('smithy')] });
    expect(await t.refused('Rosa', takeDown)).toBe("This is Bram's smithy, and only Bram can take it down.");
    expect(await t.as('Bram', takeDown)).toMatchObject({ did: 'taken down', kind: 'smithy', text: 'You took down your smithy, and the ground is free again. Half of what it was built of lies there.' });
    await t.engine();
    const { stacks } = await t.db.query('worlds').first();
    expect([t.rows('placed'), stacks.reduce((n: number, s: any) => n + s.count, 0)]).toEqual([[], 30]);
  });

  test('its owner is told what is still in it, and where, and nothing of it is touched; a paid night is over in the morning', async () => {
    const t = await homesTown({
      bram: { outside: true }, fitted: [{ id: CHESTS[0] }, { id: CHESTS[1] }, { id: BEDS[0], price: 5 }],
      stored: [{ store: CHESTS[0], who: 'Bram', items: [{ kind: 'wheat', count: 40 }, { kind: 'mallet', count: 1, wear: 3 }] }, { store: CHESTS[1], who: 'Rosa', items: [{ kind: 'wood', count: 1 }] }],
      states: [{ id: HEARTH, holds: [{ kind: 'potato', count: 2 }] }],
      world: { stacks: [{ id: 'stack:0', kind: 'plank', count: 2, ...BY.middle, area: HOUSE }] },
    });
    await t.change('Bram', { position: { x: 6, y: 11 } });
    const { id } = t.rows('placed').find((r) => r.kind === 'counter');
    await t.db.insert('counters', { worldId: t.worldId, id: `${id}|${t.characters.Bram}`, counter: id, who: { character: t.characters.Bram, name: 'Bram' }, wares: [{ kind: 'bread', price: 1, items: [{ kind: 'bread', count: 1, age: 0 }] }], orders: [{ kind: 'wood', price: 2, left: 5 }], waiting: [], asOf: 0 });
    const bed = t.rows('placed').find((r) => r.id === BEDS[0]);
    await t.db.patch(bed._id, { guest: { character: t.characters.Rosa, until: 1000 } });
    const why = await t.refused('Bram', takeDown);
    expect(why).toMatch(/^Your house can't be taken down until it is empty\. Still there: /);
    for (const part of ['mallet and wheat in a chest', 'wood in a chest', 'potato in a fireplace', 'bread on the counter', '10 coins set aside at the counter for what you ask for (town want none)', 'a bed that somebody has paid for tonight', 'plank on the floor']) expect(why).toContain(part);
    expect(t.rows('inputs')).toEqual([]);

    // All of it is seen to but the bed.
    for (const table of ['stored', 'counters']) for (const { _id } of t.rows(table as any)) await t.db.delete(_id);
    await t.db.patch(t.rows('placed').find((r) => r.id === HEARTH)._id, { state: undefined });
    await t.db.patch(t.worldId, { stacks: [] });
    expect(await t.refused('Bram', takeDown)).toBe("Your house can't be taken down until it is empty. Still there: a bed that somebody has paid for tonight; 2 chests (town grab takes furniture up).");
    await t.db.patch(bed._id, { guest: undefined });
    expect(await t.refused('Bram', takeDown)).toMatch(/Still there: a bed and 2 chests \(town grab/);
    for (const { _id } of t.rows('placed').filter((r) => ['bed', 'chest'].includes(r.kind))) await t.db.delete(_id);
    expect(await t.as('Bram', takeDown)).toMatchObject({ did: 'taken down', kind: 'house' });
  });

  test('not while someone works there', async () => {
    const t = await grass({ rosa: { ...wood(3), ...MALLET }, placed: [stands('smithy', { state: { wear: 60 } })] });
    await t.as('Rosa', repair);
    expect(await t.refused('Bram', takeDown)).toBe("Someone sleeps or works there: the smithy can't be taken down now.");
  });
});

test('a CLI from before there was building is told nothing of a workbench\'s wear, and has no command to repair', async () => {
  const t = await grass({ rosa: wood(2), placed: [stands('workbench', { id: 'workbench:4,6', y: 6, state: { wear: 90 }, idleFor: DAY_MS })] });
  const without = await grass({ rosa: wood(2) });
  expect((await t.as('Rosa', look, {}, RELEASED_CONTRACT)).things).toEqual((await without.as('Rosa', look, {}, RELEASED_CONTRACT)).things);
  expect(await t.refused('Rosa', repair, {}, RELEASED_CONTRACT)).toBe('Repairing needs a newer town CLI. Update the town CLI.');
});
