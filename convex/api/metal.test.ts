// What a player is told of rocks, a smithy and the knife, and the commands for them (epics town-beo, town-r1r), as a CLI that
// knows of them is answered. What an older one is told: nothing (olderCliMetal.test.ts).
import { jest } from '@jest/globals';
import { cook, gut, look, make, mine, moveTo, put, smelt } from '../town';
import { BUSY_NOW, RELEASED_CONTRACT, busySpot } from '../aiTown/busySpot.forTests';
import { metalSpot } from '../aiTown/metalSpot.forTests';
import { SMITHY_CONTRACT } from '../contract';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(BUSY_NOW));
afterEach(() => void jest.restoreAllMocks());

/** Tess in the busy spot, beside a furnace and an anvil of her own, or of Theo's, and two rocks. */
async function tess(own: Parameters<typeof metalSpot>[1] = {}, more: Parameters<typeof metalSpot>[2] = {}) {
  const spot = await metalSpot(await busySpot(), own, more);
  return { ...spot, tell: (fn: any, args: object = {}) => spot.on(SMITHY_CONTRACT)('Tess', fn, args) };
}
const belt = (...kinds: string[]) => kinds.map((kind) => ({ kind, count: 1 }));
const thing = (seen: any, kind: string) => seen.things.find((t: { kind: string }) => t.kind === kind);

test('look tells rocks, rubble, the furnace and the anvil, with what can be done there now', async () => {
  const { tell } = await tess({ belt: belt('wooden pickaxe', 'mallet'), carrying: { kind: 'copper ore', count: 2 } }, { mined: true, furnace: { 'copper ore': 1, wood: 1 }, anvil: { copper: 1 } });
  const seen = await tell(look);
  expect(thing(seen, 'copper rock')).toMatchObject({ state: 'can be mined', actions: ['mine'] });
  expect(thing(seen, 'rubble')).toMatchObject({ state: 'mined out, growing back', actions: [] });
  // Not iron: the pickaxe is of wood.
  expect(thing(seen, 'iron rock')).toMatchObject({ state: 'can be mined', actions: [] });
  // The arms hold ore, so no copper could go into them; more ore can, out of what is the owner's own.
  expect(thing(seen, 'furnace')).toMatchObject({ holds: ['copper ore', 'wood'], actions: ['put furnace', 'grab copper ore', 'price'] });
  expect(thing(seen, 'anvil')).toMatchObject({ holds: ['copper'], actions: ['price'] });
  // Nothing of how long, or how much.
  expect(JSON.stringify(['furnace', 'anvil', 'rubble'].map((kind) => thing(seen, kind)))).not.toMatch(/count|minedFor/);
});

test('look <rock> says that it can be mined, or that its ore is on the way back, as a sentence', async () => {
  const { tell } = await tess({}, { mined: true });
  const about = async (kind: string) => (await tell(look, { about: kind })).about.text;
  expect(await about('copper rock')).toMatch(/ It can be mined\.$/);
  expect(await about('rubble')).toMatch(/ It is mined out, growing back\.$/);
});

test('with empty arms smelting and forging are offered, by what would be made; a stranger is told whose it is, and offered neither', async () => {
  const holds = { furnace: { 'copper ore': 1, wood: 1 }, anvil: { copper: 1 } };
  const own = { belt: belt('mallet'), carrying: undefined };
  const seen = await (await tess(own, holds)).tell(look);
  expect([thing(seen, 'furnace').actions, thing(seen, 'anvil').actions]).toEqual([['smelt copper', 'grab copper ore', 'grab wood', 'price'], ['make nails', 'grab copper', 'price']]);
  const others = await (await tess(own, { ...holds, owner: 'Theo' })).tell(look);
  expect(['furnace', 'anvil'].map((kind) => thing(others, kind))).toMatchObject(['furnace', 'anvil'].map((kind) => ({ text: `Theo's ${kind}. Theo lets nobody else use it.`, actions: [] })));
});

test('mine says what it begins, and one walks to rubble by its name', async () => {
  const { tell, sent } = await tess({ belt: belt('wooden pickaxe') });
  expect(await tell(mine, { count: 3, because: 'for a pan' })).toEqual({ rock: 'copper rock', count: 2, already: false, asked: 3, text: 'You begin to mine 2 copper rocks: they are all within reach that you can mine now.' });
  expect(await tell(mine)).toMatchObject({ already: true, text: 'You are mining already.' });
  expect(await sent()).toMatchObject([{ name: 'mine', args: { count: 2, because: 'for a pan' } }]);
  expect(await (await tess({}, { mined: true })).tell(moveTo, { target: 'rubble' })).toMatchObject({ kind: 'thing' });
});

