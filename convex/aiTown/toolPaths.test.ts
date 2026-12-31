// A tool keeps its own wear through every way it goes from one place to another (town-p59.6), a case for each. In each there
// are several tools of one kind, no two of them alike, and one is where the tool goes already: joined, averaged or lost, one
// of them would be missing from what the town has of them afterwards.
import { conditionAt } from './body';
import { DAY_MS } from './clock';
import { RELEASED_CONTRACT } from './busySpot.forTests';
import { coinsTown } from './coinsTown.forTests';
import { AXES, axe, worn, wornTown } from './toolTown.forTests';
import { addTo, countOf, eachTold, takeFrom } from './tally';
import { Carrying, settle, together } from './stacks';
import { TOOLS } from './tools';
import { NEARLY_WORN_OUT } from './wear';

const AXE = 'wooden axe';
const OFFER = { id: 'an offer', from: 'p:1', to: 'p:2', at: 5, left: 50_000 };
const one = { what: AXE, count: 1, when: 'now' as const };
const coins = { what: 'coins', count: 3, when: 'now' as const };
const accept = ['answerTrade', { playerId: 'p:2', offer: OFFER.id, what: 'accept', done: true }] as const;
const chest = (character: string, ...items: Carrying[]) => ({ store: 'chest', character: `human ${character}`, items });
const lies = (x: number, y: number, wear: number) => ({ id: `stack:${x},${y}`, ...axe(wear), x, y });
const debt = (count: number) => ({ number: 1, owes: { character: 'human p:1', name: 'Rosa' }, owed: { character: 'human p:2', name: 'Bo' }, what: AXE, count, left: count, by: 3, made: 1, offer: 'an offer', state: 'outstanding' as const });
const pay = (count: number, through = false) => ['pay', { playerId: 'p:1', character: 'human p:1', chapter: 5, debt: 1, count, told: { to: 'Bo', what: AXE, left: 0, state: 'paid', ...(through ? { through } : {}) } }] as const;

