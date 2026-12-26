import type { ThingDef } from '../convex/aiTown/things';
import * as map from '../data/town-map.js';
import { PANELS, boxOf, panelAt, withPanel } from './panels';

const things = map.things as unknown as ThingDef[];
const T = map.tiledim as number;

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
