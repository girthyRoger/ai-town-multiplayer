// Trades (town-3fb.21): which work is whose, how one is gained, kept and lost, and what is told of them. That work of one's own
// trade goes faster is in workSpeed.test.ts for the work of an ordinary day; the engine and the API's replay agreeing, in convex/commands.test.ts.
import { conditionAt } from './body';
import { PRACTICE_CONTRACT, POSTS_CONTRACT } from '../contract';
import { boardSections, tradesUp, withWaiting } from './board';
import { PIECE_MS } from './building';
import { hammerTime } from './buildCommands';
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { knowsKind, tellEvent } from './eventLog';
import { TILL_MS } from './farming';
import { PRACTICE, Practice, TRADES, handSpeed, newPractice, newTradeText, nextMorning, practiceValidator, practised, tradeTold } from './practice';
import { RECIPES, paceOf } from './recipes';
import { ROCKS } from './rocks';
import { BRAM, LOTS, person, placedTown } from './placedTown.forTests';
import { wrongFields } from './validated.forTests';
import { WORKS, WORK_KINDS, WorkKind } from './works';

const MINUTE = 60_000;
const NOON = 9 * DAY_MS + DAY_MS / 3;

/** What `who` has after so many days, each with these minutes of work, from the first morning on. */
const after = (days: Array<Partial<Record<WorkKind, number>>>, from: Practice = newPractice(1)) => {
  let practice = structuredClone(from);
  return days.map((done) => {
    for (const [work, minutes] of Object.entries(done)) practised(practice, work as WorkKind, minutes * MINUTE);
    practice = nextMorning(practice, practice.day + 1);
    return practice.trade;
  });
};
const times = <T,>(count: number, what: T) => Array<T>(count).fill(what);

test('every kind of work has a trade, and every trade work (criterion 1)', () => {
  const of = (trade: string) => WORK_KINDS.filter((work) => WORKS[work].trade === trade);
  expect(Object.fromEntries(TRADES.map((trade) => [trade, of(trade)]))).toEqual({
    farmer: ['tilling', 'planting', 'harvesting', 'watering'],
    fisher: ['fishing', 'gutting'],
    woodcutter: ['chopping', 'sawing'],
    smith: ['mining', 'smelting', 'forging'],
    builder: ['building', 'repairing', 'toolmaking', 'woodworking'],
    baker: ['milling', 'baking'],
    cook: ['cooking'],
  });
});

describe('half again as fast (criteria 3 and 5)', () => {
  const as = (trade?: Practice['trade'], ...belt: string[]) => ({ practice: { day: 1, ...(trade ? { trade } : {}), days: [{}] }, belt: belt.map((kind) => ({ kind, count: 1 })) });

  test('at one’s own trade alone, and three times with an iron tool', () => {
    expect([handSpeed(as('farmer'), 'tilling', 'tilling'), handSpeed(as('farmer', 'iron hoe'), 'tilling', 'tilling'), handSpeed(as('farmer', 'iron hoe'), 'planting')]).toEqual([1.5, 3, 1.5]);
    expect([handSpeed(as('cook', 'iron hoe'), 'tilling', 'tilling'), handSpeed(as(), 'cooking'), handSpeed({}, 'cooking')]).toEqual([2, 1, 1]);
  });

  test('of everything that is made, and of a piece built or repaired', () => {
    for (const [makes, { doing, needs }] of Object.entries(RECIPES)) {
      const [own, none] = [as(WORKS[doing].trade), as()].map((who) => paceOf(makes, who as any, {}).speed!);
      expect([makes, needs, own / none]).toEqual([makes, needs, 1.5]);
    }
    expect([hammerTime('hammer', as('builder', 'mallet'), {}), hammerTime(undefined, as('builder'), {}), hammerTime('hammer', as('smith', 'mallet'), {})]).toEqual([PIECE_MS / 1.5, PIECE_MS / 1.5, PIECE_MS]);
  });
});

