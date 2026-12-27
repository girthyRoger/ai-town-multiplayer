// What a CLI from before the ground was told by cells is sent (town-zy8.6): CLI 0.19.1, on contract 0.4.17, reads the
// distances and directions of `look`, and finds "Nearest: a tree 8 cells north" in a refusal to say how to walk there.
// So all of it is held to the letter, at one busy spot, as server 0.18.1 (d80a5e4) sent it. The spot is in the old town, but
// `look` takes the size of the map it tells, and the classes of tiles, from data/: only a change there may change the reply.
import { jest } from '@jest/globals';
import { chop, deposit, eat, fish, grab, harvest, look, mill, moveTo, read, sellOrRefuse, trade, water } from './town';
import type { Point } from './util/types';
import { BUSY_NOW, RELEASED_CONTRACT, busySpot } from './aiTown/busySpot.forTests';
import lookThen from './util/fixtures/busy-spot-look.json';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(BUSY_NOW));
afterEach(() => void jest.restoreAllMocks());

const lines = (reply: unknown) => JSON.stringify(reply, null, 2);

test('look at the busy spot: every field, in its order', async () => {
  const { on } = await busySpot();
  expect(lines(await on(RELEASED_CONTRACT)('Tess', look))).toBe(lines(lookThen));
});

const aWheat = [{ what: 'wheat', count: 1 }];
type Refusal = { who: string; from?: Point; fn: any; args?: object; told: string };
test.each<[string, Refusal]>([
  ['a stack, with how many', { who: 'Tess', fn: eat, told: "There's nothing to eat within reach. Nearest: a stack of 3 bread 5 cells east, by the meadow." }],
  ['a berry bush', { who: 'Tess', fn: eat, args: { food: 'berries' }, told: "There's no berry bush within reach. Nearest: a berry bush 8 cells north-west, by the copse." }],
  ['a tree', { who: 'Tess', fn: chop, told: "There's no tree within reach. Nearest: a tree 8 cells north, by the copse." }],
  ['the windmill, by its own name', { who: 'Tess', fn: mill, told: "There's no windmill within reach. Nearest: the windmill 4 cells south-east." }],
  ['the stand', { who: 'Tess', fn: sellOrRefuse, told: "There's nothing that buys within reach. Nearest: a stand 4 cells south, by the north road." }],
  ['water', { who: 'Rosa', fn: grab, args: { kind: 'water' }, told: "There's no water within reach. Nearest: water 13 cells south-west, by the lake." }],
  ['the board', { who: 'Moss', fn: read, told: "There's nothing to read within reach. Nearest: a board 14 cells west, by the west road." }],
  ["another's field", { who: 'Moss', fn: water, told: "There's no field within reach. Nearest: a field 4 cells north-east, by the copse." }],
  ['a ripe crop of their own', { who: 'Tess', from: { x: 34, y: 23 }, fn: harvest, told: "There's no ripe crop within reach. Nearest: a ripe crop 5 cells north-east, by the meadow." }],
  ['their own field, further off than another\'s', { who: 'Tess', from: { x: 34, y: 23 }, fn: water, told: "There's no field within reach. Your field is 4 cells east, by the meadow." }],
  ['a fishing spot', { who: 'Moss', fn: fish, told: "You're not at a fishing spot. Nearest: a fishing spot 12 cells south, by the lake." }],
  ['a fishing spot they stand beside', { who: 'Moss', from: { x: 38, y: 36 }, fn: fish, told: "You're not at a fishing spot. Nearest: a fishing spot 1 cell south, by the lake. One fishes standing on it." }],
  ['nothing, as none is in view', { who: 'Tess', fn: deposit, told: "There's no store within reach, and none in view." }],
  ['nothing, as they walk to what is not in view', { who: 'Tess', fn: moveTo, args: { target: 'oven' }, told: "You can't see an oven from here." }],
  ['someone too far away to trade with', { who: 'Tess', fn: trade, args: { what: 'offer', name: 'Theo', give: aWheat, want: [] }, told: 'Theo is 4 cells west: too far away to trade.' }],
])('a refusal that points to %s', async (_, { who, from, fn, args, told }) => {
  const { on, standAt } = await busySpot();
  if (from) await standAt(who, from);
  await expect(on(RELEASED_CONTRACT)(who, fn, args)).rejects.toMatchObject({ data: told });
});
