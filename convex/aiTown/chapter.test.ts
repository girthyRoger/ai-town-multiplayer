// The chapter (town-3fb.1): its rules, and what the engine does with them. What players are told when
// they come in, and the host's calls, are in convex/town.test.ts.
import { CHAPTER_DAYS, chapterDay, chapterText } from './chapter';
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { World } from './world';

const NOON = 9 * DAY_MS + DAY_MS / 2;

describe('the chapter (town-3fb.1)', () => {
  const started = (time = NOON) => {
    const t = coinsTown([{ id: 'p:1', coins: 7 }, { id: 'p:2', coins: 3, sleep: { on: 'ground', since: 0 } }, { id: 'p:9' }], { world: { clock: { time } } });
    const day = () => chapterDay(t.game.world.chapter, t.game.world.clock);
    const told = () => t.events('chapter').map(({ data, to }) => [to[0], chapterText(data as any)]);
    return { ...t, day, told };
  };

  test('none runs until a host starts one, whatever mornings come, nor after one has ended (criteria 3, 4, 11)', () => {
    const t = started();
    const mornings = () => ['morning', 'night', 'morning'].forEach((phase) => t.input('setClock', { phase }));
    mornings();
    expect([t.day(), t.game.world.serialize().chapter, t.told()]).toEqual([undefined, undefined, []]);
    expect(t.attempt('endChapter')).toBe('No chapter is running');
    t.input('startChapter');
    expect(t.attempt('startChapter')).toBe('A chapter is running');
    t.input('endChapter');
    t.told();
    mornings();
    expect([t.day(), t.told()]).toEqual([undefined, []]);
  });

  test('starting takes the coins of everyone to 0 and tells everyone in the town, asleep too, and leaves the rest (criteria 5, 6)', () => {
    const t = started();
    t.p('p:1').carrying = { kind: 'wheat', count: 4 };
    t.input('startChapter');
    expect([t.p('p:1').coins, t.p('p:2').coins, t.p('p:9').coins, t.p('p:1').carrying]).toEqual([0, 0, undefined, { kind: 'wheat', count: 4 }]);
    const text = 'A chapter has begun. It lasts 168 days. What counts is the coins you hold when it ends.';
    expect(t.told()).toEqual([['p:1', text], ['p:2', text]]);
  });

  test('day 1 is the day it starts in, and it goes on from morning to morning on the town clock, over a save (criterion 1)', () => {
    const t = started();
    t.input('startChapter');
    expect([CHAPTER_DAYS, t.day()]).toEqual([168, { day: 1, days: 168 }]);
    t.pass(DAY_MS / 2 - 1);
    expect(t.day()!.day).toBe(1);
    t.pass(1);
    expect(t.day()!.day).toBe(2);
    t.input('startDay', {});
    expect(t.day()!.day).toBe(2);
    t.pass(1);
    t.input('startDay', {});
    expect(t.day()!.day).toBe(3);
    expect(t.told()).toHaveLength(2);
    const saved = new World(t.game.world.serialize());
    expect(chapterDay(saved.chapter, saved.clock)).toEqual({ day: 3, days: 168 });
  });

  test('its last morning is told, and no other; it ends when day 168 does, and each is told the coins they held (criteria 8, 9, 10)', () => {
    const t = started();
    t.input('startChapter');
    t.told();
    t.input('setChapterDay', { day: 166 });
    t.input('setCoins', { playerId: 'p:1', coins: 12 });
    t.input('setCoins', { playerId: 'p:2', coins: 1 });
    t.input('startDay', {});
    expect([t.day()!.day, t.told()]).toEqual([167, []]);
    // By the clock itself, not a host's call.
    t.pass(DAY_MS);
    const last = 'It is day 168 of 168: the chapter ends with this day.';
    expect(t.told()).toEqual([['p:1', last], ['p:2', last]]);
    t.pass(DAY_MS - 1);
    expect([t.day()!.day, t.told()]).toEqual([168, []]);
    t.pass(1);
    expect(t.told()).toEqual([['p:1', 'The chapter has ended. You held 12 coins.'], ['p:2', 'The chapter has ended. You held 1 coin.']]);
    // The coins stay, and count again from 0 when another starts.
    expect([t.day(), t.p('p:1').coins]).toEqual([undefined, 12]);
    t.input('startChapter');
    expect([t.day()!.day, t.p('p:1').coins]).toEqual([1, 0]);
  });

  test('a host ends it at any time and sets its day, within it (criterion 13)', () => {
    const t = started();
    expect(t.attempt('setChapterDay', { day: 5 })).toBe("Can't make it day 5");
    t.input('startChapter');
    expect([0, 169].map((day) => t.attempt('setChapterDay', { day }))).toEqual(["Can't make it day 0", "Can't make it day 169"]);
    t.input('setChapterDay', { day: 100 });
    expect(t.day()!.day).toBe(100);
    t.input('endChapter');
    expect(t.day()).toBeUndefined();
    // Starting the town over: there has been none.
    t.input('startDay', { first: true });
    expect(t.game.world.chapter).toBeUndefined();
    // And the board is written afresh (town-3fb.6), not left with the final standings.
    expect(t.game.takeDiff().board).toEqual({ asOf: 'morning', held: [{ character: 'human p:1', coins: 0 }, { character: 'human p:2', coins: 0 }] });
  });

  test('coins from before it are gone for one who comes back, also of one who left as it began (criterion 5)', () => {
    const t = started();
    t.input('leave', { playerId: 'p:1' });
    t.input('startChapter');
    const kept = t.game.takeDiff().keptCoins;
    expect(kept).toEqual([{ character: 'human p:1', coins: 7 }]);
    t.input('join', { name: 'Back', character: 'f1', description: '', tokenIdentifier: 'human p:1', coins: 7 });
    const back = [...t.game.world.players.values()].at(-1)!;
    expect(back.coins).toBe(0);
    back.coins = 5;
    t.input('leave', { playerId: back.id });
    const { id } = t.game.world.chapter!;
    expect(t.game.takeDiff().keptCoins).toEqual([{ character: 'human p:1', coins: 5, chapter: { id } }]);
    t.input('join', { name: 'Back', character: 'f1', description: '', tokenIdentifier: 'human p:1', coins: 5, chapter: { id } });
    expect([...t.game.world.players.values()].at(-1)!.coins).toBe(5);
  });
});