type Way = { start: Parameters<typeof wornTown>[0]; does: ReadonlyArray<readonly [string, object]>; after: object };
test.each<[string, Way]>([
  ['picked up, onto a belt that has one', { start: { rosa: { belt: [axe(10)] }, stacks: [lies(9, 5, 40)] }, does: [['grab', { playerId: 'p:1', kind: AXE }]], after: { rosa: { belt: [10, 40] } } }],
  ['picked up into empty arms, the belt being full', { start: { rosa: { belt: [axe(10), axe(20)] }, stacks: [lies(9, 5, 40)] }, does: [['grab', { playerId: 'p:1' }]], after: { rosa: { belt: [10, 20], arms: 40 } } }],
  ['put down out of the arms', { start: { rosa: { belt: [axe(10)], carrying: axe(40) }, stacks: [lies(10, 5, 70)] }, does: [['drop', { playerId: 'p:1' }]], after: { rosa: { belt: [10] }, ground: [40, 70] } }],
  ['put down off the belt: the more worn of two, and what the arms hold stays there', { start: { rosa: { belt: [axe(10), axe(20)], carrying: axe(40) } }, does: [['drop', { playerId: 'p:1', tool: AXE }]], after: { rosa: { belt: [10], arms: 40 }, ground: [20] } }],
  ['laid on the ground where one lies already, as they leave the town', { start: { rosa: { carrying: axe(40) }, stacks: [lies(9, 5, 70)] }, does: [['leave', { playerId: 'p:1' }]], after: { ground: [40, 70] } }],
  ['put into a store that has two', { start: { rosa: { carrying: axe(40) }, stores: [chest('p:1', axe(70), axe(10))] }, does: [['deposit', { playerId: 'p:1', store: 'chest' }]], after: { stored: [10, 40, 70] } }],
  ['taken out of a store, the least worn first, one at a time', { start: { rosa: { belt: [axe(20)] }, stores: [chest('p:1', axe(70), axe(10), axe(40))] }, does: [['withdraw', { playerId: 'p:1', store: 'chest', kind: AXE }]], after: { rosa: { belt: [20, 10] }, stored: [40, 70] } }],
  ['swapped with the one in the arms: the most worn comes off', { start: { rosa: { carrying: axe(20), belt: [axe(70), axe(40)] } }, does: [['equip', { playerId: 'p:1', tool: AXE }]], after: { rosa: { belt: [40, 20], arms: 70 } } }],
  ['swapped with the least worn in a store, whatever the arms hold', { start: { rosa: { carrying: axe(30), belt: [axe(70), axe(40)] }, stores: [chest('p:1', axe(60), axe(10))] }, does: [['equip', { playerId: 'p:1', tool: AXE, swap: AXE, store: 'chest' }]], after: { rosa: { belt: [40, 10], arms: 30 }, stored: [60, 70] } }],
  ['swapped with one on the ground, whatever the arms hold', { start: { rosa: { carrying: axe(30), belt: [axe(70), axe(40)] }, stacks: [lies(10, 5, 10)] }, does: [['equip', { playerId: 'p:1', tool: AXE, swap: AXE, stack: 'stack:10,5' }]], after: { rosa: { belt: [40, 10], arms: 30 }, ground: [70] } }],
  ['traded out of the arms, before the belt', { start: { rosa: { carrying: axe(40), belt: [axe(10)] }, bo: { belt: [axe(20)], coins: 3 }, offers: [{ ...OFFER, give: [one], want: [coins] }] }, does: [accept], after: { rosa: { belt: [10] }, bo: { belt: [20, 40] } } }],
  ['traded off the belt, before the store', { start: { rosa: { belt: [axe(40)] }, bo: { belt: [axe(20)], coins: 3 }, stores: [chest('p:1', axe(10))], offers: [{ ...OFFER, give: [one], want: [coins] }] }, does: [accept], after: { bo: { belt: [20, 40] }, stored: [10] } }],
  ['traded out of a store, into the arms', { start: { bo: { belt: [axe(20), axe(30)], coins: 3 }, stores: [chest('p:1', axe(70), axe(10))], offers: [{ ...OFFER, give: [one], want: [coins] }] }, does: [accept], after: { bo: { belt: [20, 30], arms: 10 }, stored: [70] } }],
  ['traded, several at once, to where there is room: the belt, the arms, the store', { start: { rosa: { carrying: axe(40), belt: [axe(10), axe(50)] }, bo: { belt: [axe(20)], coins: 3 }, stores: [chest('p:2', axe(60))], offers: [{ ...OFFER, give: [{ ...one, count: 3 }], want: [coins] }] }, does: [accept], after: { bo: { belt: [20, 40], arms: 10 }, stored: [50, 60] } }],
  ['traded one for another', { start: { rosa: { belt: [axe(40), axe(10)] }, bo: { belt: [axe(20), axe(30)] }, offers: [{ ...OFFER, give: [one], want: [one] }] }, does: [accept], after: { rosa: { belt: [40, 20] }, bo: { belt: [30, 10] } } }],
  ['a debt paid into their hands, off the belt and out of the arms', { start: { rosa: { carrying: axe(40), belt: [axe(10), axe(50)] }, bo: { belt: [axe(20)] }, debts: [debt(2)] }, does: [pay(2)], after: { rosa: { belt: [50] }, bo: { belt: [20, 10], arms: 40 } } }],
  ['a debt paid through the town, and kept with one there', { start: { rosa: { position: { x: 18, y: 5 }, belt: [axe(40), axe(10)] }, debts: [debt(2)], kept: [axe(70)] }, does: [pay(2, true)], after: { kept: [10, 40, 70] } }],
  ['collected, the least worn first, one at a time', { start: { bo: { position: { x: 18, y: 5 }, belt: [axe(20)] }, kept: [axe(70), axe(10)] }, does: [['collect', { playerId: 'p:2' }], ['collect', { playerId: 'p:2', kind: AXE }]], after: { bo: { belt: [20, 10], arms: 70 } } }],
  ['taken off the belt, and hung on it again', { start: { rosa: { belt: [axe(10), axe(20)] } }, does: [['unequip', { playerId: 'p:1', tool: AXE }], ['equip', { playerId: 'p:1', tool: AXE }]], after: { rosa: { belt: [10, 20] } } }],
])('%s', async (_, { start, does, after }) => {
  const t = wornTown(start);
  const before = t.wears();
  for (const [name, args] of does) expect(t.attempt(name, args)).toBe('done');
  expect(t.where()).toEqual(after);
  // None is lost, joined with another, or worn otherwise than it was; nor as all of it is saved and loaded, whether what is
  // stored is in the world document or in a table of its own.
  expect(t.wears()).toEqual(before);
  expect(await t.saved()).toEqual(before);
  expect(await t.saved({ putUp: true })).toEqual(before);
});

