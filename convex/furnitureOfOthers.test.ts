// Furniture that someone brings into another's house, by its owner's leave (town-eno.31): Bram owns the house, Rosa is let.
import { jest } from '@jest/globals';
import { upstairsOf } from './aiTown/areas';
import { DAY_MS } from './aiTown/clock';
import { BEDS, BY, CHESTS, HOUSE, NEWEST, NOW, homesTown, inPlaceOf, inRoom } from './aiTown/homesTown.forTests';
import { slotCorner } from './aiTown/rooms';
import { giveUp } from './aiTown/upkeepWork';
import { UNUSED } from './aiTown/upkeep';
import { allow, collect, deposit, disallow, grab, look, place, price, rent, sleep, takeDown, withdraw } from './town';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

const FURNITURE = { name: 'Rosa', what: 'furniture' };
const carrying = (kind: string, count = 1) => ({ carrying: { kind, count } });
const IRON_BED = BEDS[0].replace('bed', 'iron-bed');
const BOARD = { id: 'board:1', kind: 'board', cells: [[12, 4]] };
type Setup = NonNullable<Parameters<typeof homesTown>[0]>;

/** With CLIs that are told all of it. */
async function town(setup: Setup) {
  const t = await homesTown({ things: [BOARD], ...setup });
  for (const name of ['Bram', 'Rosa']) await t.db.patch(t.characters[name], { contract: NEWEST });
  await t.engine(0, (game) => {
    for (const p of game.world.players.values()) Object.assign(p, { knowsDebts: true, knowsTakings: true });
  });
  /** What the town keeps for Rosa. */
  const kept = async () => ((await t.db.get(t.worldId)).kept ?? []).filter((k: any) => k.character === t.characters.Rosa).flatMap((k: any) => k.items);
  return { ...t, kept };
}
/** Rosa is let, and has placed a piece in Bram's house: a bed goes to the first place for one. */
async function lodging(kind: string, { rosa = {}, bram = {}, ...more }: Setup = {}) {
  const t = await town({ bram: { at: BY.middle, ...bram }, rosa: { at: BY.beds[0], ...carrying(kind), ...rosa }, ...more });
  await t.as('Bram', allow, FURNITURE);
  await t.as('Rosa', place);
  await t.engine();
  const events = async (name: string, kind: string) => (await t.heard(name)).filter((e) => e.kind === kind).map((e) => e.text);
  return { ...t, events };
}

