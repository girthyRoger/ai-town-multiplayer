// The sheet's "what they are doing" line (src/doing.ts, town-4rn.10): one line, the server's order,
// told about someone else.
import { doingLine } from '../../src/doing';

const names: Record<string, string> = { 'p:1': 'Ada', 'p:2': 'Bo' };
const nameOf = (id: string) => names[id] ?? 'someone';
const areaName = (id: string) => (id === 'east-house' ? 'the east house' : undefined);
const line = (player: Record<string, unknown>, conversations: any[] = []) =>
  doingLine({ conversations }, { id: 'p:1', ...player }, nameOf, areaName);

describe('what a character is doing, on the sheet', () => {
  test('nothing: standing around, and where when inside', () => {
    expect(line({})).toBe('Standing around');
    expect(line({ inside: 'east-house' })).toBe('Standing around in the east house');
  });

  test('walking, with the destination when the player gave one', () => {
    expect(line({ pathfinding: {} })).toBe('Walking');
    expect(line({ pathfinding: {}, commitment: { kind: 'walk', label: 'the copse', since: 0 } })).toBe(
      'Walking to the copse',
    );
  });

  test('eating and waiting, told about them', () => {
    expect(line({ eating: { thingId: 't:1' } })).toBe('Eating at a berry bush');
    expect(line({ commitment: { kind: 'wait', since: 0, condition: { kind: 'hungry' } } })).toBe(
      'Waiting until they are hungry',
    );
    expect(line({ commitment: { kind: 'wait', since: 0, condition: { kind: 'berries', thingId: 't:1' } } })).toBe(
      'Waiting until the berry bush has berries',
    );
  });

  test('asleep says where itself; fainted comes before everything', () => {
    expect(line({ sleep: { on: 'bed' }, inside: 'east-house' })).toBe('Asleep in a bed');
    expect(line({ sleep: { on: 'ground' } })).toBe('Asleep on the ground');
    expect(line({ hunger: { faintedFor: 1 }, sleep: { on: 'ground' }, pathfinding: {} })).toBe('Fainted from hunger');
  });

  test('talking comes before walking', () => {
    const talking = {
      id: 'c:1',
      creator: 'p:1',
      created: 0,
      numMessages: 1,
      participants: [
        { playerId: 'p:1', invited: 0, status: { kind: 'participating', started: 0 } },
        { playerId: 'p:2', invited: 0, status: { kind: 'participating', started: 0 } },
      ],
    };
    expect(line({ pathfinding: {} }, [talking])).toBe('Talking with Bo');
    // Work that a talk does not end is told with it; work on the soil ends in a moment.
    expect(line({ crafting: { doing: 'fishing' } }, [talking])).toBe('Fishing, talking with Bo');
    expect(line({ crafting: { doing: 'sawing' }, carrying: { kind: 'planks', count: 2 } }, [talking])).toMatch(/^Sawing, talking with Bo, carrying 2 /);
    expect(line({ tilling: {} }, [talking])).toBe('Talking with Bo');
    const [ada, bo] = talking.participants.map((m) => ({ ...m, status: { kind: 'walkingOver' } }));
    expect(line({ crafting: { doing: 'fishing' } }, [{ ...talking, participants: [ada, bo] }])).toBe('Fishing, and Bo is walking over to talk with them');
    expect(line({}, [{ ...talking, participants: [ada, bo] }])).toBe('Walking over to talk with Bo');
  });
});
