// What a character carries (town-ryd.1, town-ryd.4), their work on the soil (town-ryd.2, town-ryd.3)
// and milling, baking and eating bread (town-ryd.5, town-ryd.6), on the sheet's "what they are doing" line. The rest of the line is tested in convex/aiTown/doing.test.ts.
import type { Craft } from '../convex/aiTown/crafting';
import { STACK_KINDS, STALE_FROM } from '../convex/aiTown/stacks';
import { doingLine } from './doing';

const line = (player: Record<string, unknown>) =>
  doingLine({ conversations: [] }, { id: 'p:1', ...player }, () => 'someone', () => 'the east house');

describe('what a character carries, on the sheet', () => {
  test('said after what they are doing, and where', () => {
    expect(line({ carrying: { kind: 'wheat', count: 12 } })).toBe('Standing around, carrying 12 wheat');
    expect(line({ pathfinding: {}, inside: 'east-house', carrying: { kind: 'bread', count: 1 } })).toBe(
      'Walking in the east house, carrying 1 bread',
    );
  });

  test('water by the bucket', () => {
    expect(line({ carrying: { kind: 'water', count: 1 } })).toBe('Standing around, carrying a bucket of water');
    expect(line({ pathfinding: {}, carrying: { kind: 'water', count: 2 } })).toBe('Walking, carrying 2 buckets of water');
  });

  test('bread is said to be stale once it is', () => {
    const staleAt = STALE_FROM * STACK_KINDS.bread.keepsMs!;
    expect(line({ carrying: { kind: 'bread', count: 3, age: staleAt - 1 } })).toBe('Standing around, carrying 3 bread');
    expect(line({ carrying: { kind: 'bread', count: 3, age: staleAt } })).toBe('Standing around, carrying 3 stale bread');
  });

  test('someone who has collapsed, and who has them in their arms', () => {
    expect(line({ lifting: 'p:2', pathfinding: {} })).toBe('Walking, carrying someone');
    expect(line({ collapsed: { since: 1 }, liftedBy: 'p:2' })).toBe('Collapsed, carried by someone');
    expect(line({ collapsed: { since: 1 } })).toBe('Collapsed');
  });

  test('nothing said with empty arms', () => {
    expect(line({})).toBe('Standing around');
  });
});

describe('working the soil, on the sheet', () => {
  test('tilling and planting, in one word', () => {
    expect(line({ tilling: { x: 1, y: 1, left: 1 } })).toBe('Tilling');
    expect(line({ farming: { doing: 'planting' } })).toBe('Planting');
  });

  test('harvesting, with what is in their arms so far', () => {
    expect(line({ farming: { doing: 'harvesting' } })).toBe('Harvesting');
    expect(line({ farming: { doing: 'harvesting' }, carrying: { kind: 'wheat', count: 3 } })).toBe(
      'Harvesting, carrying 3 wheat',
    );
  });
});

describe('milling, baking and eating bread, on the sheet', () => {
  const room = (player: Record<string, unknown>) =>
    doingLine({ conversations: [] }, { id: 'p:1', inside: 'bakery', ...player }, () => 'someone', () => 'the bakery');

  test('milling, with the wheat in their arms', () => {
    expect(line({ crafting: { doing: 'milling' }, carrying: { kind: 'wheat', count: 5 } })).toBe('Milling, carrying 5 wheat');
  });

  test('baking, and in which room', () => {
    expect(room({ crafting: { doing: 'baking' } })).toBe('Baking in the bakery');
    expect(room({ crafting: { doing: 'baking', makes: 'pumpkin pie' } })).toBe('Baking pumpkin pie in the bakery');
    expect(room({ crafting: { doing: 'baking' }, carrying: { kind: 'bread', count: 2 } })).toBe(
      'Baking in the bakery, carrying 2 bread',
    );
  });

  test('eating bread, in the town or a room', () => {
    const eating = { eating: { breadLeft: 1 }, commitment: { kind: 'eat', label: 'bread', since: 0 } };
    expect(line(eating)).toBe('Eating bread');
    expect(room(eating)).toBe('Eating bread in the bakery');
  });
});

describe('fishing, on the sheet (town-8lk.1 criterion 13)', () => {
  const fishing = { crafting: { doing: 'fishing' } };
  test('it is said, with the raw fish they hold, stale or not', () => {
    expect(line(fishing)).toBe('Fishing');
    expect(line({ ...fishing, carrying: { kind: 'raw fish', count: 2, age: 0 } })).toBe('Fishing, carrying 2 raw fish');
    expect(line({ carrying: { kind: 'raw fish', count: 1, age: STALE_FROM * STACK_KINDS['raw fish'].keepsMs! } })).toBe('Standing around, carrying 1 stale raw fish');
  });
});

test('cutting a tree, on the sheet, with what they hold (town-8lk.2)', () => {
  expect(line({ crafting: { doing: 'chopping' } })).toBe('Chopping');
  expect(line({ crafting: { doing: 'chopping' }, carrying: { kind: 'wood', count: 9 } })).toBe('Chopping, carrying 9 wood');
});

test('metal, planks and fish, on the sheet: what is made, where there are several, and in which building', () => {
  // As the engine has each (convex/aiTown/crafting.ts).
  const at = { thingId: 'thing:1', left: 1, done: 0, count: 2, spirits: 1 };
  const doing: Craft[] = ['mining', 'smelting', 'forging', 'sawing', 'gutting'];
  const makes: Partial<Record<Craft, string>> = { smelting: 'copper', forging: 'copper axe', sawing: 'plank', gutting: 'gutted fish' };
  expect(doing.map((work) => line({ inside: work === 'mining' ? undefined : 'smithy', crafting: { ...at, doing: work, makes: makes[work] } }))).toEqual([
    'Mining',
    'Smelting copper in the east house',
    'Forging copper axe in the east house',
    'Sawing plank',
    'Gutting fish in the east house',
  ]);
});
