// What everyone's own is worth, for the town's log (worth.ts).
import { coinsTown } from './coinsTown.forTests';
import type { PlacedRow } from './placed';
import { FITTINGS } from './fittings';
import { BUILDS } from './builds';
import { TOOLS } from './tools';
import { UNUSED } from './upkeep';
import { WORTHS, netWorth, worthNow } from './worth';

const [ANN, BO, CY] = ['human p:1', 'human p:2', 'human p:3'];
const thing = (id: string, kind: string, owner: string | undefined, more: Partial<PlacedRow> = {}): PlacedRow => ({ id, kind, x: 1, y: 1, ...(owner ? { owner: { character: owner, name: owner } } : {}), idleFor: 0, asOf: 0, ...more });
const party = (character: string) => ({ character, name: character });

const town = () =>
  coinsTown([{ id: 'p:1', belt: [{ kind: 'copper axe', count: 1, wear: 50 }], carrying: { kind: 'wood', count: 3 } }, { id: 'p:2' }], {
    placed: [
      thing('house:1', 'house', ANN),
      // What is fitted into a building is its owner's; what came with it is in its worth.
      thing('bed:1', 'bed', undefined, { area: 'house:1' }),
      thing('fireplace:1', 'fireplace', undefined, { area: 'house:1' }),
      // A piece of another's, brought into it.
      thing('chair:1', 'chair', BO, { area: 'house:1' }),
      thing('smithy:1', 'smithy', BO, { site: { brought: [], done: 3 } }),
      // Given up: neither it nor the bed in it is anyone's.
      thing('house:2', 'house', BO, { idleFor: UNUSED.building.ms }),
      thing('bed:2', 'bed', undefined, { area: 'house:2' }),
      thing('workbench:1', 'workbench', CY, { state: { wear: 20 } }),
    ],
    world: {
      stores: [{ store: 'chest', character: ANN, items: [{ kind: 'wood', count: 7 }, { kind: 'bread', count: 2 }] }],
      debts: [
        { number: 1, owes: party(BO), owed: party(ANN), what: 'coins', count: 9, left: 4, by: 3, made: 1, offer: 'o:1', state: 'outstanding' },
        { number: 2, owes: party(BO), owed: party(ANN), what: 'coins', count: 9, left: 9, by: 3, made: 1, offer: 'o:2', state: 'unpaid' },
        { number: 3, owes: party(BO), owed: party(ANN), what: 'wood', count: 9, left: 9, by: 3, made: 1, offer: 'o:3', state: 'outstanding' },
      ],
    },
  });

test("a character's own is their coins, what they built, its furniture, the tools on their belt and what they are owed, each for the part that is not worn away; goods are noted and count for nothing", () => {
  const { game } = town();
  const held = [{ character: ANN, coins: 10 }, { character: BO, coins: 1 }, { character: CY, coins: 2 }];
  const characters = [{ _id: ANN }, { _id: BO }, { _id: CY, belt: [{ kind: 'mallet', count: 1 }], gone: { chapter: 5 } }];
  const count = (chapter: number) => netWorth(worthNow(game.world), held, characters, new Set([ANN, BO]), chapter);
  const none = { coins: 0, buildings: 0, furniture: 0, tools: 0, owed: 0, owes: 0, stored: {} };
  // 10 + 80.8 + 14.8 + half of 14.2 + 4.
  const [ann, cy, bo] = [
    { ...none, character: ANN, total: 116.7, coins: 10, buildings: 80.8, furniture: 14.8, tools: 7.1, owed: 4, stored: { wood: 10, bread: 2 } },
    { ...none, character: CY, total: 20.6, coins: 2, buildings: 14.6, tools: 4 },
    { ...none, character: BO, total: 1.9, coins: 1, furniture: 4.9, owes: 4 },
  ];
  expect(count(6)).toEqual({ town: 139.2, people: [ann, cy, bo] });
  // Who died in the winter of this chapter is written down, and not in the town's.
  expect(count(5)).toEqual({ town: 118.6, people: [ann, { ...cy, gone: true }, bo] });
});

test('each building, piece of furniture and tool that is anyone\'s has a worth', () => {
  expect(Object.keys(WORTHS.buildings).sort()).toEqual(Object.keys(BUILDS).filter((kind) => kind !== 'fire pit').sort());
  expect(Object.keys(WORTHS.furniture).sort()).toEqual(Object.keys(FITTINGS).filter((kind) => FITTINGS[kind].goes).sort());
  expect(Object.keys(WORTHS.tools).sort()).toEqual(Object.keys(TOOLS).sort());
});
