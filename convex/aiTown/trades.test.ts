// Trades (town-3fb.5): what the engine does with offers and answers. What the player API answers, and
// what each is told in a wake, are in convex/town.test.ts.
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { STACK_KINDS } from './stacks';
import { storeHolds } from './stores';
import { TREAT_KINDS } from './treats';
import { FURNITURE } from './furniture';
import { TOOLS } from './tools';
import { End, Item, OFFER_MS, handsReach, offerStory, overText, readSide, traded } from './trades';
import { World } from './world';

const NAMES: Record<string, string> = { 'p:1': 'Rosa', 'p:2': 'Bo', 'p:3': 'Cy' };
const nameOf = (id: string) => NAMES[id];
const item = (count: number, what: string): Item => ({ what, count, when: 'now' });
const MINUTE = 60_000;

describe('trades (town-3fb.5)', () => {
  // Rosa (p:1) and Bo (p:2) side by side, Cy (p:3) next to Bo, and a built-in character.
  const trio = (rosa: object = {}, bo: object = {}) => {
    const t = coinsTown([{ id: 'p:1', ...rosa }, { id: 'p:2', ...bo }, { id: 'p:3', position: { x: 10, y: 6 } }, { id: 'p:9', position: { x: 9, y: 6 } }]);
    let n = 0;
    const offer = (give: Item[], want: Item[], from = 'p:1', to = 'p:2') => {
      const id = `offer ${++n}`;
      t.input('offerTrade', { playerId: from, to, offer: id, give, want, at: n });
      return id;
    };
    const accept = (id: string, playerId = 'p:2', done = true) => t.input('answerTrade', { playerId, offer: id, what: 'accept', done });
    const has = (id: string) => [t.p(id).carrying, t.p(id).coins ?? 0];
    // Who was told what, and what was logged.
    const told = () => t.events('tradeOffer', 'tradeDone', 'tradeOver', 'traded', 'offerEnded');
    const over = (events = told()) =>
      events.flatMap(({ data, to }) => {
        if (data.kind !== 'tradeOver') return [];
        const { playerId, other, mine, give, want, end } = data;
        return [[to[0], overText({ from: mine ? playerId : other, to: mine ? other : playerId, give, want }, end, nameOf, playerId)]];
      });
    return { ...t, offer, accept, has, told, over };
  };
  const ROSA = { carrying: { kind: 'bread', count: 5, age: 10 * MINUTE }, coins: 1 };
  const BO = { coins: 12 };
  const [BREAD, PRICE] = [[item(3, 'bread')], [item(10, 'coins')]];

  test('goods for coins: both sides move at once, the other is told, and it is logged with both characters (criteria 3, 8, 13, 17)', () => {
    const t = trio(ROSA, BO);
    const id = t.offer(BREAD, PRICE);
    expect(t.told()).toMatchObject([{ data: { kind: 'tradeOffer', playerId: 'p:2', other: 'p:1', offer: id, give: BREAD, want: PRICE }, to: ['p:2'] }]);
    t.accept(id);
    expect([t.has('p:1'), t.has('p:2')]).toEqual([
      [{ kind: 'bread', count: 2, age: 10 * MINUTE }, 11],
      [{ kind: 'bread', count: 3, age: 10 * MINUTE }, 2],
    ]);
    expect(t.told()).toMatchObject([
      { data: { kind: 'traded', offer: id, playerId: 'p:1', other: 'p:2', characters: ['human p:1', 'human p:2'], gave: BREAD, got: PRICE }, to: [] },
      { data: { kind: 'tradeDone', playerId: 'p:1', other: 'p:2', gave: BREAD, got: PRICE, coins: 11 }, to: ['p:1'] },
    ]);
    expect(t.game.world.offers).toEqual([]);
    expect(t.game.takeDiff().trades).toEqual([{ id, from: 'p:1', to: 'p:2', give: BREAD, want: PRICE, at: 1, end: { how: 'accepted' } }]);
  });

  test('goods for goods: two with their arms full of different kinds swap them (criteria 1, 7, 8)', () => {
    const [wheat, flour] = ['wheat', 'flour'].map((kind) => ({ kind, count: STACK_KINDS[kind].limit }));
    const t = trio({ carrying: wheat }, { carrying: flour });
    t.accept(t.offer([item(wheat.count, 'wheat')], [item(flour.count, 'flour')]));
    expect([t.p('p:1').carrying, t.p('p:2').carrying]).toEqual([flour, wheat]);
  });

  test('a side of nothing: a gift, of goods or of coins, and something asked for nothing (criterion 1)', () => {
    const t = trio(ROSA, BO);
    t.accept(t.offer(BREAD, []));
    t.accept(t.offer([item(1, 'coins')], []));
    t.accept(t.offer([], [item(4, 'coins')]));
    expect([t.has('p:1'), t.has('p:2')]).toMatchObject([[{ count: 2 }, 4], [{ count: 3 }, 9]]);
  });

  test('bread put with bread has the average age, by how many of each, and what is kept keeps its own (criterion 8; town-8lk.8 criteria 1, 3)', () => {
    const t = trio(ROSA, { ...BO, carrying: { kind: 'bread', count: 1, age: 20 * MINUTE } });
    t.accept(t.offer(BREAD, PRICE));
    expect([t.p('p:1').carrying!.age, t.p('p:2').carrying]).toEqual([10 * MINUTE, { kind: 'bread', count: 4, age: 12.5 * MINUTE }]);
  });

  /** The store of one of them, with so many of a kind; all it holds, unless told otherwise. */
  const stored = (playerId: string, kind: string, count = storeHolds('chest', kind)) => (t: Pick<ReturnType<typeof trio>, 'input'>) =>
    t.input('setStore', { store: 'chest', character: `human ${playerId}`, kind, count });

  test('from the store and the arms together, from anywhere, and more than an armful: it comes into free arms, and the rest into the store (town-3fb.14 criteria 2 to 4, 7)', () => {
    const t = trio({ carrying: { kind: 'wheat', count: 20 } }, { coins: 12, carrying: { kind: 'flour', count: 1 } });
    stored('p:1', 'wheat', 30)(t);
    const held = () => ['human p:1', 'human p:2'].map((character) => Object.fromEntries([...t.game.world.stores.values()].filter((s) => s.character === character).flatMap((s) => s.items.map((i) => [i.kind, i.count]))));
    // What is given leaves the arms first. Bo's hold flour, so all of it goes into the store.
    t.accept(t.offer([item(45, 'wheat')], PRICE));
    expect([t.has('p:1'), t.has('p:2'), held()]).toEqual([[undefined, 10], [{ kind: 'flour', count: 1 }, 2], [{ wheat: 5 }, { wheat: 45 }]]);
    t.told();
    // Free arms are filled, and the rest goes into the store.
    t.p('p:1').carrying = undefined;
    t.accept(t.offer([], [item(40, 'wheat')]));
    expect([t.p('p:1').carrying, held()]).toEqual([{ kind: 'wheat', count: 25 }, [{ wheat: 20 }, { wheat: 5 }]]);
    expect(t.told().find((e) => e.data.kind === 'tradeDone')!.data).toMatchObject({ playerId: 'p:1', stored: { kind: 'wheat', count: 15 } });
  });

  describe('each check failing at agreement: nothing moves, the offer is over, and why is told to the one whose side failed alone (criteria 7, 9)', () => {
    const cases: Array<[string, { rosa?: object; bo?: object; give?: Item[]; want?: Item[]; then?: (t: ReturnType<typeof trio>) => void }, string, string]> = [
      ['the maker no longer carries it', { then: (t) => t.input('drop', { playerId: 'p:1', count: 4 }) }, 'You no longer have 3 bread.', 'Rosa cannot give what was agreed.'],
      ['the maker no longer has the coins', { give: PRICE, want: [], rosa: { coins: 10 }, then: (t) => t.input('setCoins', { playerId: 'p:1', coins: 9 }) }, 'You no longer have 10 coins.', 'Rosa cannot give what was agreed.'],
      ['the other has too few coins', { bo: { coins: 9 } }, 'Bo cannot give what was agreed.', "You don't have 10 coins."],
      ['the other does not carry it', { want: [item(2, 'flour')], bo: { carrying: { kind: 'flour', count: 1 } } }, 'Bo cannot give what was agreed.', "You don't have 2 flour."],
      ['the other has arms of another kind and a full store', { bo: { coins: 12, carrying: { kind: 'wheat', count: 2 } }, then: stored('p:2', 'bread') }, 'Bo cannot take what was agreed.', 'You have no room for 3 bread, in your arms and your store together.'],
      ['the other has no room for so many', { bo: { coins: 12, carrying: { kind: 'bread', count: 3 } }, then: stored('p:2', 'bread') }, 'Bo cannot take what was agreed.', 'You have no room for 3 bread, in your arms and your store together.'],
      ['the maker keeps some, and gets another kind', { want: [item(1, 'flour')], bo: { carrying: { kind: 'flour', count: 1 } }, then: stored('p:1', 'flour') }, 'You have no room for 1 flour, in your arms and your store together.', 'Rosa cannot take what was agreed.'],
      ['fresh bread was offered, and it is stale now', { give: [{ ...item(3, 'bread'), freshness: 'fresh' }], then: (t) => (t.p('p:1').carrying = { kind: 'bread', count: 5, age: 0.8 * STACK_KINDS.bread.keepsMs! }) }, 'Your bread is no longer fresh.', 'Rosa cannot give what was agreed.'],
      ['neither has what they give: one failure is told of', { bo: { coins: 9 }, then: (t) => t.input('drop', { playerId: 'p:1' }) }, 'You no longer have 3 bread.', 'Rosa cannot give what was agreed.'],
    ];
    test.each(cases)('%s', (_, { rosa = ROSA, bo = BO, give = BREAD, want = PRICE, then }, toRosa, toBo) => {
      const t = trio(rosa, bo);
      const id = t.offer(give, want);
      then?.(t);
      const before = structuredClone([t.has('p:1'), t.has('p:2')]);
      t.told();
      // Bo was told it is done: so both hear that it is not.
      t.accept(id);
      const events = t.told();
      const came = (text: string) => expect.stringMatching(new RegExp(`came to nothing: ${text.replace(/^You/, 'you').replace(/\./g, '\\.')}$`));
      expect(t.over(events)).toEqual([['p:1', came(toRosa)], ['p:2', came(toBo)]]);
      expect([t.has('p:1'), t.has('p:2')]).toEqual(before);
      expect(t.game.world.offers).toEqual([]);
      expect(events[0]).toMatchObject({ data: { kind: 'offerEnded', characters: ['human p:1', 'human p:2'], end: { how: 'failed', failure: { why: expect.any(String) } } }, to: [] });
      // The other's event holds no more than its text; the exact reason is in the log and with whose side it was.
      const [rosaCant, boCant] = [toRosa, toBo].map((text) => / cannot (give|take) /.exec(text)?.[1]);
      expect([!!rosaCant, !!boCant].sort()).toEqual([false, true]);
      for (const [told, theirs] of [[events[1], rosaCant], [events[2], boCant]] as const) {
        const { end } = told.data as { end: End };
        if (theirs) expect(end).toEqual({ how: 'failed', theirs });
        else expect(end).toEqual((events[0].data as { end: End }).end);
      }
    });
  });

  describe('each other way an offer ends: told to both, once, and logged (criteria 6, 11, 17)', () => {
    const it1 = 'Your offer to Bo of 3 bread for 10 coins';
    const it2 = "Rosa's offer of 3 bread for 10 coins";
    const answer = (playerId: string, what: string) => (t: ReturnType<typeof trio>, offer: string) => t.input('answerTrade', { playerId, offer, what });
    const cases: Array<[string, (t: ReturnType<typeof trio>, offer: string) => void, End['how'], Array<[string, string]>]> = [
      // Who answers is answered.
      ['declined', answer('p:2', 'decline'), 'declined', [['p:1', 'Bo declined your offer of 3 bread for 10 coins.']]],
      ['cancelled', answer('p:1', 'cancel'), 'cancelled', [['p:2', 'Rosa no longer offers you 3 bread for 10 coins.']]],
      ['lapsed', (t) => t.pass(OFFER_MS), 'lapsed', [['p:1', `${it1} has lapsed.`], ['p:2', `${it2} has lapsed.`]]],
      ['walked off', (t) => { t.p('p:2').position = { x: 11, y: 5 }; t.pass(1); }, 'apart', [['p:1', `${it1} is over: you are no longer within reach of each other.`], ['p:2', `${it2} is over: you are no longer within reach of each other.`]]],
      ['asleep', (t) => { t.p('p:1').energy = { value: 40 }; t.input('sleep', { playerId: 'p:1' }); t.pass(1); }, 'asleep', [['p:1', `${it1} is over: you fell asleep.`], ['p:2', `${it2} is over: Rosa fell asleep.`]]],
      ['left', (t) => t.input('leave', { playerId: 'p:2' }), 'left', [['p:1', `${it1} is over: Bo left the town.`], ['p:2', `${it2} is over: you left the town.`]]],
    ];
    test.each(cases)('%s', (_, end, how, texts) => {
      const t = trio(ROSA, BO);
      const id = t.offer(BREAD, PRICE);
      t.pass(OFFER_MS - 1000);
      expect(t.game.world.offers).toHaveLength(1);
      if (how !== 'lapsed') t.game.world.offers[0].left = OFFER_MS;
      t.told();
      end(t, id);
      t.pass(OFFER_MS);
      const events = t.told();
      expect(t.over(events)).toEqual(texts);
      expect(events.filter((e) => e.data.kind === 'offerEnded')).toMatchObject([{ data: { offer: id, characters: ['human p:1', 'human p:2'], end: { how } }, to: [] }]);
      expect(t.game.world.offers).toEqual([]);
      expect(t.game.takeDiff().trades).toMatchObject([{ id, end: { how } }]);
    });
  });

  test('a new offer takes the place of the one before it: told in one line to the same player, or that it is no longer offered (criterion 4)', () => {
    const t = trio(ROSA, BO);
    t.offer(BREAD, PRICE);
    const second = t.offer(BREAD, [item(8, 'coins')]);
    const events = t.told();
    expect(events.map((e) => [e.data.kind, e.to])).toEqual([['tradeOffer', ['p:2']], ['offerEnded', []], ['tradeOffer', ['p:2']]]);
    expect(events[2].data).toMatchObject({ offer: second, inPlaceOf: { mine: false, give: BREAD, want: PRICE } });
    const third = t.offer(BREAD, PRICE, 'p:1', 'p:3');
    expect(t.over()).toEqual([['p:2', 'Rosa no longer offers you 3 bread for 8 coins.']]);
    expect(t.game.world.offers.map((o) => o.id)).toEqual([third]);
    expect(t.attempt('answerTrade', { playerId: 'p:2', offer: second, what: 'accept', done: true })).toBe(`No offer ${second} to accept`);
    // Not theirs to answer.
    expect(t.attempt('answerTrade', { playerId: 'p:2', offer: third, what: 'accept', done: true })).not.toBe('done');
    expect(t.attempt('answerTrade', { playerId: 'p:1', offer: third, what: 'accept', done: true })).not.toBe('done');
  });

  test('an offer back takes the place of the one it answers, and leaves others be (criterion 4)', () => {
    const t = trio(ROSA, BO);
    t.offer(BREAD, PRICE);
    const other = t.offer([item(0 + 1, 'coins')], [], 'p:3', 'p:2');
    t.p('p:3').coins = 1;
    expect(t.game.world.offers.map((o) => o.id)).not.toContain(other);
    const fromCy = t.offer([item(1, 'coins')], [], 'p:3', 'p:2');
    t.told();
    const back = t.offer([item(7, 'coins')], BREAD, 'p:2', 'p:1');
    const [ended, made] = t.told();
    expect([ended.data, made.data, made.to]).toMatchObject([{ kind: 'offerEnded', end: { how: 'countered' } }, { kind: 'tradeOffer', offer: back, inPlaceOf: { mine: true, give: BREAD, want: PRICE } }, ['p:1']]);
    expect(t.game.world.offers.map((o) => o.id)).toEqual([fromCy, back]);
    t.accept(back, 'p:1');
    expect(t.has('p:2')).toMatchObject([{ kind: 'bread', count: 3 }, 5]);
  });

  test('an offer that no longer holds as the engine takes it in is told to its maker alone', () => {
    const t = trio(ROSA, BO);
    t.p('p:2').position = { x: 15, y: 5 };
    t.offer(BREAD, PRICE);
    expect(t.over()).toEqual([['p:1', 'Your offer to Bo of 3 bread for 10 coins is over: you are no longer within reach of each other.']]);
    t.p('p:2').position = { x: 10, y: 5 };
    t.offer([item(6, 'bread')], PRICE);
    expect(t.over()).toEqual([['p:1', 'Your offer to Bo of 6 bread for 10 coins came to nothing: you no longer have 6 bread.']]);
    expect(t.game.world.offers).toEqual([]);
  });

  test('it takes no time and ends nothing; a built-in character can not be offered anything; a save keeps offers (criteria 5, 14, 18)', () => {
    const t = trio(ROSA, BO);
    for (const id of ['p:1', 'p:2']) t.p(id).pathfinding = { destination: { x: 9, y: 9 }, started: 0, state: { kind: 'needsPath' } };
    t.p('p:2').eating = { breadLeft: 9 };
    const id = t.offer(BREAD, PRICE);
    expect(new World(t.game.world.serialize()).offers).toEqual(t.game.world.offers);
    t.accept(id);
    expect([!!t.p('p:1').pathfinding, !!t.p('p:2').pathfinding, t.p('p:2').eating]).toEqual([true, true, { breadLeft: 9 }]);
    expect(t.attempt('offerTrade', { playerId: 'p:1', to: 'p:9', offer: 'x', give: [], want: PRICE, at: 0 })).toBe('Only CLI players trade');
  });

  test('coins pass between characters by a trade only: together they hold as many as before (criterion 10)', () => {
    const t = trio(ROSA, BO);
    t.accept(t.offer(BREAD, PRICE));
    t.pass(DAY_MS / 100);
    expect(['p:1', 'p:2', 'p:3'].reduce((sum, id) => sum + (t.p(id).coins ?? 0), 0)).toBe(13);
  });

  test('within reach is the own cell and the 8 around it, in the same area (criterion 1)', () => {
    const at = (x: number, y: number, inside?: string) => ({ position: { x, y }, inside });
    expect([at(5, 5), at(6, 6), at(6.4, 5), at(7, 5), at(6.6, 5), at(5, 5, 'inn')].map((other) => handsReach(at(5, 5), other))).toEqual([true, true, true, false, false, false]);
  });

  const GOODS = ['coins', 'wheat', 'flour', 'bread', 'raw fish', 'cooked fish', 'wood', 'potato', 'pumpkin', 'berries', 'baked potato', 'pumpkin soup', 'fish stew', 'fish tacos', 'blueberry muffin', 'pumpkin pie',
    'gutted fish', 'beans', 'cabbage', 'salt', 'bean hotpot', 'salted fish', 'pickled cabbage', 'copper ore', 'copper', 'copper scrap', 'copper blade', 'nails', 'plank', 'iron ore', 'iron', 'iron scrap', ...Object.keys(TOOLS), ...Object.keys(FURNITURE), ...TREAT_KINDS];
  test('a side is one kind at most, of what can be carried or coins, a whole number of it (criteria 1, 16)', () => {
    expect(readSide([])).toEqual([]);
    expect([readSide([{ what: 'Coin', count: 1 }]), readSide([{ what: 'loaves of bread', count: 1 }]), readSide([{ what: 'breads', count: 2 }])].map((s) => Array.isArray(s))).toContain(true);
    expect(readSide([{ what: 'coins', count: 10 }])).toEqual([{ what: 'coins', count: 10, when: 'now' }]);
    expect(readSide([{ what: 'gold', count: 1 }])).toEqual({ problem: `"gold" can't be traded. What can be: ${GOODS.join(', ')}.` });
    expect(readSide([{ what: 'water', count: 1 }])).toEqual({ problem: `"water" can't be traded. What can be: ${GOODS.join(', ')}.` });
    expect(readSide([{ what: 'wheat', count: 1.5 }])).toEqual({ problem: 'Say how many wheat, as a whole number of at least 1.' });
    expect(readSide([{ what: 'wheat', count: 1 }, { what: 'coins', count: 1 }])).toEqual({ problem: 'Each side of an offer is one kind of thing, or nothing.' });
  });

  test('what can be traded is what its row in STACK_KINDS says is tradeable, and coins: a kind added without it is not', () => {
    expect(traded()).toEqual(GOODS);
    expect(STACK_KINDS.water.tradeable).toBeUndefined();
    try {
      STACK_KINDS.stone = { limit: 3, names: ['stone'] };
      expect(readSide([{ what: 'stone', count: 1 }])).toEqual({ problem: `"stone" can't be traded. What can be: ${GOODS.join(', ')}.` });
      STACK_KINDS.stone.tradeable = true;
      expect(readSide([{ what: 'stone', count: 1 }])).toEqual([{ what: 'stone', count: 1, when: 'now' }]);
      expect(traded()).toEqual([...GOODS, 'stone']);
    } finally {
      delete STACK_KINDS.stone;
    }
  });

  test('the page tells each offer and its end in one line (criterion 15a)', () => {
    const story = (end?: End) => offerStory({ from: 'p:1', to: 'p:2', give: BREAD, want: PRICE }, end, nameOf);
    expect(story()).toBe('Rosa offered Bo 3 bread for 10 coins.');
    expect(story({ how: 'accepted' })).toBe('Rosa offered Bo 3 bread for 10 coins. Bo accepted.');
    expect(story({ how: 'left', by: 'p:2' })).toBe('Rosa offered Bo 3 bread for 10 coins. Bo left the town.');
    expect(story({ how: 'failed', failure: { who: 'to', why: 'lacks', item: PRICE[0] } })).toBe("Rosa offered Bo 3 bread for 10 coins. It came to nothing: Bo doesn't have 10 coins.");
  });
});
