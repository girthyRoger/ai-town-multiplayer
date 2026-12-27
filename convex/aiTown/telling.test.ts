// The words for where something is, and for what is one's own (epic town-zy8).
import { GROUND_CONTRACT } from '../contract';
import { RELEASED_CONTRACT } from './busySpot.forTests';
import { Soil, ownFieldText, partsByCells } from './fields';
import { mapNow } from './mapNow';
import { BRAM, LOTS, ROSA, map, standing } from './placedTown.forTests';
import { addPlaced } from './placed';
import { propertyOf, propertyWhere } from './property';
import { plotIn } from './soil.forTests';
import { kindName, tooFar, whereTold } from './telling';

const bram = { human: BRAM.character };
const told = (world: Parameters<typeof propertyOf>[0], who = bram) =>
  propertyOf(world, who, mapNow(map, world.placed, new Map()).places ?? []).map((p) => `${p.what}: ${propertyWhere(p)}`);

test('where something is: by its cells, and to an older CLI as ever', () => {
  const bush = { cells: [[30, 16], [31, 16]], distance: 8.2, direction: 'north-west' as const, near: { name: 'the copse' } };
  expect(whereTold(GROUND_CONTRACT, bush)).toBe('at 16: 30-31');
  expect(whereTold(GROUND_CONTRACT, { ...bush, cells: [[30, 16]] })).toBe('at (30, 16)');
  expect(whereTold(RELEASED_CONTRACT, bush)).toBe('8 cells north-west, by the copse');
  expect(tooFar(GROUND_CONTRACT, { x: 39, y: 21 }, 'Bram', { x: 41, y: 21 }, 'trade')).toBe('Bram is at (41, 21), 2 cells away: too far to trade.');
  expect(tooFar(RELEASED_CONTRACT, { x: 39, y: 21 }, 'Bram', { x: 41, y: 21 }, 'trade')).toBe('Bram is 2 cells east: too far away to trade.');
  expect([GROUND_CONTRACT, RELEASED_CONTRACT].map((contract) => kindName(contract, 'fire pit'))).toEqual(['campfire', 'fire pit']);
});

test("what grows where in one's own field: the crop is always named, with who watered it", () => {
  const by = { character: ROSA.character, name: ROSA.name };
  const [grows] = [plotIn(5, 5, 'growing', 'wheat', BRAM.character)];
  const field = {
    id: '5,5',
    plots: [grows, plotIn(6, 5, 'growing', 'wheat', BRAM.character), plotIn(7, 5, 'in flower', 'potato', BRAM.character), plotIn(8, 5, 'bare', 'wheat', BRAM.character), plotIn(9, 5, 'sown', 'pumpkin', BRAM.character)],
  };
  if (grows.cell.is === 'growing') grows.cell.by = by;
  expect(partsByCells(field, bram)).toEqual([
    { text: 'bare soil', cells: [[8, 5]] },
    { text: 'growing wheat, watered by Rosa', cells: [[5, 5]] },
    { text: 'growing wheat', cells: [[6, 5]] },
    { text: 'potatoes in flower', cells: [[7, 5]] },
    { text: 'pumpkins waiting for water', cells: [[9, 5]] },
  ]);
  expect(ownFieldText(field)).toMatch(/^5 cells\./);
});

test("one's own property is one's fields and what one put up, by its cells, or by the building it is in (town-zy8.1)", () => {
  const [a, b, c] = LOTS;
  const placed = standing({ kind: 'smithy', ...a }, { kind: 'bakery', ...b, site: { brought: [], done: 0 } }, { kind: 'workbench', ...c }, { kind: 'workbench', x: c.x + 2, y: c.y, owner: ROSA });
  const [smithy] = placed.keys();
  addPlaced({ placed }, { kind: 'chest', x: 1, y: 1, area: smithy, owner: BRAM });
  addPlaced({ placed }, { kind: 'fire pit', x: c.x + 4, y: c.y });
  const soil = Soil.of([plotIn(3, 40, 'bare', 'wheat', BRAM.character), plotIn(9, 40, 'bare', 'wheat', ROSA.character)]);
  const box = ({ x, y }: { x: number; y: number }) => `${y}-${y + 5}: ${x}-${x + 4}`;
  expect(told({ soil, placed })).toEqual([
    'your field: (3, 40)',
    `your smithy: ${box(a)}`,
    `your building site (a bakery): ${box(b)}`,
    `your workbench: (${c.x}, ${c.y})`,
    "your chest: inside Bram's smithy",
  ]);
  expect(told({ soil, placed }, { human: ROSA.character })).toEqual(['your field: (9, 40)', `your workbench: (${c.x + 2}, ${c.y})`]);
  expect(told({ soil, placed }, { human: 'character:nobody' })).toEqual([]);
});
