// The doorway of a room, which is the way out and the cell just inside it: people walk through each other there (town-cor).
import { jest } from '@jest/globals';
import { LOTS, map, person, placedTown, standing } from './placedTown.forTests';
import { DOOR } from './things';

jest.spyOn(console, 'warn').mockImplementation(() => {});
jest.spyOn(console, 'log').mockImplementation(() => {});

const BUILT = standing({ kind: 'house', ...LOTS[0] }, { kind: 'smithy', ...LOTS[1] });
const idOf = (kind: string) => [...BUILT.values()].find((p) => p.kind === kind)!.id;
const [HOUSE, SMITHY] = [idOf('house'), idOf('smithy')];
const PUBLIC = map.areas![0].id;
type Spot = [dx: number, dy: number];

/** People in a room, each so many cells from the cell just inside its door; the way out is at (0, 1). */
function inRoom(room: string, ...spots: Spot[]) {
  const { things } = placedTown([], { placed: BUILT }).game.worldMap;
  const [x, y] = things.find((t) => t.kind === DOOR && t.leads === room)!.to!;
  const t = placedTown(spots.map(([dx, dy], i) => person(`p:${i + 1}`, x + dx, y + dy, { inside: room })), { placed: BUILT });
  const at = (n: number): Spot => [t.p(`p:${n}`).position.x - x, t.p(`p:${n}`).position.y - y];
  const walk = (n: number, [dx, dy]: Spot) => t.input('moveTo', { playerId: `p:${n}`, destination: { x: x + dx, y: y + dy } });
  return { ...t, at, walk };
}

test.each([['the public house', PUBLIC], ['a house', HOUSE], ['a smithy', SMITHY]])('in %s, one who stands just inside the door is walked past, in and out', (_, room) => {
  const t = inRoom(room, [0, 0], [0, 1], [1, -1]);
  t.walk(2, [1, 0]);
  t.pass(5);
  expect([t.at(1), t.at(2)]).toEqual([[0, 0], [1, 0]]);
  t.walk(3, [0, 1]);
  t.pass(6);
  expect([t.at(1), t.at(3)]).toEqual([[0, 0], [0, 1]]);
});

test('two who come and go at once both get there, past a third in the doorway', () => {
  for (let seed = 1; seed <= 20; seed++) {
    let r = seed * 7919;
    const random = jest.spyOn(Math, 'random').mockImplementation(() => (r = (r * 16807 + 11) % 2147483647) / 2147483647);
    const t = inRoom(PUBLIC, [0, 0], [0, 1], [0, -2]);
    t.walk(2, [0, -2]);
    t.walk(3, [0, 1]);
    t.pass(15);
    expect([t.at(1), t.at(2), t.at(3)]).toEqual([[0, 0], [0, -2], [0, 1]]);
    random.mockRestore();
  }
});

test('further in, one who stands in the way still is', () => {
  const t = inRoom(PUBLIC, [0, -1], [0, 0]);
  t.walk(2, [0, -1]);
  t.pass(5);
  expect(t.at(2)).not.toEqual([0, -1]);
});

test('one always gets in by the door, beside whoever is there or, with no room left, where they are', () => {
  const beside: Spot[] = [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0], [1, -1], [-1, -1]];
  const { x, y } = LOTS[0];
  const enter = (there: Spot[]) => {
    const t = inRoom(HOUSE, ...there, [0, 0]);
    const me = t.p(`p:${there.length + 1}`);
    delete me.inside;
    me.position = { x: x + 3, y: y + 7 };
    t.input('useDoor', { playerId: me.id });
    expect(me.inside).toBe(HOUSE);
    return t.at(there.length + 1);
  };
  expect(enter([])).toEqual([0, 0]);
  expect(enter([[0, 0]])).toEqual([0, 1]);
  expect(enter(beside)).toEqual([0, 0]);
});
