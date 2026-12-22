// What a character carries, on the sheet's "what they are doing" line (town-ryd.1). The rest of the
// line is tested in convex/aiTown/doing.test.ts.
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
