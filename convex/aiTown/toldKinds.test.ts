// Which kinds of thing there are, and which CLI is told of which (town-b4k, town-p59, town-beo, town-r1r, town-mzt).
import { SERVED_CONTRACTS, SMITHY_CONTRACT } from '../contract';
import { BUILDS } from './builds';
import { RELEASED_CONTRACT } from './busySpot.forTests';
import { coinsTown } from './coinsTown.forTests';
import { FITTINGS } from './fittings';
import { isFurniture } from './furniture';
import { isStackKind } from './stacks';
import { TELLERS, ThingTold } from './tellers';
import { THING_KINDS, isCoinsThing, kindOf, thingsInView } from './things';
import { TOLD, kindFor } from './toldKinds';

const NEWEST = SERVED_CONTRACTS[0];
const KINDS = Object.keys(THING_KINDS).filter((kind) => !isStackKind(kind) || isFurniture(kind));
/** Those that a released CLI has words for. */
const RELEASED = [
  'berry bush', 'draughts table', 'door', 'barrel', 'stand', 'board', 'bookshelf', 'windmill', 'fishing spot', 'fire pit', 'tree', 'stump', 'tilled soil', 'oven', 'bed', 'chest',
];

test('the newest CLI is told of every kind as what it is', () => {
  expect(KINDS.filter((kind) => kindFor(NEWEST, kind) !== kind)).toEqual([]);
});

test('a released CLI is told of no kind it has no words for: some it is told are what does the same, and of the rest nothing', () => {
  const told = Object.fromEntries(KINDS.map((kind) => [kind, kindFor(RELEASED_CONTRACT, kind)]));
  expect(KINDS.filter((kind) => told[kind] === kind).sort()).toEqual([...RELEASED].sort());
  expect(Object.entries(told).filter(([kind, as]) => as && as !== kind)).toEqual([['fireplace', 'fire pit'], ['iron bed', 'bed'], ['iron chest', 'chest'], ['lean-to', 'bed'], ['millstone', 'windmill'], ['stairs', 'door'], ['stove', 'fire pit'], ['straw bed', 'bed']].sort((a, b) => KINDS.indexOf(a[0]) - KINDS.indexOf(b[0])));
  // Nor is one from before the fire pit told that a stove is one.
  expect(kindFor('0.4.13', 'stove')).toBeUndefined();
  // Of these it is not told that one lies ahead of a walker either: there is one line for every CLI (perception.ts).
  expect(KINDS.filter((kind) => !RELEASED.includes(kind) && !isCoinsThing({ kind }))).toEqual([]);
});

test('whatever is built or fitted is a kind of thing; a building is found by its name, as a place', () => {
  for (const kind of [...Object.keys(BUILDS), ...Object.keys(FITTINGS), ...Object.keys(TOLD)]) expect([kind, kind in THING_KINDS]).toEqual([kind, true]);
  expect(['workbench', 'the bench', 'a site', 'saw bench', 'hearth', 'cooking pot', 'copper rock', 'the map'].map(kindOf)).toEqual(['workbench', 'workbench', 'building site', 'saw bench', 'fireplace', 'stove', 'copper rock', 'town map']);
  expect(['smithy', 'house', 'mill', 'bakery', 'sawmill'].map(kindOf)).toEqual([null, null, null, null, null]);
});

test('no two kinds share a name, but for the berries on a bush and those that were picked, and the draughts table, which is called a table and chairs too', () => {
  const names = Object.values(THING_KINDS).flatMap((k) => k.names);
  expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual(['table', 'chair', 'chairs', 'berries']);
});

describe('a kind that came with building', () => {
  const ANVIL = { id: 'anvil:9,5', kind: 'anvil', cells: [[9, 5]] };
  const look = (closer?: boolean) => thingsInView({ closer, from: { x: 8, y: 5 }, things: [ANVIL], states: new Map([[ANVIL.id, { id: ANVIL.id, wear: 80 }]]), places: [], eaterOf: () => undefined, nameOf: (id) => id, canSeePlayer: () => true, contract: NEWEST, belt: [{ kind: 'mallet', count: 1 }] });
  const seen = () => {
    const t = coinsTown([{ id: 'p:1', position: { x: 1, y: 5 } }], { things: [{ ...ANVIL, id: 'anvil:18,5', cells: [[18, 5]] }] });
    t.events();
    t.game.beginStep(0);
    t.p('p:1').position = { x: 8, y: 5 };
    t.game.perceive();
    return t.events('seen').map((e) => e.data);
  };
  /** With what an anvil is told as for as long as `then` runs. */
  const toldAs = <R,>(told: ThingTold, then: () => R) => {
    const before = TELLERS.anvil;
    try {
      TELLERS.anvil = (thing, on) => ({ ...told, text: `${on.who('p:2')} left the ${thing.kind} at ${on.states.get(thing.id)?.wear}, ${on.inReach ? 'in reach' : 'out of reach'}, and there is a ${on.viewer.belt?.[0].kind} at hand.` });
      return then();
    } finally {
      if (before) TELLERS.anvil = before;
      else delete TELLERS.anvil;
    }
  };

  test('is told as its teller says, with where it is; what is for a closer look is left out', () => {
    expect(toldAs({ state: 'free', price: 2, wear: 'nearly worn out', actions: ['forge'], detail: 'All there is to say.' }, () => look())).toEqual([
      { id: ANVIL.id, kind: 'anvil', state: 'free', price: 2, wear: 'nearly worn out', actions: ['forge'], text: 'p:2 left the anvil at 80, in reach, and there is a mallet at hand.', distance: 1, direction: 'east', nearest: { x: 9, y: 5 }, near: null, cells: [[9, 5]] },
    ]);
    expect(toldAs({}, () => look())).toMatchObject([{ actions: [] }]);
    expect(toldAs({ detail: 'All there is to say.' }, () => look(true))).toMatchObject([{ detail: 'All there is to say.' }]);
  });

  test('and is seen as it comes into view, by a CLI that knows it', () => {
    expect(toldAs({}, seen)).toMatchObject([{ kind: 'seen', thing: 'the anvil', since: SMITHY_CONTRACT }]);
  });
});
