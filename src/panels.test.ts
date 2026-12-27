import { BUILDING_SITE, BUILDS } from '../convex/aiTown/builds';
import { mapNow } from '../convex/aiTown/mapNow';
import { oldTown } from '../convex/aiTown/oldTown.forTests';
import { Placed, placedId } from '../convex/aiTown/placed';
import { PANELS, boxOf, panelAt, panelOf, withPanel } from './panels';

// The old town, which has one of each.
const { things = [], tileDim: T } = oldTown();

test('each thing of the map with a panel opens its own from wherever it is drawn', () => {
  const opened = new Set<string>();
  for (const area of [undefined, 'bakery']) {
    for (const thing of withPanel(things, area)) {
      const { x, y, w, h } = boxOf(thing, T);
      for (const at of [{ x, y }, { x: x + w - 1, y: y + h - 1 }]) expect(panelAt(things, area, at, T)).toBe(thing);
      opened.add(thing.kind);
    }
  }
  // Workbenches, sites and buildings are only ever put up by players.
  const { workbench: _, [BUILDING_SITE]: __, ...ofTheMap } = PANELS;
  expect([...opened].sort()).toEqual(Object.keys(ofTheMap).filter((kind) => ofTheMap[kind].shows !== 'building').sort());
});

test('what is in a room opens there only', () => {
  const chest = boxOf(things.find((t) => t.kind === 'chest')!, T);
  expect(panelAt(things, undefined, chest, T)).toBeUndefined();
});

// What players put up (town-beo): several of a kind, and a building site that becomes a building.
const put = (kind: string, x: number, y: number, over: Partial<Placed> = {}): [string, Placed] => [placedId(kind, x, y), { id: placedId(kind, x, y), kind, x, y, idleFor: 0, ...over }];
const BRAM = { character: 'character:bram', name: 'Bram' };
const joined = (...placed: Array<[string, Placed]>) => mapNow(oldTown(), new Map(placed), new Map()).things ?? [];

test('of several of a kind each opens its own', () => {
  const town = joined(put('fire pit', 30, 20), put('fire pit', 34, 20), put('workbench', 38, 20), put('workbench', 42, 20));
  for (const id of ['fire-pit:30,20', 'fire-pit:34,20', 'workbench:38,20', 'workbench:42,20']) {
    const { x, y } = boxOf(town.find((t) => t.id === id)!, T);
    expect(panelAt(town, undefined, { x, y }, T)?.id).toBe(id);
  }
});

test('a building opens its panel from any of its cells, and as a site by the same id', () => {
  const site = { brought: [], done: 0 };
  for (const kind of Object.keys(BUILDS).filter((k) => BUILDS[k].classId)) {
    const [w, h] = BUILDS[kind].size;
    for (const over of [{ owner: BRAM, site }, { owner: BRAM }, {}]) {
      const town = joined(put(kind, 30, 20, over));
      for (const at of [{ x: 30 * T, y: 20 * T }, { x: (30 + w) * T - 1, y: (20 + h) * T - 1 }]) {
        const thing = panelAt(town, undefined, at, T);
        expect(thing).toMatchObject({ id: placedId(kind, 30, 20), kind: over.site ? BUILDING_SITE : kind });
        expect(panelOf(thing!.kind)?.shows).toBe(over.site ? 'site' : 'building');
      }
    }
  }
});

test('whatever can be built has a panel, so that one that is open on its site is still one when it stands', () => {
  expect(Object.keys(BUILDS).filter((kind) => !panelOf(kind))).toEqual([]);
});
