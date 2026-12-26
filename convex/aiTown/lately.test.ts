// What went out of view a moment ago, and walking to it by name (town-9uw).
import { coinsTown } from './coinsTown.forTests';
import { REMEMBERED_MS, findRemembered } from './lately';
import { defaultWorldMap } from '../map';
import { tellEvent } from './eventLog';

type Thing = { id: string; kind: string; cells: Array<[number, number]>; area?: string; leads?: string };
const at = (kind: string, x: number, y: number, more: Partial<Thing> = {}): Thing => ({ id: `${kind}:${x},${y}`, kind, cells: [[x, y]], ...more });

describe('what went out of view a moment ago (town-9uw)', () => {
  const town = (things: Thing[], others: Array<{ id: string; position: { x: number; y: number } }> = [], world: object = {}) => {
    const t = coinsTown([{ id: 'p:1', position: { x: 1, y: 5 } }, ...others], { things, world });
    /** One engine step in which players come to be somewhere else, `ms` after the last. */
    const step = (where: Record<string, { x: number; y?: number; inside?: string }>, ms = 1000) => {
      t.game.beginStep(0);
      t.game.lastTick = (t.game.lastTick ?? 0) + ms;
      for (const [id, { x, y = 5, inside }] of Object.entries(where)) Object.assign(t.p(id), { position: { x, y }, inside });
      t.game.perceive();
    };
    const mine = () => (t.p('p:1').lately ?? []).map((l) => l.id);
    const find = (query: string, kind: string | null = null, later = 0, areas?: any) =>
      findRemembered({ me: t.p('p:1'), query, kind, now: t.game.lastTick! + later, nameOf: (id) => ({ 'p:2': 'Clover', 'p:3': 'Cloud' })[id], things: things as any, places: [], areas });
    return { ...t, step, mine, find };
  };

  test('remembered from when it goes out of view, for a minute; back in view, no longer', () => {
    const t = town([at('bed', 18, 5)]);
    t.step({ 'p:1': { x: 8 } });
    expect(t.mine()).toEqual([]);
    t.step({ 'p:1': { x: 1 } });
    expect(t.find('bed', 'bed', 20_000)).toMatchObject({ name: 'the bed you saw 20 seconds ago', label: 'the bed', cells: [{ x: 18, y: 5 }], kind: 'bed' });
    expect(t.find('bed', 'bed', REMEMBERED_MS)).toBeUndefined();
    t.step({ 'p:1': { x: 8 } });
    expect(t.mine()).toEqual([]);
    t.step({ 'p:1': { x: 1 } });
    t.step({}, REMEMBERED_MS);
    expect(t.mine()).toEqual([]);
  });

  test('nothing never seen is found; of several of a kind, the nearest', () => {
    const t = town([at('bed', 13, 1), at('bed', 13, 9), at('oven', 1, 19)]);
    t.step({ 'p:1': { x: 9, y: 4 } });
    t.step({ 'p:1': { x: 0, y: 0 } });
    expect(t.find('bed', 'bed')).toMatchObject({ id: 'bed:13,1' });
    expect([t.find('board', 'board'), t.find('Clover')]).toEqual([undefined, undefined]);
  });

  test('goods taken while out of view are gone to all the same, until their spot is in view again', () => {
    const t = town([], [], { stacks: [{ id: 'stack:12,5', kind: 'bread', x: 12, y: 5, count: 1, ages: [0] }] });
    t.step({ 'p:1': { x: 9 } });
    t.step({ 'p:1': { x: 1 } });
    t.game.world.stacks.clear();
    t.step({ 'p:1': { x: 2 } });
    expect(t.find('bread', 'bread')).toMatchObject({ cells: [{ x: 12, y: 5 }] });
    t.step({ 'p:1': { x: 9 } });
    expect(t.find('bread', 'bread')).toBeUndefined();
  });

  test('a person: where they were last seen, whichever of the two walked off; two that fit are asked about', () => {
    const t = town([], [{ id: 'p:2', position: { x: 5, y: 5 } }, { id: 'p:3', position: { x: 6, y: 6 } }]);
    t.step({ 'p:2': { x: 19, y: 19 } });
    expect(t.find('clover')).toMatchObject({ what: 'player', name: 'where you saw Clover 1 second ago', label: 'where Clover was', cells: [{ x: 5, y: 5 }] });
    t.step({ 'p:3': { x: 19, y: 18 } });
    expect(t.find('clo')).toEqual({ error: '"clo" could be Clover, Cloud.' });
  });

  test('on arrival where someone was last seen, it is told if they are not in view there; and not if they are', () => {
    for (const [x, told] of [[19, 1], [10, 0]] as const) {
      const t = town([], [{ id: 'p:2', position: { x, y: x } }]);
      t.events();
      t.p('p:1').commitment = { kind: 'walk', since: 0, seeking: 'p:2' };
      t.p('p:1').walkEnded(t.game, { kind: 'arrived', position: { x: 5, y: 5 }, destination: { x: 5, y: 5 } });
      const events = t.events('notThere');
      expect(events).toHaveLength(told);
      if (told) expect(tellEvent(1, events[0] as any, 'p:1', (id) => ({ playerId: id, name: 'Clover' }), 0).text).toBe('Clover is not in view here now.');
    }
  });

  test('in a building they have left, or out in the town from a room: the door on the way', () => {
    const map = defaultWorldMap();
    const things = map.things as unknown as Thing[];
    const bed = things.find((t) => t.kind === 'bed' && t.area === 'east-house')!;
    const [into, out] = ['in', 'out'].map((way) => things.find((t) => t.id === `door:east-house:${way}`)!);
    const seen = { what: 'thing' as const, at: 0 };
    const find = (me: object, kind: string) =>
      findRemembered({ me: { position: { x: 1, y: 1 }, ...me }, query: kind, kind, now: 5000, nameOf: () => undefined, things: things as any, places: map.places!, areas: map.areas });
    expect(find({ lately: [{ ...seen, id: bed.id, kind: 'bed', cells: bed.cells, area: 'east-house' }] }, 'bed')).toMatchObject({
      id: into.id,
      name: 'the door to the east house: town door goes through it, on the way to the bed you saw 5 seconds ago',
    });
    expect(find({ inside: 'east-house', lately: [{ ...seen, id: 'stand:1', kind: 'stand', cells: [[3, 3]] }] }, 'stand')).toMatchObject({ id: out.id, name: expect.stringMatching(/^the door to the town: town door goes through it, on the way to the stand/) });
  });

  test('asleep, they note nothing new; saved and loaded, it is kept', () => {
    const t = town([at('bed', 18, 5)]);
    t.step({ 'p:1': { x: 8 } });
    t.step({ 'p:1': { x: 1 } });
    expect(t.p('p:1').serialize().lately).toHaveLength(1);
    const asleep = town([], [{ id: 'p:2', position: { x: 5, y: 5 } }]);
    Object.assign(asleep.p('p:1'), { sleep: { since: 0 } });
    asleep.step({ 'p:2': { x: 19, y: 19 } });
    expect(asleep.mine()).toEqual([]);
  });
});
