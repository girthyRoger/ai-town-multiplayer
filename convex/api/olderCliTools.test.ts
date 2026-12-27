// What a CLI from before tools (0.4.17) is told of them (epic town-p59): nothing, but for what it has in its own arms, so that
// the player can put that down or away. A belt stays where it is, and does its job unseen.
import { jest } from '@jest/globals';
import { character, collect, deposit, drop, equip, grab, look, make, trade, unequip } from '../town';
import { BUSY_NOW, RELEASED_CONTRACT, busySpot } from '../aiTown/busySpot.forTests';
import { TOOLS_CONTRACT } from '../contract';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(BUSY_NOW));
afterEach(() => void jest.restoreAllMocks());

const axe = (wear?: number) => ({ kind: 'wooden axe', count: 1, ...(wear ? { wear } : {}) });
/** Tess, as she is there but for some of it; `tell`: what a function answers her older CLI. */
async function tess(own: Parameters<Awaited<ReturnType<typeof busySpot>>['change']>[1]) {
  const spot = await busySpot();
  await spot.change('Tess', own);
  return { ...spot, tell: (fn: any, args: object = {}) => spot.on(RELEASED_CONTRACT)('Tess', fn, args) };
}

test('look is the same to the letter, whatever hangs on belts, lies on the ground, or is in the arms of another', async () => {
  const none = await tess({});
  const some = await tess({ belt: [axe(80)] });
  await some.change('Theo', { belt: [axe()] });
  await some.change('Rosa', { carrying: axe() });
  await some.setWorld({ stacks: [...(await none.stacks()), { id: 'stack:40,20', x: 40, y: 20, ...axe() }] });
  expect(JSON.stringify(await some.tell(look))).toBe(JSON.stringify(await none.tell(look)));
  expect(await some.tell(character)).toEqual(await none.tell(character));
});

test('a tool in its own arms is told as any goods are, with no word of its wear, and drop puts it down', async () => {
  const { tell, sent } = await tess({ carrying: axe(80), belt: [axe(10)] });
  expect((await tell(look)).me.carrying).toEqual({ kind: 'wooden axe', count: 1, told: '1 wooden axe' });
  const put = await tell(drop);
  expect(put).toMatchObject({ kind: 'wooden axe', put: 1, holding: null });
  expect(put).not.toHaveProperty('belt');
  expect(put).not.toHaveProperty('text');
  expect((await sent()).map(({ args }: { args: object }) => args)).toMatchObject([{ playerId: 'p:1' }]);
  // It is not picked up again: this CLI is not told that it lies there.
  await expect(tell(grab)).rejects.toMatchObject({ data: expect.not.stringContaining('axe') });
});

test('a tool in its arms goes into its store', async () => {
  const { tell } = await tess({ carrying: axe(80), inside: 'bakery', position: { x: 104, y: 5 } });
  expect(await tell(deposit)).toMatchObject({ kind: 'wooden axe', deposited: 1 });
});

test('a tool kept for it stays kept, and it is told why', async () => {
  const { tell, setWorld, characterOf, sent } = await tess({ position: { x: 19, y: 26 } });
  await setWorld({ kept: [{ character: characterOf('Tess'), items: [axe()] }] });
  await expect(tell(collect)).rejects.toMatchObject({ data: expect.stringMatching(/wooden axe.*Collecting it needs a newer town CLI\. Update the town CLI\.$/) });
  expect(await sent()).toEqual([]);
});

test('its commands for tools are refused, and nobody can offer it one', async () => {
  const { tell, on, change } = await tess({ carrying: axe() });
  for (const [fn, args] of [[equip, { tool: 'wooden axe' }], [unequip, { tool: 'wooden axe' }], [make, { what: 'wooden axe' }]] as const) {
    await expect(tell(fn, args)).rejects.toMatchObject({ data: expect.stringMatching(/needs a newer town CLI\. Update the town CLI\.$/) });
  }
  await change('Finn', { position: { x: 40, y: 21 }, belt: [axe()] });
  await expect(on(TOOLS_CONTRACT)('Finn', trade, { what: 'offer', name: 'Tess', give: [{ what: 'wooden axe', count: 1 }], want: [] })).rejects.toMatchObject({ data: expect.stringContaining("Tess can't trade wooden axe") });
});
