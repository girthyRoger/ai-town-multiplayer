import { oldTown } from '../convex/aiTown/oldTown.forTests';
import { PANELS, boxOf, panelAt, withPanel } from './panels';

// The old town, which has one of each.
const { things = [], tileDim: T } = oldTown();

test('each thing with a panel is on the map, and opens its own from wherever it is drawn', () => {
  const opened = new Set<string>();
  for (const area of [undefined, 'bakery']) {
    for (const thing of withPanel(things, area)) {
      const { x, y, w, h } = boxOf(thing, T);
      for (const at of [{ x, y }, { x: x + w - 1, y: y + h - 1 }]) expect(panelAt(things, area, at, T)).toBe(thing.kind);
      opened.add(thing.kind);
    }
  }
  expect([...opened].sort()).toEqual(Object.keys(PANELS).sort());
});

test('what is in a room opens there only', () => {
  const chest = boxOf(things.find((t) => t.kind === 'chest')!, T);
  expect(panelAt(things, undefined, chest, T)).toBeUndefined();
});
