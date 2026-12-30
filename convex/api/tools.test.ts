// What a player is told of tools, and the commands for them (epic town-p59), as a CLI that knows of tools is answered.
import { jest } from '@jest/globals';
import { character, collect, deposit, drop, equip, grab, join, look, make, store, trade, unequip, withdraw } from '../town';
import { BUSY_NOW, busySpot } from '../aiTown/busySpot.forTests';
import { SWAP_CONTRACT, TOOLS_CONTRACT } from '../contract';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(BUSY_NOW));
afterEach(() => void jest.restoreAllMocks());

const axe = (wear?: number) => ({ kind: 'wooden axe', count: 1, ...(wear ? { wear } : {}) });
const hoe = (wear?: number) => ({ ...axe(wear), kind: 'wooden hoe' });
/** Tess, as she is there but for some of it; `tell`: what a function answers her. */
async function tess(own: Parameters<Awaited<ReturnType<typeof busySpot>>['change']>[1]) {
  const spot = await busySpot();
  await spot.change('Tess', own);
  return { ...spot, newest: (fn: any, args: object = {}) => spot.on(SWAP_CONTRACT)('Tess', fn, args), tell: (fn: any, args: object = {}) => spot.on(TOOLS_CONTRACT)('Tess', fn, args) };
}
const refused = (told: string) => ({ data: told });

test("one's own belt is told with a word for the wear and never a number; another's, by what hangs there", async () => {
  const { tell, change, on } = await tess({ belt: [axe(80), hoe(12)] });
  await change('Theo', { belt: [axe(80)] });
  const seen = await tell(look);
  expect(seen.me.belt).toMatchObject([
    { kind: 'wooden axe', told: '1 wooden axe', wear: 'nearly worn out' },
    { kind: 'wooden hoe', told: '1 wooden hoe' },
  ]);
  expect(seen.players.filter((p: object) => 'belt' in p)).toMatchObject([{ name: 'Theo', belt: ['wooden axe'] }]);
  expect(seen.me.belt).toMatchObject((await tell(character)).belt);
  // Theo sees what Tess has on hers, and Rosa has none to be seen.
  expect(JSON.stringify(await on(TOOLS_CONTRACT)('Theo', look))).toContain('"belt":["wooden axe","wooden hoe"]');
  expect(JSON.stringify(seen)).not.toMatch(/"wear":\d/);
});

test('with no tools, no belt is told in look, and an empty one in what a character is', async () => {
  const { tell } = await tess({});
  expect(await tell(look)).not.toHaveProperty('me.belt');
  expect((await tell(character)).belt).toEqual([]);
});

test('look offers to hang the tool in the arms on the belt, and to take one off it, where there is a place for it', async () => {
  const canDo = async (own: object) => {
    const { me } = await (await tess(own)).tell(look);
    return [me.carrying?.actions, me.belt?.map((t: { actions?: string[] }) => t.actions)];
  };
  expect(await canDo({ carrying: axe(20), belt: [hoe()] })).toEqual([['equip wooden axe'], [undefined]]);
  expect(await canDo({ carrying: axe(), belt: [hoe(), hoe()] })).toEqual([undefined, [undefined, undefined]]);
  expect(await canDo({ carrying: undefined, belt: [hoe(), axe()] })).toEqual([undefined, [['unequip wooden hoe'], ['unequip wooden axe']]]);
  // Not with wheat in the arms, nor asleep.
  expect(await canDo({ belt: [hoe()] })).toEqual([undefined, [undefined]]);
  const sleep = { on: 'ground', since: 0 };
  expect(await canDo({ carrying: axe(), belt: [hoe()], sleep })).toEqual([undefined, [undefined]]);
  expect(await canDo({ carrying: undefined, belt: [hoe()], sleep })).toEqual([undefined, [undefined]]);
});