describe('gained and lost (criteria 6, 8 to 11)', () => {
  test('one who keeps to a trade has it by the third or fourth morning; 30 minutes are enough, and less are not', () => {
    expect(after(times(4, { tilling: 6, watering: 4, cooking: 5 }))).toEqual([undefined, undefined, 'farmer', 'farmer']);
    expect(after([{ fishing: 29.9 }])).toEqual([undefined]);
    expect(after([{ fishing: 30 }])).toEqual(['fisher']);
  });

  test('another takes over once it leads by 5 minutes; until then, and in a tie, the one they have stays', () => {
    const smith = { mining: 31 };
    expect(after([smith, { chopping: 31 }])).toEqual(['smith', 'smith']);
    expect(after([smith, { chopping: 35.9 }, { sawing: 0.1 }])).toEqual(['smith', 'smith', 'woodcutter']);
  });

  test('only the last seven days count, and one who has less than 30 minutes left in them has none, or another that has', () => {
    expect(after([{ baking: 30 }, ...times(7, {})])).toEqual([...times(7, 'baker'), undefined]);
    // The lead is not asked for of one that takes the place of a trade that is lost.
    expect(after([{ baking: 20 }, { baking: 12 }, ...times(5, {}), { cooking: 30 }]).slice(-2)).toEqual(['baker', 'cook']);
    let practice = newPractice(1);
    for (let day = 2; day < 30; day++) practice = nextMorning(practice, day);
    expect(practice.days).toHaveLength(PRACTICE.days);
  });
});

/** Ann and Bo at noon of the town's tenth day, in a chapter won by good days. */
const started = (ann: object = {}, score = 'goodDays') => {
  const t = coinsTown([{ id: 'p:1', ...ann }, { id: 'p:2' }], { names: { 'p:1': 'Ann', 'p:2': 'Bo' }, world: { clock: { time: NOON } } });
  t.input('startChapter', { score });
  t.events();
  const minutes = (id = 'p:1') => Object.fromEntries(Object.entries(t.p(id).practice!.days.at(-1)!).map(([trade, ms]) => [trade, ms / MINUTE]));
  const told = () => t.events('practice').map(({ data, to }) => [to[0], newTradeText(data as any)]);
  return { ...t, minutes, told };
};
const QUICK = 'You have become a quick hand at farming: farm work now takes you two thirds of the time.';
const LOST = 'You are out of practice at farming, and no quicker at it than anyone else.';

