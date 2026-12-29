// What a wake's summary says of the events past those it names (town-a4x.9).
import type { EventData, PlayerEvent } from './eventLog';
import { Scored, summarise } from './wake';

describe('a wake with more than it names (town-a4x.9)', () => {
  const scored = (seq: number, data: object, told: object = {}): Scored =>
    ({ told: { seq, at: 0, kind: (data as EventData).kind, ...told } as PlayerEvent, data: data as EventData, base: 1 / seq, novelty: 1 });

  test('the rest are counted by kind and whom they are about; what is about nobody but the player counts no others', () => {
    const came = (seq: number, name: string) => scored(seq, { kind: 'inView', viewer: 'p:1', other: name }, { with: { playerId: name, name } });
    const named = [1, 2, 3].map((n) => scored(n, { kind: 'arrived', playerId: 'p:1' }));
    const own = [scored(4, { kind: 'mood', playerId: 'p:1' }), scored(5, { kind: 'feeling', playerId: 'p:1', feeling: 'goodTalk' }), scored(6, { kind: 'feeling', playerId: 'p:1', feeling: 'ateBread' })];
    const { why, more } = summarise(['salient'], [...named, ...own, ...['Ada', 'Bo', 'Cy', 'Dee', 'Eve'].map((name, i) => came(7 + i, name))]);
    expect(why).toHaveLength(3);
    expect(more).toEqual([
      { kind: 'mood', names: [], others: 0 },
      { kind: 'feeling', names: [], others: 0 },
      { kind: 'inView', names: ['Ada', 'Bo', 'Cy'], others: 2 },
    ]);
  });

  test('someone told of twice is counted once', () => {
    const allows = (seq: number, name: string) => scored(seq, { kind: 'allowed', playerId: 'p:1', news: 'allowed', with: name, what: 'fields' }, { with: { name } });
    const named = [1, 2, 3].map((n) => scored(n, { kind: 'arrived', playerId: 'p:1' }));
    expect(summarise(['salient'], [...named, allows(4, 'Bram'), allows(5, 'Bram'), allows(6, 'Ada')]).more).toEqual([{ kind: 'allowed', names: ['Bram', 'Ada'], others: 0 }]);
  });

  test('the board is told in words whatever else there is, when something is on it (town-7wv)', () => {
    const seen = (seq: number, thing: string, board?: object) => scored(seq, { kind: 'seen', viewer: 'p:1', thingId: thing, ...(board ? { board } : {}) }, { thing });
    const news = { named: [], more: 0, known: { notices: 3, goods: 0 }, fresh: [] };
    const { why, more } = summarise(['salient'], [seen(1, 'pond'), seen(2, 'stand'), seen(3, 'door'), seen(4, 'berry bush'), seen(5, 'board', news)]);
    expect(why.map((e) => e.seq)).toEqual([1, 2, 3, 5]);
    expect(more).toEqual([{ kind: 'seen', names: ['berry bush'], others: 0 }]);
  });

  test("so is the morning's pointer to the board, and no other time of day (town-eno.38)", () => {
    const named = [1, 2, 3].map((n) => scored(n, { kind: 'arrived', playerId: 'p:1' }));
    const { why, more } = summarise(['salient'], [...named, scored(4, { kind: 'timeOfDay', phase: 'morning', look: true }), scored(5, { kind: 'timeOfDay', phase: 'afternoon' })]);
    expect(why.map((e) => e.seq)).toEqual([1, 2, 3, 4]);
    expect(more).toEqual([{ kind: 'timeOfDay', names: [], others: 0 }]);
  });
});