test('let, someone places furniture of their own in another\'s house, and it stays theirs', async () => {
  const t = await town({ rosa: { at: BY.beds[0], ...carrying('bed') } });
  expect(await t.refused('Rosa', place)).toBe("This is Bram's house, and you may place furniture in it only if Bram lets you.");
  expect(await t.refused('Bram', allow, { name: 'Rosa' })).toBe('Say what to allow. What can be: fields, furniture.');
  expect(await t.as('Bram', allow, FURNITURE)).toMatchObject({ did: 'allowed', what: 'furniture', text: 'Rosa may place furniture in your buildings. It stays so until you take it back.' });
  // At once, before the engine has taken it in.
  expect((await t.as('Rosa', look)).me.carrying.actions).toEqual(['place bed']);
  expect(await t.as('Rosa', place)).toMatchObject({ did: 'placed', id: BEDS[0] });
  await t.engine();
  expect((await t.heard('Rosa')).find((e) => e.kind === 'allowed').text).toBe('Bram lets you place furniture in their buildings. What you place there stays yours: only you can take it up, or let a bed of it.');
  expect((await t.as('Rosa', look)).me.allowed.map((a: any) => a.text)).toEqual(["You may place furniture in Bram's buildings."]);
  // To plant in his fields is another thing.
  expect(await t.refused('Bram', disallow, { name: 'Rosa', what: 'fields' })).toBe('You have not allowed Rosa to work your fields.');
  expect(await t.thing('Rosa', BEDS[0])).toMatchObject({ text: expect.stringMatching(/^Your bed\./), actions: ['sleep', 'grab bed', 'price'] });
  await t.change('Bram', { position: BY.beds[0] });
  await t.change('Rosa', { position: BY.middle });
  expect(await t.thing('Bram', BEDS[0])).toMatchObject({ text: "Rosa's bed. Rosa lets nobody else sleep in it.", actions: [] });
  expect(await t.refused('Bram', grab, { kind: 'bed' })).toBe("This bed is Rosa's, and only Rosa can take it up, for as long as you let them place furniture here (town disallow Rosa furniture).");
  expect(await t.refused('Bram', price, { coins: 2 })).toMatch(/That is Rosa's bed/);
});

test('they sleep in their bed for free, and are paid for a night in it; whose the house is has to pay as well', async () => {
  const t = await lodging('bed', { bram: { at: inRoom(4, 5), coins: 9, energy: { value: 20 } }, rosa: { energy: { value: 20 } } });
  await t.as('Rosa', price, { coins: 3 });
  await t.engine();
  expect(await t.as('Bram', rent)).toMatchObject({ kind: 'bed' });
  await t.engine();
  expect([(await t.me('Bram')).coins, (await t.me('Rosa')).coins]).toEqual([6, 3]);
  const own = await lodging('bed', { rosa: { energy: { value: 20 } } });
  expect(await own.as('Rosa', sleep)).toMatchObject({ on: 'bed' });
});

test('once it is taken back a piece is still theirs, and is let no more; the owner has it taken out, and it is kept for them', async () => {
  const t = await lodging('bed');
  await t.as('Rosa', price, { coins: 3 });
  expect((await t.as('Bram', disallow, FURNITURE)).text).toBe('Rosa may no longer place furniture in your buildings. What they have placed there is still theirs. Next to a piece, town grab takes it out, and it is kept for them at the board.');
  await t.engine();
  expect(await t.events('Rosa', 'allowed')).toContain('Bram no longer lets you place furniture in their buildings. What you have placed there is still yours. They may take it out now, and it is then kept for you at the board.');
  expect(t.rows('placed').find((r) => r.id === BEDS[0])).toMatchObject({ owner: { name: 'Rosa' } });
  expect(t.rows('placed').find((r) => r.id === BEDS[0]).price).toBeUndefined();
  expect(await t.refused('Rosa', price, { coins: 3 })).toMatch(/only while its owner lets you/);
  expect(await t.thing('Rosa', BEDS[0])).toMatchObject({ actions: ['sleep', 'grab bed'] });
  // With full arms too: it does not go into them.
  await t.change('Bram', { position: BY.beds[0], ...carrying('wood', 3) });
  expect(await t.thing('Bram', BEDS[0])).toMatchObject({ keptFor: 'Rosa', text: expect.stringMatching(/You no longer let Rosa have it here: town grab bed takes it out/), actions: ['grab bed'] });
  expect(await t.as('Bram', grab, { kind: 'bed' })).toMatchObject({ keptFor: 'Rosa', holding: { kind: 'wood', count: 3 }, text: "You had Rosa's bed taken out. It is kept for Rosa at the board." });
  await t.engine();
  expect(await t.events('Rosa', 'putAway')).toEqual(['Bram had your bed taken out of their building. It is kept for you at the board: town collect.']);
  expect((await t.as('Rosa', look)).me.kept.text).toBe('Something is kept for you at the board.');
  expect(await t.thing('Bram', BEDS[0])).toBeUndefined();
  expect((await t.me('Bram')).carrying).toMatchObject({ kind: 'wood', count: 3 });
  await t.change('Rosa', { inside: undefined, position: { x: 12, y: 5 } });
  expect(await t.as('Rosa', collect)).toMatchObject({ kind: 'bed' });
  await t.engine();
  expect((await t.me('Rosa')).carrying).toMatchObject({ kind: 'bed', count: 1 });
});

test('a bed that someone has paid for or sleeps in is not taken out before that is over', async () => {
  const t = await lodging('bed', { bram: { at: inRoom(4, 5) }, rosa: { energy: { value: 20 } } });
  await t.as('Rosa', sleep);
  await t.as('Bram', disallow, FURNITURE);
  await t.engine();
  expect(await t.refused('Bram', grab, { kind: 'bed' })).toBe("Someone is asleep in the bed: it can't be taken up now.");
  await t.change('Rosa', { sleep: undefined });
  const row = t.rows('placed').find((r) => r.id === BEDS[0]);
  await t.db.patch(row._id, { guest: { character: 'someone', until: DAY_MS } });
  expect(await t.refused('Bram', grab, { kind: 'bed' })).toMatch(/has paid for this night/);
});

test('a chest of theirs is theirs alone, and is taken out with what is in it', async () => {
  const t = await lodging('chest', { bram: { at: BY.chests[0] }, rosa: { at: inRoom(5, 5) } });
  await t.change('Rosa', carrying('wheat', 4));
  await t.as('Rosa', deposit);
  await t.engine();
  expect(t.rows('stored')).toHaveLength(1);
  expect(await t.thing('Bram', CHESTS[0])).toMatchObject({ text: "Rosa's chest: only Rosa uses it.", actions: [] });
  expect(await t.refused('Bram', withdraw, { kind: 'wheat' })).toMatch(/Rosa/);
  await t.as('Bram', disallow, FURNITURE);
  expect(await t.as('Bram', grab, { kind: 'chest' })).toMatchObject({ keptFor: 'Rosa' });
  await t.engine();
  expect((await t.kept()).map(({ kind, count }: any) => [kind, count])).toEqual([['chest', 1], ['wheat', 4]]);
  expect(t.rows('stored')).toEqual([]);
  expect(await t.events('Rosa', 'putAway')).toEqual([expect.stringMatching(/kept for you, with all that was in it, at the board/)]);
});

test('told to them when they come back, if they were away', async () => {
  const t = await lodging('chair', { bram: { at: inRoom(5, 7) } });
  await t.engine(0, (game) => game.world.players.get('p:2' as any)!.leave(game, 0));
  await t.as('Bram', disallow, FURNITURE);
  await t.as('Bram', grab, { kind: 'chair' });
  await t.engine();
  expect(await t.kept()).toEqual([{ kind: 'chair', count: 1 }]);
  const [{ news }] = (await t.db.get(t.worldId)).kept;
  expect(news.map((n: any) => n.news)).toEqual(['disallowed', 'putAway']);
});

test('the house is not taken down with a piece of theirs in it; abandoned, that is still theirs, and is kept for them as the house goes', async () => {
  const t = await lodging('chair', { rosa: { at: inRoom(5, 7) } });
  await t.change('Bram', { inside: undefined, position: { x: 7, y: 11 } });
  expect(await t.refused('Bram', takeDown)).toMatch(/a chair \(town grab takes furniture up\)/);
  await t.engine(0, (game) => {
    game.world.placed.get(HOUSE)!.idleFor = UNUSED.building.ms;
    giveUp(game, HOUSE);
  });
  await t.change('Bram', { inside: HOUSE, position: inRoom(5, 7) });
  expect(await t.refused('Bram', grab, { kind: 'chair' })).toBe("This chair is Rosa's, and only Rosa can take it up.");
  await t.change('Bram', { inside: undefined, position: { x: 7, y: 11 } });
  await t.change('Rosa', { inside: undefined, position: { x: 8, y: 12 } });
  await t.as('Bram', takeDown);
  await t.engine();
  expect(await t.kept()).toEqual([{ kind: 'chair', count: 1 }]);
  expect(await t.events('Rosa', 'putAway')).toEqual(['The building that your chair stood in was taken down. It is kept for you at the board: town collect.']);
});

test('the chapter ends it, as it does for fields: no bed is let there after', async () => {
  const t = await lodging('bed');
  await t.as('Rosa', price, { coins: 3 });
  await t.engine(0, (game) => game.handleInput(0, 'startChapter', {}));
  const bed = t.rows('placed').find((r) => r.id === BEDS[0]);
  expect([bed.price, bed.owner.name]).toEqual([undefined, 'Rosa']);
});

test('with its bringer deleted, a piece is whose the house is', async () => {
  const t = await lodging('bed');
  await t.engine(0, (game) => game.handleInput(0, 'forgetCharacter', { character: t.characters.Rosa }));
  expect(t.rows('placed').find((r) => r.id === BEDS[0]).owner).toBeUndefined();
});

test('a worn piece is as worn where it is placed, where it is kept, and in the arms again', async () => {
  const worn = { wear: 90, mended: [{ kind: 'plank', wear: 40 }] };
  const t = await lodging('iron bed', { rosa: { carrying: { kind: 'iron bed', count: 1, ...worn } } });
  expect(await t.thing('Rosa', IRON_BED)).toMatchObject({ wear: 'nearly worn out' });
  await t.as('Bram', disallow, FURNITURE);
  await t.change('Bram', { position: BY.beds[0] });
  expect(await t.as('Bram', grab, { kind: 'iron bed' })).toMatchObject({ keptFor: 'Rosa' });
  await t.engine();
  expect(await t.kept()).toEqual([{ kind: 'iron bed', count: 1, ...worn }]);
  await t.change('Rosa', { inside: undefined, position: { x: 12, y: 5 } });
  await t.as('Rosa', collect);
  await t.engine();
  expect((await t.me('Rosa')).carrying).toEqual({ kind: 'iron bed', count: 1, ...worn });
});

test('in the home above a workshop too, and not in the workshop under it', async () => {
  const above = { x: slotCorner(1).x + 4, y: slotCorner(1).y + 5 };
  const t = await town({ building: 'smithy', bram: { at: inRoom(5, 7) }, rosa: { at: inRoom(6, 7), ...carrying('bed') } });
  await t.as('Bram', allow, FURNITURE);
  expect(await t.refused('Rosa', place)).toMatch(/the home of the smithy is upstairs/);
  await t.change('Rosa', { inside: upstairsOf(inPlaceOf('smithy')), position: above });
  const { id } = await t.as('Rosa', place);
  await t.engine();
  expect(await t.thing('Rosa', id)).toMatchObject({ text: expect.stringMatching(/^Your bed\./), actions: ['sleep', 'grab bed', 'price'] });
  await t.change('Bram', { inside: upstairsOf(inPlaceOf('smithy')), position: above });
  await t.as('Bram', disallow, FURNITURE);
  expect(await t.as('Bram', grab, { kind: 'bed' })).toMatchObject({ keptFor: 'Rosa' });
  await t.engine();
  expect(await t.kept()).toEqual([{ kind: 'bed', count: 1 }]);
});