test('put, smelt and make, one after another before the engine has taken in the first', async () => {
  const { tell, sent } = await tess({ belt: belt('mallet'), carrying: { kind: 'copper scrap', count: 1 } }, { furnace: { wood: 1 }, anvil: { copper: 5, wood: 5 } });
  expect(await tell(put)).toMatchObject({ kind: 'copper scrap', put: 1, into: 'furnace', holds: ['wood', 'copper scrap'], holding: null });
  expect(await tell(smelt)).toEqual({ metal: 'copper', count: null, already: false, text: 'You begin to smelt copper.' });
  expect(await tell(smelt, { metal: 'copper ore' })).toMatchObject({ already: true });
  expect(await tell(make, { what: 'nails', count: 7 })).toEqual({ tool: 'nails', count: 10, told: '10 nails', already: false, text: 'You begin to make 10 nails at the anvil.' });
  expect(await tell(make, { what: 'nails' })).toMatchObject({ already: true, text: 'You are making nails already.' });
  expect(await tell(make, { what: 'Copper Axe' })).toMatchObject({ tool: 'copper axe', count: 1, text: 'You begin to make a copper axe at the anvil.' });
  expect((await sent()).map(({ name }: { name: string }) => name)).toEqual(['put', 'smelt', 'forge', 'forge']);
});

test.each<[string, object, boolean]>([
  ['raw fish and a knife', { belt: belt('iron knife'), carrying: { kind: 'raw fish', count: 3 } }, true],
  ['raw fish and no knife', { belt: belt('copper axe'), carrying: { kind: 'raw fish', count: 3 } }, false],
  ['a knife and no fish', { belt: belt('iron knife'), carrying: { kind: 'wheat', count: 3 } }, false],
])('look offers gut to one with %s', async (_, own, offered) => {
  const { tell, on } = await tess(own);
  const actions = async (contract?: string) => ((contract ? await on(contract)('Tess', look) : await tell(look)).me.carrying?.actions ?? []).includes('gut');
  expect(await actions()).toBe(offered);
  expect(await actions(RELEASED_CONTRACT)).toBe(false);
  if (offered) await tell(gut);
  // They are at it.
  expect(await actions()).toBe(false);
});

test('gut says how many', async () => {
  const { tell, sent } = await tess({ belt: belt('iron knife'), carrying: { kind: 'raw fish', count: 3 } });
  expect(await tell(gut)).toEqual({ count: 3, already: false, text: 'You begin to gut 3 raw fish.' });
  expect(await tell(gut)).toMatchObject({ already: true });
  expect(await sent()).toMatchObject([{ name: 'gut' }]);
});

test.each<[string, number, { count: number; asked?: number; text: string }, number | undefined]>([
  ['fewer than they carry', 2, { count: 2, text: 'You begin to gut 2 raw fish.' }, 2],
  ['more than they carry', 9, { count: 3, asked: 9, text: 'You begin to gut 3 raw fish: you carry no more.' }, undefined],
])('gut takes a count: %s', async (_, asked, answer, inInput) => {
  const { tell, sent } = await tess({ belt: belt('iron knife'), carrying: { kind: 'raw fish', count: 3 } });
  expect(await tell(gut, { count: asked })).toEqual({ already: false, ...answer });
  expect((await sent())[0].args.count).toBe(inInput);
  expect(await tell(gut)).toMatchObject({ already: true, count: answer.count });
});

test('who works at a rock, a furnace, an anvil, a saw bench or a millstone is seen at it, as one who fishes is', async () => {
  const { on, change } = await tess();
  const seen = async (contract: string) => (await on(contract)('Tess', look)).players.find((p: { name: string }) => p.name === 'Theo').activity;
  const works = [
    { doing: 'fishing', thingId: 'x', left: 9, done: 0, seed: 1 },
    { doing: 'mining', thingId: 'rock:0', left: 9, done: 0, count: 1 },
    { doing: 'smelting', thingId: 'furnace:38,20', left: 9, done: 0 },
    { doing: 'forging', thingId: 'anvil:39,20', left: 9, done: 0 },
    { doing: 'sawing', thingId: 'x', left: 9, done: 0 },
    { doing: 'milling', worked: 0 },
  ];
  const told = [];
  for (const crafting of works) {
    await change('Theo', { farming: undefined, crafting } as object);
    told.push([await seen(SMITHY_CONTRACT), (await seen('0.4.17')) ?? null]);
  }
  // An older CLI has no word for the new ones.
  expect(told).toEqual([['fishing', 'fishing'], ['mining', null], ['smelting', null], ['forging', null], ['sawing', null], ['milling', 'milling']]);
});

test('cook says that it is gutted fish that is on the fire', async () => {
  const { tell, standAt } = await tess({ carrying: { kind: 'gutted fish', count: 2 } });
  await standAt('Tess', { x: 34, y: 30 });
  expect((await tell(look)).things.flatMap((t: { actions?: string[] }) => t.actions ?? []).filter((action: string) => action.startsWith('cook'))).toEqual(['cook gutted fish']);
  expect(await tell(cook, { food: 'gutted fish' })).toMatchObject({ food: 'cooked fish', raw: { kind: 'gutted fish', count: 2 }, already: false });
});