test('at death what is on the belt falls with what they carried, each where there is ground for it, and they are told', () => {
  const t = wornTown({ rosa: { carrying: axe(40), belt: [axe(10), { kind: 'wooden hoe', count: 1, wear: 5 }], body: { conditions: [conditionAt('starvation', 99.99999)] }, hunger: { value: 0 } }, stacks: [lies(9, 5, 70)] });
  t.pass(DAY_MS / 100);
  expect(t.where()).toEqual({ ground: [5, 10, 40, 70] });
  expect(t.p('p:1').belt).toBeUndefined();
  const [{ data }] = t.events('died');
  expect(data).toMatchObject({ dropped: { kind: AXE }, belt: [AXE, 'wooden hoe'] });
  expect(t.toldOf(data)).toContain('What was on your belt lies there too: a wooden axe and a wooden hoe.');
  // An older CLI is told as if there had been none.
  const { belt: _, ...without } = data;
  expect(t.tellOf(data, RELEASED_CONTRACT)).toEqual(t.tellOf(without, RELEASED_CONTRACT));
  expect(JSON.stringify(t.tellOf(data, RELEASED_CONTRACT))).not.toMatch(/belt|hoe/);
  // What lies there is theirs, as what they drop is.
  expect(t.game.world.putBy.size).toBe(3);
  expect([...t.game.world.putBy.values()].flatMap((p) => p.shares)).toEqual(Array(3).fill({ character: 'human p:1', count: 1 }));
});

test('who leaves keeps the belt, saved with the character, and comes back with it', () => {
  const t = wornTown({ rosa: { belt: [axe(10), axe(40)] } });
  t.input('leave', { playerId: 'p:1' });
  const { keptCoins } = t.game.takeDiff();
  expect(keptCoins).toMatchObject([{ character: 'human p:1', belt: [axe(10), axe(40)] }]);
  t.input('join', { name: 'Rosa', character: 'f1', description: '', tokenIdentifier: 'human p:1', belt: keptCoins![0].belt });
  expect([...t.game.world.players.values()].find((p) => p.human === 'human p:1')!.belt).toEqual([axe(10), axe(40)]);
  expect(t.where()).toEqual({});
});

test('who leaves with nothing on the belt is saved with none, so that a tool put down is not theirs again as they come back', () => {
  const t = wornTown({ rosa: { belt: [axe(10)] } });
  t.input('drop', { playerId: 'p:1', tool: AXE });
  t.input('leave', { playerId: 'p:1' });
  expect(t.game.takeDiff().keptCoins![0].belt).toBeUndefined();
});

test('asleep, what they carried lies beside them and the belt stays on', () => {
  const t = wornTown({ rosa: { belt: [axe(10)], carrying: axe(40), energy: { value: 5 } } });
  t.input('sleep', { playerId: 'p:1' });
  expect(t.where()).toEqual({ rosa: { belt: [10] }, ground: [40] });
});

test('there is nothing that joins two tools', () => {
  for (const kind of Object.keys(TOOLS)) {
    expect(() => together(kind, { count: 1, wear: 10 }, { count: 1, wear: 30 })).toThrow("can't be joined");
    expect(together(kind, undefined, { count: 1, wear: 30 }, { count: 0 })).toEqual({ kind, count: 1, wear: 30 });
  }
  const list = [axe(70), { kind: 'wheat', count: 3 }, axe(10)];
  expect(addTo(list, axe(40))).toEqual([...list, axe(40)]);
  expect(addTo(list, { kind: AXE, count: 2 })).toHaveLength(5);
  expect(addTo(list, { kind: 'wheat', count: 2 })).toEqual([axe(70), axe(10), { kind: 'wheat', count: 5 }]);
  expect(takeFrom(list, AXE, 1)).toEqual({ taken: [axe(10)], left: [axe(70), { kind: 'wheat', count: 3 }] });
  expect(takeFrom(list, AXE, 9)).toEqual({ taken: [axe(10), axe(70)], left: [{ kind: 'wheat', count: 3 }] });
  expect(takeFrom(list, 'wheat', 2)).toEqual({ taken: [{ kind: 'wheat', count: 2 }], left: [axe(70), { kind: 'wheat', count: 1 }, axe(10)] });
  expect(countOf(list, AXE)).toBe(2);
  expect([eachTold([axe(1)]), eachTold([axe(80)]), eachTold([axe(1), axe(80), axe(2)])]).toEqual(['1 wooden axe', '1 wooden axe (nearly worn out)', '3 wooden axes (1 nearly worn out)']);
  // On the ground each has a cell of its own.
  const stacks = new Map();
  for (const wear of AXES) settle(stacks, axe(wear), { x: 3, y: 3 }, undefined, () => true);
  expect(worn([...stacks.values()])).toEqual([...AXES].sort((a, b) => a - b));
});

