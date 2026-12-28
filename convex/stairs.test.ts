// The floor above a smithy, a bakery and a mill, and the stairs to it (town-1cf.1).
import { jest } from '@jest/globals';
import { RELEASED_CONTRACT } from './aiTown/busySpot.forTests';
import { NOW, homesTown, inPlaceOf, inRoom } from './aiTown/homesTown.forTests';
import { upstairsOf } from './aiTown/areas';
import { LAYOUTS, slotCorner } from './aiTown/rooms';
import { buy, door, invite, look, move, moveTo, stairs, takeDown } from './town';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

const SMITHY = inPlaceOf('smithy');
const UPSTAIRS = upstairsOf(SMITHY);
const { cells: STAIRS, end: UP_END } = LAYOUTS.upperRoom.stairs!;
const DOWN_END = LAYOUTS.smithyRoom.stairs!.end;
const above = (x: number, y: number) => ({ x: slotCorner(1).x + x, y: slotCorner(1).y + y });
/** Next to the stairs, on each floor. */
const [BY_STAIRS, BY_STAIRS_ABOVE] = [inRoom(8, 7), above(8, 6)];
const upstairs = (at = BY_STAIRS_ABOVE) => ({ at, inside: UPSTAIRS });
const talk = { id: 'c:1', creator: 'p:1', created: NOW, numMessages: 0, participants: ['p:1', 'p:2'].map((playerId) => ({ playerId, invited: NOW, status: { kind: 'participating', started: NOW } })) };
const smithy = (own: Parameters<typeof homesTown>[0] = {}) => homesTown({ building: 'smithy', ...own });

test('the stairs take one up and down again, told to those who see it, and no floor sees the other', async () => {
  const t = await smithy({ bram: { at: BY_STAIRS } });
  await t.heard('Rosa');
  expect((await t.as('Bram', look)).me.inside).toEqual({ id: SMITHY, name: "Bram's smithy", floor: 'downstairs', building: "Bram's smithy" });
  expect((await t.as('Bram', look)).things.find((x: any) => x.kind === 'stairs')).toMatchObject({ state: 'up', actions: ['stairs'], leadsTo: "the upstairs of Bram's smithy" });
  expect(await t.as('Bram', stairs)).toEqual({ way: 'up', place: "Bram's smithy" });
  await t.engine();
  expect(await t.me('Bram')).toMatchObject({ inside: UPSTAIRS, position: above(UP_END[0], UP_END[1]) });
  expect((await t.heard('Rosa')).filter((e) => e.kind === 'door')).toMatchObject([{ way: 'up', text: 'Bram goes upstairs.' }]);
  const { me, players, things, room } = await t.as('Bram', look);
  expect(me.inside).toEqual({ id: UPSTAIRS, name: "the upstairs of Bram's smithy", floor: 'upstairs', building: "Bram's smithy", home: 'bare' });
  expect([players, things.map((x: any) => [x.kind, x.state, x.leadsTo])]).toEqual([[], [['stairs', 'down', "Bram's smithy"]]]);
  expect(room).toBe("You are upstairs in Bram's smithy; its stairs lead down.");
  expect(await t.refused('Bram', invite, { name: 'Rosa' })).toMatch(/see|view/);
  expect(await t.refused('Bram', door)).toMatch(/no door up here/);
  // With someone at the end of the stairs, one comes out beside them.
  await t.change('Rosa', { position: inRoom(DOWN_END[0], DOWN_END[1]) });
  await t.heard('Rosa');
  expect(await t.as('Bram', stairs)).toMatchObject({ way: 'down' });
  await t.engine();
  const down = await t.me('Bram');
  expect(down.inside).toBe(SMITHY);
  expect(Math.hypot(down.position.x - inRoom(...(DOWN_END as [number, number])).x, down.position.y - inRoom(...(DOWN_END as [number, number])).y)).toBe(1);
  expect((await t.heard('Rosa')).filter((e) => e.kind === 'door').map((e) => e.text)).toEqual(['Bram comes down the stairs.']);
});

test('they are walked to by name; a cell of the other floor is refused, with the way there; no stairs in a conversation, asleep, or out of reach', async () => {
  const t = await smithy({ rosa: upstairs(above(4, 7)) });
  expect((await t.as('Bram', moveTo, { target: 'stairs' })).destination).toEqual(expect.objectContaining({ x: expect.any(Number) }));
  await t.engine(10_000);
  expect(await t.as('Bram', stairs)).toMatchObject({ way: 'up' });
  expect(await t.refused('Bram', move, above(5, 5))).toMatch(/is upstairs\. The stairs lead there: town move stairs, then town stairs\./);
  expect(await t.refused('Rosa', move, inRoom(5, 5))).toMatch(/is downstairs\. The stairs lead there/);
  expect(await t.refused('Rosa', move, { x: 2, y: 2 })).toMatch(/The stairs lead down to its door/);
  expect(await t.refused('Rosa', moveTo, { target: 'door' })).toMatch(/no door up here/);
  expect(await t.refused('Rosa', stairs)).toMatch(/not next to any stairs/);
  await t.change('Rosa', { ...upstairs(), position: BY_STAIRS_ABOVE, sleep: { on: 'ground', since: NOW } });
  expect(await t.refused('Rosa', stairs)).toMatch(/asleep/);
  const talking = await smithy({ bram: { at: BY_STAIRS }, world: { conversations: [talk] } });
  expect(await talking.refused('Bram', stairs)).toMatch(/in a conversation/);
});