describe('in the town', () => {
  test('a piece counts once it is finished, at its usual time, whoever has a tool or the trade for it; what is broken off does not (criteria 4, 6, 7)', () => {
    const t = started({ belt: [{ kind: 'iron hoe', count: 1 }] });
    t.p('p:1').practice!.trade = 'farmer';
    const energy = () => t.p('p:1').energy!.value;
    t.input('till', { playerId: 'p:1', x: 10, y: 5 });
    const before = energy();
    t.pass(TILL_MS / 3 - 10);
    expect(t.minutes()).toEqual({});
    t.pass(20);
    expect([t.game.world.soil.size, t.minutes()]).toEqual([1, { farmer: TILL_MS / MINUTE }]);
    expect(before - energy()).toBeCloseTo(2, 0);
    t.input('till', { playerId: 'p:1', x: 9, y: 6 });
    t.pass(1000);
    t.p('p:1').stopWork(t.game, 'stopped');
    expect([t.p('p:1').tilling, t.minutes()]).toEqual([undefined, { farmer: TILL_MS / MINUTE }]);
    expect(wrongFields(practiceValidator.fields, t.p('p:1').serialize().practice!, 'practice')).toEqual([]);
  });

  test('mining and building count too, each piece of them', () => {
    const rocks = [[9, 4], [10, 4]].map(([x, y]) => ({ id: `copper-rock:${x},${y}`, kind: 'copper rock', cells: [[x, y]] as Array<[number, number]> }));
    const t = coinsTown([{ id: 'p:1', belt: [{ kind: 'wooden pickaxe', count: 1 }] }], { things: rocks, world: { clock: { time: NOON } } });
    t.input('startChapter', { score: 'goodDays' });
    t.input('mine', { playerId: 'p:1', count: 2 });
    t.pass(ROCKS['copper rock'].ms * 2);
    expect(t.p('p:1').practice!.days).toEqual([{ smith: ROCKS['copper rock'].ms * 2 }]);

    const [LOT] = LOTS;
    const site = { kind: 'house', ...LOT, owner: BRAM, site: { brought: [{ kind: 'plank', count: 9 }, { kind: 'wood', count: 9 }], done: 0 } };
    const b = placedTown([person('p:1', LOT.x - 1, LOT.y + 1, { belt: [{ kind: 'mallet', count: 1 }] })], { placed: [site] as any, world: { chapter: { id: 5, firstDay: 1, days: 168, score: 'goodDays' } } });
    b.input('work', { playerId: 'p:1', thingId: [...b.game.world.placed.values()].find((p) => p.site)!.id });
    b.pass((PIECE_MS * 2) / 1000 + 1);
    // On another's site: hired work counts for whoever does it (criterion 13).
    expect(b.p('p:1').practice!.days).toEqual([{ builder: PIECE_MS * 2 }]);
  });

  test('it is settled as morning comes, and told to them alone; it wakes nobody, and an older CLI is not told (criteria 9 and 14)', () => {
    const t = started();
    practised(t.p('p:1').practice!, 'watering', 30 * MINUTE);
    t.pass(DAY_MS / 4);
    expect([t.p('p:1').practice!.trade, t.told()]).toEqual([undefined, []]);
    t.input('startDay');
    const [{ data, to }] = t.events('practice');
    expect([to, t.p('p:1').practice!.trade, t.p('p:2').practice!.trade]).toEqual([['p:1'], 'farmer', undefined]);
    expect(tellEvent(1, { at: 0, data } as any, 'p:1', () => ({ playerId: 'p:1', name: 'Ann' }), 0, { bandsOnly: true, contract: PRACTICE_CONTRACT })).toMatchObject({ kind: 'practice', trade: 'farmer', text: QUICK });
    expect([PRACTICE_CONTRACT, POSTS_CONTRACT].map((contract) => knowsKind(contract, 'practice'))).toEqual([true, false]);
    for (let i = 0; i < 6; i++) t.input('setClock', { phase: 'afternoon' }), t.input('startDay');
    expect(t.told()).toEqual([]);
    t.input('setClock', { phase: 'afternoon' });
    t.input('startDay');
    expect(t.told()).toEqual([['p:1', LOST]]);
    expect(newTradeText({ trade: 'cook', was: 'farmer' })).toBe(`${LOST} You have become a quick hand at cooking: cooking now takes you two thirds of the time.`);
    expect([tradeTold({ trade: 'farmer' }), tradeTold({})]).toEqual([{ name: 'farmer', text: 'Your trade: farmer.' }, { name: null, text: 'You have no trade yet.' }]);
  });

  test('a return after ten days away finds it as it was, and what they did on the day they left counts then (criterion 11)', () => {
    const t = started();
    const away = (id: string) => {
      t.input('leave', { playerId: id });
      const [{ character, chapter, practice }] = t.game.takeDiff().keptCoins!;
      return () => {
        t.events();
        t.input('join', { name: 'Ann', character: 'f1', description: '', tokenIdentifier: character, coins: 0, chapter, practice });
        return [...t.game.world.players.keys()].at(-1)!;
      };
    };
    t.p('p:1').practice = { day: 10, trade: 'farmer', days: [{ farmer: 40 * MINUTE }, {}] };
    practised(t.p('p:2').practice!, 'fishing', 31 * MINUTE);
    const [ann, bo] = [away('p:1'), away('p:2')];
    for (let i = 0; i < 10; i++) t.game.world.moveClock(DAY_MS);
    const back = ann();
    expect(t.told()).toEqual([]);
    expect(t.p(back).practice).toEqual({ day: 20, trade: 'farmer', days: [{ farmer: 40 * MINUTE }, {}, {}] });
    expect(t.p(bo()).practice!.trade).toBe('fisher');
    expect(t.told()[0][1]).toMatch(/^You have become a quick hand at fishing/);
    // Out and in again on one day is no day more.
    const again = away(back)();
    expect(t.p(again).practice!.days).toHaveLength(3);
    // In the next chapter nobody has one, those away included (criterion 18).
    const later = away(again);
    t.input('endChapter');
    t.input('startChapter', { score: 'goodDays' });
    expect(t.p(later()).practice).toEqual(newPractice(20));
  });

  test('a death does not change it (criterion 12)', () => {
    const practice: Practice = { day: 10, trade: 'farmer', days: [{ farmer: 40 * MINUTE }] };
    const t = started({ body: { conditions: [conditionAt('starvation', 99.99999)] }, hunger: { value: 0, level: 2 } });
    t.p('p:1').practice = structuredClone(practice);
    t.pass(DAY_MS / 24);
    expect(t.events('died')).toHaveLength(1);
    expect(t.p('p:1').practice).toEqual(practice);
  });

  test('there are none in a chapter won by coins, and none outlasts the start of one (criterion 18)', () => {
    const coins = started({}, 'coins');
    coins.input('till', { playerId: 'p:1', x: 10, y: 5 });
    coins.pass(TILL_MS * 2);
    coins.input('startDay');
    expect([coins.game.world.soil.size, coins.p('p:1').practice, coins.told()]).toEqual([1, undefined, []]);
    const t = started();
    expect(t.p('p:1').practice).toEqual(newPractice(10));
    t.input('endChapter');
    t.input('startChapter', { score: 'coins' });
    expect(t.p('p:1').practice).toBeUndefined();
  });
});