test.each<[string, Parameters<typeof tess>, any, object, string]>([
  ['no pickaxe', [{}], mine, {}, 'Rock is mined with a pickaxe, and there is none on your belt.'],
  ['a pickaxe of wood on iron', [{ belt: belt('wooden pickaxe') }, { rocks: ['iron rock'] }], mine, {}, 'Your pickaxe is too soft for an iron rock: it takes one of a harder make.'],
  ['rubble alone', [{ belt: belt('wooden pickaxe') }, { rocks: ['copper rock'], mined: true }], mine, {}, 'There is only rubble within reach: its ore is mined out, and comes back in time.'],
  ['nothing in the furnace', [{ carrying: undefined }], smelt, {}, 'There is nothing that can be smelted in this furnace as it is. It has no wood in it to burn either. The book "Hammer and Tongs" (smithing), at the bookshelf in the public house, tells what goes into a furnace.'],
  ['ore with no wood', [{ carrying: undefined }, { furnace: { 'copper ore': 3 } }], smelt, { metal: 'copper' }, 'This furnace has no wood in it to burn. The book "Hammer and Tongs" (smithing), at the bookshelf in the public house, tells what to make copper of.'],
  ['ore with no wood, of no metal in particular', [{ carrying: undefined }, { furnace: { 'iron ore': 3 } }], smelt, {}, 'This furnace has no wood in it to burn. The book "Hammer and Tongs" (smithing), at the bookshelf in the public house, tells what goes into a furnace.'],
  ['nothing in the furnace, by one with the book', [{ carrying: undefined, books: ['smithing'] }], smelt, { metal: 'copper' }, 'This furnace has no wood in it to burn, and what is in it does not make copper. Your copy of "Hammer and Tongs" (smithing) says what to make copper of: it is read at the bookshelf in the public house.'],
  ['no metal', [{}], smelt, { metal: 'gold' }, 'You can\'t smelt "gold". What can be smelted: copper, iron.'],
  ['no hammer', [{}, { anvil: { copper: 9, wood: 9 } }], make, { what: 'copper axe' }, 'This is forged with a hammer, and there is none on your belt. A mallet is one.'],
  ['too little on the anvil', [{ belt: belt('mallet') }, { anvil: { copper: 1, wood: 9 } }], make, { what: 'copper axe' }, 'What is in this anvil does not make a copper axe. The book "Hammer and Tongs" (smithing), at the bookshelf in the public house, tells what to make a copper axe of.'],
  ["another's anvil", [{ belt: belt('mallet') }, { anvil: { copper: 9 }, owner: 'Theo' }], make, { what: 'nails' }, "That is Theo's anvil, and Theo lets nobody else use it."],
  ["another's furnace", [{}, { furnace: { 'copper ore': 9, wood: 9 }, owner: 'Theo' }], smelt, {}, "That is Theo's furnace, and Theo lets nobody else use it."],
  ["ore into another's furnace", [{ carrying: { kind: 'copper ore', count: 1 } }, { owner: 'Theo' }], put, { kind: 'furnace' }, "That is Theo's furnace, and Theo lets nobody else use it."],
  ['what does not go into the furnace', [{ carrying: { kind: 'wheat', count: 1 } }], put, { kind: 'furnace' }, "Wheat can't be put into a furnace. The book \"Hammer and Tongs\" (smithing), at the bookshelf in the public house, tells what goes into a furnace. town drop puts it down."],
  ['no knife', [{ carrying: { kind: 'raw fish', count: 3 } }], gut, {}, 'A fish is gutted with a knife, and there is none on your belt.'],
  ['no fish', [{ belt: belt('copper knife'), carrying: undefined }], gut, {}, `You're not carrying any raw fish. The book "Still Waters: An Angler's Notes" (fishing), at the bookshelf in the public house, tells what to make gutted fish of.`],
])('refused: %s', async (_, [own, more], fn, args, told) => {
  const { tell, sent } = await tess(own, more);
  await expect(tell(fn, args)).rejects.toMatchObject({ data: told });
  expect(await sent()).toEqual([]);
});

test('with no furnace, anvil or rock in reach, it is told where the nearest is', async () => {
  const { tell, standAt } = await tess({ belt: belt('wooden pickaxe', 'mallet') });
  await standAt('Tess', { x: 39, y: 24 });
  await expect(tell(smelt, { metal: 'copper' })).rejects.toMatchObject({ data: expect.stringMatching(/^There's no furnace within reach\. Nearest: a furnace at \(\d+, \d+\)\.$/) });
  await expect(tell(make, { what: 'nails' })).rejects.toMatchObject({ data: expect.stringMatching(/^There's no anvil within reach\. Nearest: an anvil at/) });
  await expect(tell(mine)).rejects.toMatchObject({ data: expect.stringMatching(/^There's no rock to mine within reach\. Nearest: an? (copper|iron) rock at/) });
});

test('what can be made is told by name, and nothing of what it takes', async () => {
  const { tell } = await tess();
  await expect(tell(make, { what: 'bread' })).rejects.toMatchObject({ data: expect.stringMatching(/^You can't make "bread"\. What can be made at a workbench: wooden axe, .*; at an anvil: nails, copper blade, copper axe, .*\.$/) });
});