describe('what a tool that is nearly worn out is, in an offer and for a debt', () => {
  const old = axe(NEARLY_WORN_OUT);
  const offers = (more: object = {}) => [{ ...OFFER, give: [{ ...one, ...more }], want: [coins] }];
  test('one offered as it is is traded; one that is so only now, or that who accepts has, was not agreed to', () => {
    const wear = { wear: 'nearly worn out' as const };
    const agreed = wornTown({ rosa: { belt: [old] }, bo: { coins: 3 }, offers: offers(wear) });
    expect(agreed.attempt(...accept)).toBe('done');
    expect(agreed.where()).toEqual({ bo: { belt: [75] } });
    for (const start of [{ rosa: { belt: [old] }, bo: { coins: 3 }, offers: offers() }, { rosa: { coins: 3 }, bo: { belt: [old] }, offers: [{ ...OFFER, give: [coins], want: [one] }] }]) {
      const t = wornTown(start);
      const before = t.where();
      t.attempt(...accept);
      expect(t.where()).toEqual(before);
      expect(t.game.takeDiff().trades).toMatchObject([{ end: { how: 'failed', failure: { why: 'worn' } } }]);
    }
  });
  test('no debt is paid with it', () => {
    const t = wornTown({ rosa: { belt: [old] }, debts: [debt(1)] });
    expect(t.attempt(...pay(1))).toBe("Can't pay: worn");
    expect(t.where()).toEqual({ rosa: { belt: [75] } });
  });
});

test('with no place for it, a tool stays where it is, and what is in the way is said', () => {
  const full = { belt: [axe(10), axe(20)], carrying: { kind: 'wheat', count: 5 } };
  const t = wornTown({ rosa: full, stacks: [lies(9, 5, 40)], stores: [chest('p:1', axe(30))] });
  const before = t.where();
  for (const [name, args] of [['grab', { kind: AXE }], ['withdraw', { store: 'chest', kind: AXE }]] as const) expect(t.attempt(name, { playerId: 'p:1', ...args })).toBe(`Can't ${name}: beltFull`);
  expect(t.attempt('grab', { playerId: 'p:1' })).toBe("Can't grab: beltFull");
  expect(t.attempt('unequip', { playerId: 'p:1', tool: AXE })).toBe("Can't unequip: armsFull");
  expect(t.attempt('equip', { playerId: 'p:1', tool: AXE })).toBe("Can't equip: already");
  expect(t.where()).toEqual(before);
});

test('what a swap leaves on the ground is theirs, as what they put down is, and it lies where the other lay', () => {
  const t = wornTown({ rosa: { belt: [axe(70), axe(40)] }, stacks: [lies(10, 5, 10)] });
  t.input('equip', { playerId: 'p:1', tool: AXE, swap: AXE, stack: 'stack:10,5' });
  expect([...t.game.world.stacks.values()]).toEqual([lies(10, 5, 70)]);
  expect([...t.game.world.putBy.values()]).toEqual([{ id: 'stack:10,5', what: AXE, shares: [{ character: 'human p:1', count: 1 }] }]);
});

test('arms full of goods are no reason to leave a tool: it goes on the belt', () => {
  const t = coinsTown([{ id: 'p:1', carrying: { kind: 'wheat', count: 25 } }], { world: { stacks: [lies(9, 5, 40)] } });
  expect(t.attempt('grab', { playerId: 'p:1' })).toBe('done');
  expect([t.p('p:1').carrying, t.p('p:1').belt]).toEqual([{ kind: 'wheat', count: 25 }, [axe(40)]]);
});