test('the board has everyone’s, there or away, as it was written up, for a CLI that knows of them (criterion 16)', () => {
  const { chapterNow, clock } = started().game.world;
  const id = (chapterNow as { id: number }).id;
  const saved = (name: string, trade?: Practice['trade'], chapter = id) => ({ _id: name, name, chapter: { id: chapter }, hunger: {}, practice: { day: 9, ...(trade ? { trade } : {}), days: [{}] } });
  const characters = [saved('Cy', 'farmer'), saved('Ann', 'cook'), saved('Bo'), saved('Old', 'smith', 1), saved('Di', 'smith')];
  const trades = tradesUp(characters, [{ character: 'Ann', coins: 0, trade: 'farmer' }, { character: 'Bo', coins: 0 }], chapterNow)!;
  expect(trades).toEqual([{ name: 'Ann', trade: 'farmer' }, { name: 'Bo' }, { name: 'Cy', trade: 'farmer' }, { name: 'Di', trade: 'smith' }]);
  const on = (board: object, contract: string) => boardSections({ board: { asOf: 'morning', standings: [], ...board }, chapter: chapterNow, clock, notices: [], posts: [], counters: [] }, contract).find(({ kind }) => kind === 'trades');
  expect(on({ trades }, PRACTICE_CONTRACT)).toMatchObject({ text: 'Trades as of this morning:', lines: ['Farmer: Ann and Cy', 'Smith: Di', 'No trade: Bo'] });
  expect(on({ trades: [{ name: 'Bo' }] }, PRACTICE_CONTRACT)!.lines).toEqual(['Nobody has a trade yet.']);
  expect([on({ trades }, POSTS_CONTRACT), on({}, PRACTICE_CONTRACT)]).toEqual([undefined, undefined]);
  expect(withWaiting([saved('Old', 'smith', 1)], [{ character: 'Old', chapter: id, coins: 2 }])[0].practice).toBeUndefined();
});
