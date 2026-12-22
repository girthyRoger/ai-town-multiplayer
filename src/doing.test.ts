// What a character carries (town-ryd.1) and their work on the soil (town-ryd.2, town-ryd.3), on the
// sheet's "what they are doing" line. The rest of the line is tested in convex/aiTown/doing.test.ts.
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
