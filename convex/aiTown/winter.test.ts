import type { Placed } from './placed';
import type { ThingState } from './things';
import { announced, needed, stockOf } from './winter';

const put = (id: string, kind: string, area?: string, extra: object = {}): [string, Placed] => [id, { id, kind, x: 0, y: 0, idleFor: 0, ...(area ? { area } : {}), ...extra }];
const town = (placed: Array<[string, Placed]>, things: ThingState[] = []) => ({
  players: [], stores: new Map(), kept: new Map(), counters: new Map(), stacks: new Map(), placed: new Map(placed), things: new Map(things.map((t): [string, ThingState] => [t.id, t])),
});

describe('a hard winter announced', () => {
  test('what is needed goes by how many there are', () => {
    expect([needed({ day: 45, people: 1 }), needed({ day: 45, people: 6 })]).toEqual([{ food: 30, wood: 60, warmBeds: 1 }, { food: 140, wood: 200, warmBeds: 6 }]);
  });

  test('one that is moved says which day it was first announced for, until it is back on that day', () => {
    const first = announced({ day: 45, people: 6 }, undefined);
    const moved = announced({ day: 55, people: 6 }, first);
    expect([first, moved, announced({ day: 60, people: 6 }, moved), announced({ day: 45, people: 6 }, moved)]).toEqual([
      { day: 45, people: 6 }, { day: 55, people: 6, was: 45 }, { day: 60, people: 6, was: 45 }, { day: 45, people: 6 },
    ]);
  });

  test('goods count wherever they are: each meal by what it fills, what makes one as one, and no treats', () => {
    const goods = {
      ...town([], [{ id: 'oven:1', flour: 2, holds: [{ kind: 'pumpkin', count: 1 }] }, { id: 'fire-pit:1', burnsFor: 9e6 }]),
      players: [{ carrying: { kind: 'wood', count: 7 } }, {}],
      stores: new Map([['a', { store: 'chest', character: 'a', items: [{ kind: 'bread', count: 3 }, { kind: 'wood', count: 5 }, { kind: 'lollipop', count: 4 }] }]]),
      kept: new Map([['a', { items: [{ kind: 'berries', count: 6 }] }]]),
      counters: new Map([['c', { counter: 'c', who: { character: 'a', name: 'A' }, wares: [{ kind: 'potato', price: 1, items: [{ kind: 'potato', count: 4 }] }], orders: [], waiting: [{ kind: 'wheat', count: 1 }] }]]),
      stacks: new Map([['s', { kind: 'raw fish', count: 2 }], ['w', { kind: 'wood', count: 10 }]]),
    };
    expect(stockOf(goods)).toEqual({ food: 14, wood: 22, warmBeds: 0 });
  });

  test('a warm bed is one that is not worn out, in a building with a fire that stands', () => {
    const house = (id: string, extra: object = {}) => [put(id, 'house', undefined, extra), put(`${id}-fire`, 'fireplace', id), put(`${id}-bed`, 'bed', id)];
    const warm = (placed: Array<[string, Placed]>, things: ThingState[] = []) => stockOf(town(placed, things)).warmBeds;
    expect(warm([...house('h'), put('h-bed2', 'iron bed', 'h')])).toBe(2);
    expect(warm([put('b', 'bakery'), put('b-oven', 'oven', 'b'), put('b-bed', 'bed', 'b:upstairs')])).toBe(1);
    expect(warm([put('m', 'mill'), put('m-bed', 'bed', 'm:upstairs'), put('l', 'lean-to'), put('l-straw', 'straw bed', 'l')])).toBe(0);
    expect([warm(house('h'), [{ id: 'h-bed', wear: 100 }]), warm(house('h'), [{ id: 'h', wear: 100 }])]).toEqual([0, 0]);
  });
});