test('an older CLI is told of them as a door, and goes up and down by it', async () => {
  const t = await smithy({ bram: { at: BY_STAIRS } });
  const seen = (await t.as('Bram', look, {}, RELEASED_CONTRACT)).things.filter((x: any) => x.kind === 'door' || x.kind === 'stairs');
  expect(seen.map((x: any) => [x.kind, x.state])).toEqual(expect.arrayContaining([['door', 'in'], ['door', 'out']]));
  // The door it walks to by that name is the way out, though the stairs are nearer.
  expect((await t.as('Bram', moveTo, { target: 'door' }, RELEASED_CONTRACT)).destination.y).toBe(BY_STAIRS.y + 1);
  await t.engine();
  expect(await t.as('Bram', door, {}, RELEASED_CONTRACT)).toEqual({ way: 'in', place: "the upstairs of Bram's smithy" });
  // It waits until it is told that it is in a room, which is so once it is upstairs.
  expect((await t.as('Bram', look, {}, RELEASED_CONTRACT)).me.inside).toBeUndefined();
  await t.engine();
  expect((await t.as('Bram', look, {}, RELEASED_CONTRACT)).me.inside).toMatchObject({ id: UPSTAIRS });
  expect(await t.as('Bram', door, {}, RELEASED_CONTRACT)).toEqual({ way: 'in', place: "Bram's smithy" });
  await t.engine();
  expect(await t.me('Bram')).toMatchObject({ inside: SMITHY });
});

test('it is taken down with both floors empty, and whoever is upstairs is put out in front of the door', async () => {
  const goods = { id: 'stack:up', kind: 'wheat', count: 3, ...above(4, 5), area: UPSTAIRS };
  const t = await smithy({ bram: { outside: true, at: { x: 6, y: 10 } }, rosa: upstairs(), world: { stacks: [goods] } });
  expect(await t.refused('Bram', takeDown)).toMatch(/upstairs/);
  await t.db.patch(t.worldId, { stacks: [] });
  await t.as('Bram', takeDown);
  const { game } = await t.engine();
  expect(game.world.placed.size).toBe(0);
  const rosa = await t.me('Rosa');
  expect([rosa.inside, Math.abs(rosa.position.x - 5) < 4 && Math.abs(rosa.position.y - 10) < 4]).toEqual([undefined, true]);
});

test.each(['smithy', 'bakery', 'mill'])('a %s from before there was an upstairs has one at once, and its counter is moved, once, with everything on it', async (building) => {
  const [id, area] = [`counter:${inRoom(9, 7).x},${inRoom(9, 7).y}`, inPlaceOf(building)];
  // As it was: no upper floor, and the counter where the stairs are now.
  const before = (placed: Map<string, any>) => {
    const { upper: _, ...old } = placed.get(area);
    placed.set(area, old);
    const counter = [...placed.values()].find((p) => p.kind === 'counter');
    placed.delete(counter.id);
    placed.set(id, { ...counter, id, ...inRoom(9, 7) });
  };
  const wheat = { id: `stack:${inRoom(8, 4).x},${inRoom(8, 4).y}`, kind: 'wheat', count: 2, ...inRoom(8, 4), area };
  // Bram stands where the counter goes, and goods lie there; Rosa stands where the stairs go.
  const t = await homesTown({ building, before, bram: { at: inRoom(8, 4) }, rosa: { at: inRoom(STAIRS[0][0], STAIRS[0][1]), coins: 50 }, world: { stacks: [wheat] } });
  const shelf = {
    counter: id, who: { character: t.characters.Bram, name: 'Bram' }, wares: [{ kind: 'nails', price: 4, items: [{ kind: 'nails', count: 6 }] }],
    orders: [{ kind: 'wood', price: 2, left: 5 }], waiting: [{ kind: 'plank', count: 3 }],
  };
  await t.db.insert('counters', { worldId: t.worldId, id: `${id}|${t.characters.Bram}`, ...shelf, asOf: 0 });
  const kept = structuredClone(t.rows('counters'));
  const { diff } = await t.engine();
  expect(diff.placed!.put.map((r) => r.id).sort()).toEqual([area, id].sort());
  expect(t.rows('placed').find((r) => r.id === id)).toMatchObject(inRoom(8, 4));
  expect(t.rows('placed').find((r) => r.id === area)).toMatchObject({ room: 0, upper: 1 });
  expect(t.rows('counters')).toEqual(kept);
  const spots = [await t.me('Bram'), await t.me('Rosa'), ...(await t.db.get(t.worldId)).stacks].map(({ x, y, position = { x, y } }: any) => position);
  const taken = [[8, 4], ...STAIRS].map(([x, y]) => inRoom(x, y));
  for (const spot of spots) for (const cell of taken) expect(spot).not.toEqual(cell);
  // Once: nothing is written the next time.
  expect((await t.engine()).diff.placed).toBeUndefined();
  await t.change('Rosa', { position: inRoom(8, 5) });
  expect(await t.as('Rosa', buy, { what: 'nails', count: 1, price: 4 })).toMatchObject({ paid: 4 });
});
