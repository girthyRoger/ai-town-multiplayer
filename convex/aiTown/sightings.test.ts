// Things of use coming into view (town-ntj): who is told, of what, in which words, and whether it wakes them.
import { HEALTH_CONTRACT } from '../contract';
import { coinsTown } from './coinsTown.forTests';
import { SHIELDS } from './commitment';
import { EventData, knowsKind, tellEvent } from './eventLog';
import { NOVELTY_DECREMENT, baseScore, recovered, stimulusOf } from './salience';
import { decideWake } from './wake';

type Thing = { id: string; kind: string; cells: Array<[number, number]>; area?: string };
const at = (kind: string, x: number, y: number, area?: string): Thing => ({ id: `${kind}:${x},${y}`, kind, cells: [[x, y]], ...(area ? { area } : {}) });

describe('things of use coming into view (town-ntj)', () => {
  const town = (things: Thing[], player: object = {}) => {
    const t = coinsTown([{ id: 'p:1', position: { x: 1, y: 5 }, ...player }], { things });
    t.events();
    /** One engine step in which they come to be somewhere else: what they are told they see. */
    const to = (x: number, y = 5, inside?: string) => {
      t.game.beginStep(0);
      Object.assign(t.p('p:1'), { position: { x, y }, inside });
      t.game.perceive();
      return t.events('seen').map((e) => e.data as Extract<EventData, { kind: 'seen' }>);
    };
    return { ...t, to };
  };
  const kinds = (told: Array<{ thing: string }>) => told.map((e) => e.thing).sort();

  test('told as it comes into view, not while it stays in view, and again when they come back to it', () => {
    const t = town([at('fishing spot', 18, 5)]);
    expect(t.to(5)).toEqual([]);
    expect(t.to(7)).toEqual([{ kind: 'seen', viewer: 'p:1', thingId: 'fishing spot:18,5', thing: 'the fishing spot', direction: 'east', cells: 11, spot: { x: 18, y: 5 } }]);
    expect([t.to(8), t.to(8), t.to(1)]).toEqual([[], [], []]);
    expect(t.to(7)).toHaveLength(1);
  });

  test('every kind of use is told, and no tree, stump or stack', () => {
    const useful = ['berry bush', 'stand', 'board', 'chest', 'fishing spot', 'fire pit', 'draughts table', 'barrel', 'oven', 'bed', 'door'];
    const t = town([...useful, 'tree', 'stump', 'wheat'].map((kind, i) => at(kind, 19, i)));
    expect(kinds(t.to(12, 6))).toEqual(useful.map((k) => `the ${k}`).sort());
  });

  test('in a room: what is in it, each kind once by its nearest, and not the door they came through; back outside, what is there', () => {
    const t = town([at('bed', 5, 5, 'house'), at('bed', 7, 5, 'house'), at('chest', 6, 6, 'house'), at('door', 4, 5, 'house'), at('door', 1, 5), at('stand', 3, 5), at('windmill', 19, 5)]);
    const told = t.to(4, 5, 'house');
    expect([kinds(told), told.find((e) => e.thing === 'the bed')!.thingId]).toEqual([['the bed', 'the chest'], 'bed:5,5']);
    expect(kinds(t.to(1))).toEqual(['the stand', 'the windmill']);
  });

  test('asleep or fainted, they see nothing', () => {
    for (const out of [{ sleep: { since: 0 } }, { hunger: { value: 0, faintedFor: 0 } }]) {
      const t = town([at('fishing spot', 18, 5)]);
      Object.assign(t.p('p:1'), out);
      expect(t.to(7)).toEqual([]);
    }
  });

  test('it wakes a walker from the edge of their sight, not someone at work or in a talk; and soon after, not again', () => {
    const [data] = town([at('stand', 19, 5)]).to(5);
    expect(data.cells).toBeGreaterThan(12);
    const { base } = baseScore(data, { id: 'p:1', position: { x: 5, y: 5 } }, () => 0, () => undefined);
    const wakes = (doing: keyof typeof SHIELDS, novelty = 1) =>
      decideWake({ items: [{ told: { seq: 1 } as any, data, base, novelty }], shield: SHIELDS[doing], lastWake: 0, now: 1 }).length > 0;
    expect([wakes('nothing'), wakes('walking'), wakes('fishing'), wakes('eating'), wakes('talking'), wakes('asleep')]).toEqual([true, true, false, false, false, false]);
    const after = (minutes: number) => wakes('walking', recovered(NOVELTY_DECREMENT, 0, minutes * 60_000, stimulusOf(data)!.halfLife));
    expect([after(0), after(5), after(7)]).toEqual([false, false, true]);
  });

  test('the text says what and where; a CLI from health on is told, an older one is not', () => {
    const [data] = town([at('fishing spot', 18, 5)]).to(7);
    const told = tellEvent(1, { at: 0, data } as any, 'p:1', (id) => ({ playerId: id, name: id }), 0, { bandsOnly: true, contract: HEALTH_CONTRACT });
    expect(told.text).toBe('You see the fishing spot, 11 cells east.');
    expect([knowsKind(HEALTH_CONTRACT, 'seen'), knowsKind('0.4.14', 'seen')]).toEqual([true, false]);
  });
});