test('equip and unequip say where the tool is now', async () => {
  const { tell, sent } = await tess({ carrying: axe(20) });
  expect(await tell(equip, { tool: 'Wooden Axe' })).toEqual({ did: 'equipped', tool: 'wooden axe', belt: [{ kind: 'wooden axe', told: '1 wooden axe' }], holding: null, text: 'The wooden axe is on your belt. With it you cut down trees 25% faster than with bare hands. It wears with use.' });
  // Sent, and not applied yet by the engine: the next goes by what it leaves.
  expect(await tell(unequip, { tool: 'wooden axe' })).toMatchObject({ did: 'unequipped', belt: [], holding: { kind: 'wooden axe', count: 1 }, text: 'The wooden axe is off your belt, and in your arms. It does nothing there.' });
  expect((await sent()).map(({ name }: { name: string }) => name)).toEqual(['equip', 'unequip']);
});

test.each<[string, object, any, object, string | RegExp]>([
  ['what is no tool', {}, equip, { tool: 'wheat' }, '"wheat" is no tool.'],
  ['a tool not in the arms', {}, equip, { tool: 'wooden axe' }, /wooden axe/],
  ['a belt that is full', { carrying: axe(), belt: [hoe(), hoe(9)] }, equip, { tool: 'wooden axe' }, /belt is full/],
  ['a tool not on the belt', { carrying: undefined }, unequip, { tool: 'wooden axe' }, /wooden axe.*belt/],
  ['arms that are full', { belt: [axe()] }, unequip, { tool: 'wooden axe' }, /3 wheat/],
  ['a food', { carrying: { kind: 'wood', count: 4 } }, make, { what: 'bread' }, /^You can't make "bread"\. What can be made at a workbench: /],
  ['no workbench in view', { carrying: { kind: 'wood', count: 4 } }, make, { what: 'wooden axe' }, "There's no workbench within reach, and none in view."],
])('refused: %s', async (_, own, fn, args, told) => {
  const { tell, sent } = await tess(own);
  await expect(tell(fn, args)).rejects.toMatchObject({ data: typeof told === 'string' ? told : expect.stringMatching(told) });
  expect(await sent()).toEqual([]);
});

// Swaps (town-p59.25).
const pickaxe = { kind: 'copper pickaxe', count: 1 };
const lying = (tool: { kind: string; count: number }) => ({ stacks: [{ id: 'stack:39,21', x: 39, y: 21, ...tool }] });
/** Tess at the chest in the old town's bakery, with some tools in it. */
async function atChest(own: Parameters<typeof tess>[0], items: Array<{ kind: string; count: number; wear?: number }>) {
  const spot = await tess({ ...own, inside: 'bakery', position: { x: 104, y: 5 } });
  await spot.setWorld({ stores: [{ store: 'chest', character: spot.characterOf('Tess'), items }] });
  return spot;
}

test('on a full belt the tool for the same job is swapped by itself, and the answer says where it is', async () => {
  const { tell, newest } = await tess({ carrying: { ...axe(), kind: 'iron axe' }, belt: [axe(80), hoe()] });
  expect((await newest(look)).me.carrying.actions).toEqual(['equip iron axe --swap wooden axe']);
  expect(await tell(equip, { tool: 'iron axe' })).toMatchObject({ belt: [{ kind: 'wooden hoe' }, { kind: 'iron axe' }], holding: { kind: 'wooden axe' }, off: { kind: 'wooden axe' }, from: 'arms', text: expect.stringMatching(/^The iron axe is on your belt\. With it you cut.* The wooden axe is in your arms now\.$/) });
});

test('no other tool comes off unasked: the refusal has each command that would do it, for a CLI that has them', async () => {
  const { tell, newest, sent } = await tess({ carrying: pickaxe, belt: [axe(), hoe()] });
  const why = 'Your belt is full: a wooden axe and a wooden hoe.';
  await expect(tell(equip, { tool: 'copper pickaxe' })).rejects.toMatchObject(refused(why));
  await expect(newest(equip, { tool: 'copper pickaxe' })).rejects.toMatchObject(refused(`${why} To swap it for one on your belt: town equip copper pickaxe --swap wooden axe, or town equip copper pickaxe --swap wooden hoe.`));
  await expect(newest(equip, { tool: 'copper pickaxe', swap: 'mallet' })).rejects.toMatchObject({ data: expect.stringMatching(/^There's no mallet on your belt\. To swap it/) });
  expect(await sent()).toEqual([]);
  expect((await newest(look)).me.carrying.actions).toEqual(['equip copper pickaxe --swap wooden axe', 'equip copper pickaxe --swap wooden hoe']);
  expect((await tell(look)).me.carrying).not.toHaveProperty('actions');
  expect(await newest(equip, { tool: 'copper pickaxe', swap: 'wooden hoe' })).toMatchObject({ belt: [{ kind: 'wooden axe' }, { kind: 'copper pickaxe' }], holding: { kind: 'wooden hoe' } });
});

test('one in the store changes places with one on the belt, and the arms keep what they hold; the store lists how', async () => {
  const { newest, tell, sent } = await atChest({ belt: [axe(), hoe()] }, [pickaxe, { kind: 'wheat', count: 4 }]);
  const actionsOf = async (as: typeof newest) => (await as(store)).items.filter((i: { count: number }) => i.count).map((i: { kind: string; actions?: string[] }) => [i.kind, i.actions]);
  expect(await actionsOf(newest)).toEqual(expect.arrayContaining([['copper pickaxe', ['equip copper pickaxe --swap wooden axe', 'equip copper pickaxe --swap wooden hoe']], ['wheat', undefined]]));
  expect(await actionsOf(tell)).toEqual(expect.arrayContaining([['copper pickaxe', undefined]]));
  await expect(newest(withdraw, { kind: 'copper pickaxe' })).rejects.toMatchObject({ data: expect.stringContaining('town equip copper pickaxe --swap wooden hoe') });
  expect(await newest(equip, { tool: 'copper pickaxe', swap: 'wooden hoe' })).toMatchObject({ holding: { kind: 'wheat', count: 3 }, from: 'store', text: expect.stringContaining('The wooden hoe is in your store now.') });
  // The next command goes by what it leaves.
  expect((await actionsOf(newest)).map(([kind]: [string]) => kind).sort()).toEqual(['wheat', 'wooden hoe']);
  expect(await sent()).toMatchObject([{ name: 'equip', args: { tool: 'copper pickaxe', swap: 'wooden hoe', store: 'chest' } }]);
});

test('a store with no room for the one that comes off keeps the other', async () => {
  const { newest, sent } = await atChest({ belt: [axe(), hoe()] }, [pickaxe, hoe(), hoe(), hoe()]);
  await expect(newest(equip, { tool: 'copper pickaxe', swap: 'wooden hoe' })).rejects.toMatchObject(refused("There's no room in your store for another wooden hoe, so it stays on your belt."));
  expect(await sent()).toEqual([]);
});

test('one on the ground is hung on the belt, or changes places with one there', async () => {
  const { newest, setWorld } = await tess({ belt: [axe(), hoe()] });
  await setWorld(lying(pickaxe));
  const lies = (await newest(look)).things.find((t: { kind: string }) => t.kind === 'copper pickaxe');
  expect(lies.actions).toEqual(['equip copper pickaxe --swap wooden axe', 'equip copper pickaxe --swap wooden hoe']);
  await expect(newest(grab, { kind: 'copper pickaxe' })).rejects.toMatchObject({ data: expect.stringContaining('town equip copper pickaxe --swap wooden axe') });
  expect(await newest(equip, { tool: 'copper pickaxe', swap: 'wooden axe' })).toMatchObject({ holding: { kind: 'wheat' }, from: 'ground', text: expect.stringContaining('The wooden axe is on the ground now.') });
  const other = await tess({ belt: [hoe()] });
  await other.setWorld(lying(pickaxe));
  expect(await other.newest(equip, { tool: 'copper pickaxe' })).toMatchObject({ belt: [{ kind: 'wooden hoe' }, { kind: 'copper pickaxe' }], holding: { kind: 'wheat' } });
});

const BENCH = { id: 'workbench:39,20', kind: 'workbench', x: 39, y: 20 };
test("at a workbench, which look tells with what can be made there of what is carried, make says what it begins", async () => {
  const { tell, putUp, on } = await tess({ carrying: { kind: 'wood', count: 5 } });
  await putUp({ ...BENCH, owner: { character: 'someone', name: 'Bram' } });
  const seen = JSON.stringify(await tell(look));
  expect(seen).toContain('"kind":"workbench"');
  expect(seen).toContain('"make wooden axe"');
  // Theo carries no wood.
  expect(JSON.stringify(await on(TOOLS_CONTRACT)('Theo', look))).not.toContain('"make ');
  expect(await tell(make, { what: 'wooden axe', count: 3, because: 'to fell trees' })).toEqual({ tool: 'wooden axe', count: 2, told: '2 wooden axes', already: false, asked: 3, text: 'You begin to make 2 wooden axes: what you carry is enough for 2.' });
  expect(await tell(make, { what: 'wooden axe' })).toMatchObject({ already: true, text: 'You are making a wooden axe already.' });
});

test('with too little wood, what is lacking is said, and never what it takes', async () => {
  const { tell, putUp } = await tess({ carrying: { kind: 'wood', count: 1 } });
  await putUp(BENCH);
  await expect(tell(make, { what: 'wooden axe' })).rejects.toMatchObject({ data: expect.not.stringMatching(/\b2\b|two/) });
});

test('drop puts down the tool that is named, off the belt, and what is in the arms stays there', async () => {
  const { tell } = await tess({ belt: [axe(80), hoe()] });
  expect(await tell(drop, { tool: 'wooden axe' })).toMatchObject({ kind: 'wooden axe', put: 1, holding: { kind: 'wheat', count: 3 }, belt: [{ kind: 'wooden hoe' }], text: 'The wooden axe is off your belt, and on the ground.' });
  await expect(tell(drop, { tool: 'wooden axe' })).rejects.toMatchObject({ data: expect.stringContaining('wooden axe') });
  await expect(tell(drop, { tool: 'bread' })).rejects.toMatchObject({ data: expect.stringContaining('bread') });
  await expect(tell(drop, { tool: 'nonsense' })).rejects.toMatchObject(refused('"nonsense" is nothing you can put down.'));
  // The axe lies there now.
  await expect(tell(drop, { tool: 'wooden hoe' })).rejects.toMatchObject(refused("There's a wooden axe where you stand, and a cell holds only one kind of thing."));
  expect(await (await tess({})).tell(drop, { tool: 'wheat' })).toMatchObject({ kind: 'wheat', put: 3, holding: null });
});

test('a tool picked up hangs on the belt, and the answer says so', async () => {
  const { tell, setWorld } = await tess({ belt: [hoe()] });
  await setWorld({ stacks: [{ id: 'stack:39,21', x: 39, y: 21, ...axe(80) }] });
  expect(await tell(grab, { kind: 'wooden axe' })).toMatchObject({ kind: 'wooden axe', taken: 1, holding: { kind: 'wheat' }, belt: [{ kind: 'wooden hoe' }, { kind: 'wooden axe', wear: 'nearly worn out' }], text: 'The wooden axe is on your belt. With it you cut down trees 25% faster than with bare hands. It wears with use.' });
});

test('a store lists tools with how many are nearly worn out, and gives the least worn', async () => {
  const { tell, setWorld, characterOf, change } = await tess({ carrying: axe(80) });
  // The chest in the old town's bakery.
  await setWorld({ stores: [{ store: 'chest', character: characterOf('Tess'), items: [axe(10), axe(30)] }] });
  await change('Tess', { inside: 'bakery', position: { x: 104, y: 5 } });
  const put = await tell(deposit, {});
  expect(JSON.stringify(put)).toContain('3 wooden axes (1 nearly worn out)');
  const out = await tell(withdraw, { kind: 'wooden axe' });
  expect(out).toMatchObject({ kind: 'wooden axe', withdrawn: 1, holding: null, belt: [{ kind: 'wooden axe' }], text: 'The wooden axe is on your belt. With it you cut down trees 25% faster than with bare hands. It wears with use.' });
});

test('what is kept for someone is collected onto the belt', async () => {
  const { tell, setWorld, characterOf, standAt } = await tess({});
  await setWorld({ kept: [{ character: characterOf('Tess'), items: [axe(80)] }] });
  await standAt('Tess', { x: 19, y: 26 });
  expect(await tell(collect)).toMatchObject({ kind: 'wooden axe', belt: [{ kind: 'wooden axe', wear: 'nearly worn out' }], holding: { kind: 'wheat' }, text: 'You collected 1 wooden axe. The wooden axe is on your belt. With it you cut down trees 25% faster than with bare hands. It wears with use.' });
});

test('who comes back into the town has the belt that was saved with their character', async () => {
  const { tell, setWorld, saveCharacter, sent } = await tess({});
  await saveCharacter('Tess', { belt: [axe(80)] });
  await setWorld({ players: [] });
  expect((await tell(character)).belt).toEqual([{ kind: 'wooden axe', told: '1 wooden axe', wear: 'nearly worn out' }]);
  await tell(join);
  expect(await sent()).toMatchObject([{ name: 'join', args: { belt: [axe(80)] } }]);
});

describe('a trade says what is nearly worn out', () => {
  const beside = { x: 39, y: 22 };
  const forAxe = { what: 'offer', give: [{ what: 'wooden axe', count: 1 }], want: [{ what: 'coins', count: 2 }] };
  /** Tess, and Finn beside her with coins; `finn`: what a function answers Finn. */
  const both = async (own: object, finns: object = {}) => {
    const spot = await tess(own);
    await spot.setWorld({ conversations: [] });
    // Who is offered a tool is known to have a CLI that knows of them.
    for (const name of ['Tess', 'Finn']) await spot.saveCharacter(name, { contract: TOOLS_CONTRACT });
    await spot.change('Finn', { position: beside, coins: 5, ...finns });
    return { ...spot, finn: (fn: any, args: object = {}) => spot.on(TOOLS_CONTRACT)('Finn', fn, args) };
  };
  test('to who is offered it, and to who offers it', async () => {
    const { tell, finn } = await both({ belt: [axe(80)] });
    const made = JSON.stringify(await tell(trade, { ...forAxe, name: 'Finn' }));
    expect(made).toContain('You offer Finn 1 nearly worn out wooden axe for 2 coins.');
    expect(JSON.stringify(await finn(look))).toContain('"wear":"nearly worn out"');
    expect(await finn(trade, { what: 'accept', name: 'Tess' })).toMatchObject({ did: 'traded', holding: null, belt: [{ kind: 'wooden axe', wear: 'nearly worn out' }] });
  });
  test('and one that is, is not given for one that was asked for', async () => {
    const { tell, finn } = await both({ coins: 5 }, { belt: [axe(80)] });
    await tell(trade, { what: 'offer', name: 'Finn', give: [{ what: 'coins', count: 2 }], want: [{ what: 'wooden axe', count: 1 }] });
    expect(await finn(trade, { what: 'accept', name: 'Tess' })).toMatchObject({ did: 'over', how: 'failed', text: expect.stringContaining('came to nothing: your wooden axe is nearly worn out.') });
  });
  test('who has none is told all the places it was looked for', async () => {
    const { tell } = await both({});
    await expect(tell(trade, { ...forAxe, name: 'Finn' })).rejects.toMatchObject(refused('You have no wooden axes, in your arms, on your belt or in your store.'));
  });
});

test('what a tool does is told of one on the ground, in the arms and on the belt, and of any of them that is asked about', async () => {
  const { tell, setWorld } = await tess({ carrying: axe(), belt: [hoe(80)] });
  const { me } = await tell(look);
  expect([me.carrying, ...me.belt]).toMatchObject([{ kind: 'wooden axe', does: 'cuts down trees 25% faster than bare hands' }, { kind: 'wooden hoe', does: 'tills soil 25% faster than bare hands' }]);
  expect((await tell(look, { about: 'wooden hoe' })).about).toMatchObject({ name: 'your wooden hoe', text: 'It is on your belt, and nearly worn out. With it you till soil 25% faster than with bare hands. It wears with use.' });
  expect((await tell(look, { about: 'my wooden axe' })).about.text).toMatch(/^It is in your arms\. It does nothing there\. On your belt it cuts down trees /);
  await setWorld({ stacks: [{ id: 'stack:39,21', x: 39, y: 21, ...axe(), kind: 'copper pickaxe' }] });
  expect((await tell(look)).things).toContainEqual(expect.objectContaining({ kind: 'copper pickaxe', text: 'mines copper rocks and iron rocks, 20% faster than a wooden pickaxe' }));
  expect((await tell(look, { about: 'copper pickaxe' })).about.text).toMatch(/^A copper pickaxe mines copper rocks and iron rocks, 20% faster than a wooden pickaxe\. It does so only on your belt/);
});
