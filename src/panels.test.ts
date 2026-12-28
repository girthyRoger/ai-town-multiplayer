import { BUILDING_SITE, BUILDS } from '../convex/aiTown/builds';
import { mapNow } from '../convex/aiTown/mapNow';
import { oldTown } from '../convex/aiTown/oldTown.forTests';
import { Placed, placedId } from '../convex/aiTown/placed';
import { FITTINGS, SAW_BENCH } from '../convex/aiTown/fittings';
import { FIRES } from '../convex/aiTown/fires';
import { finishPlaced } from '../convex/aiTown/placed';
import { map as newTown } from '../convex/aiTown/placedTown.forTests';
import { boxOf, followed, panelAt, panelOf, showing, titleOf, withPanel } from './panels';

// The old town, which has what the new one no longer has, and the new.
const { things = [], tileDim: T } = oldTown();
const AS_NEW = new Map();

test('each thing of the map with a panel opens its own from wherever it is drawn', () => {
  const opened = new Set<string>();
  for (const [town, areas] of [[things, [undefined, 'bakery']], [newTown.things!, [undefined, 'public-house']]] as const) {
    for (const area of areas) {
      for (const thing of withPanel(town, AS_NEW, area)) {
        const { x, y, w, h } = boxOf(thing, T);
        for (const at of [{ x, y }, { x: x + w - 1, y: y + h - 1 }]) expect(panelAt(town, AS_NEW, area, at, T)).toBe(thing);
        opened.add(thing.kind);
      }
    }
  }
  expect([...opened]).toEqual(expect.arrayContaining(['stand', 'board', 'fire pit', 'chest', 'bookshelf', 'oven', 'windmill', 'stove', 'counter']));
});

test('a rock opens a panel only while its ore is gone, and the town map on the wall none: there is nothing to say of them that is not to be seen', () => {
  for (const kind of ['copper rock', 'iron rock']) {
    const rock = newTown.things!.find((t) => t.kind === kind)!;
    const at = boxOf(rock, T);
    expect(panelAt(newTown.things!, AS_NEW, undefined, at, T)).toBeUndefined();
    expect(panelAt(newTown.things!, new Map([[rock.id, { id: rock.id, minedFor: 5 }]]), undefined, at, T)).toBe(rock);
  }
  const wallMap = newTown.things!.find((t) => t.kind === 'town map')!;
  expect(panelAt(newTown.things!, AS_NEW, wallMap.area, boxOf(wallMap, T), T)).toBeUndefined();
});

test('what is in a room opens there only', () => {
  const chest = boxOf(things.find((t) => t.kind === 'chest')!, T);
  expect(panelAt(things, AS_NEW, undefined, chest, T)).toBeUndefined();
});

// What players put up (town-beo): several of a kind, and a building site that becomes a building.
const put = (kind: string, x: number, y: number, over: Partial<Placed> = {}): [string, Placed] => [placedId(kind, x, y), { id: placedId(kind, x, y), kind, x, y, idleFor: 0, ...over }];
const BRAM = { character: 'character:bram', name: 'Bram' };
const joined = (...placed: Array<[string, Placed]>) => mapNow(oldTown(), new Map(placed), new Map()).things ?? [];

test('of several of a kind each opens its own', () => {
  const town = joined(put('fire pit', 30, 20), put('fire pit', 34, 20), put('workbench', 38, 20), put('workbench', 42, 20));
  for (const id of ['fire-pit:30,20', 'fire-pit:34,20', 'workbench:38,20', 'workbench:42,20']) {
    const { x, y } = boxOf(town.find((t) => t.id === id)!, T);
    expect(panelAt(town, AS_NEW, undefined, { x, y }, T)?.id).toBe(id);
  }
});

test('a building opens its panel from any of its cells, and as a site by the same id', () => {
  const site = { brought: [], done: 0 };
  for (const kind of Object.keys(BUILDS).filter((k) => BUILDS[k].classId)) {
    const [w, h] = BUILDS[kind].size;
    for (const over of [{ owner: BRAM, site }, { owner: BRAM }, {}]) {
      const town = joined(put(kind, 30, 20, over));
      for (const at of [{ x: 30 * T, y: 20 * T }, { x: (30 + w) * T - 1, y: (20 + h) * T - 1 }]) {
        const thing = panelAt(town, AS_NEW, undefined, at, T);
        expect(thing).toMatchObject({ id: placedId(kind, 30, 20), kind: over.site ? BUILDING_SITE : kind });
        expect(panelOf(thing!.kind)?.shows).toContain(over.site ? 'materials' : 'abandoned');
      }
    }
  }
});

test('whatever can be built or fitted, or has a fire, has a panel, so that one that is open on its site is still one when it stands', () => {
  expect([BUILDS, FITTINGS, FIRES].flatMap((table) => Object.keys(table)).filter((kind) => !panelOf(kind))).toEqual([]);
});

test('what stands under the roof of a sawmill opens its own, and the sawmill opens around it', () => {
  const placed = new Map([put('sawmill', 30, 20, { owner: BRAM, site: { brought: [], done: 0 } })]);
  finishPlaced({ placed }, 'sawmill:30,20');
  const town = mapNow(oldTown(), placed, new Map()).things!;
  const bench = town.find((t) => t.kind === SAW_BENCH)!;
  const { x, y, w, h } = boxOf(bench, T);
  expect(panelAt(town, AS_NEW, undefined, { x: x + w / 2, y: y + h / 2 }, T)).toBe(bench);
  expect(panelAt(town, AS_NEW, undefined, { x: 30 * T, y: 20 * T }, T)?.kind).toBe('sawmill');
});

test('a panel is headed with what it is of: a site with what it is to be, and a building with which of its owner\'s it is, who is named under it', () => {
  const site = { brought: [], done: 0 };
  const placed = new Map([
    put('house', 30, 20, { owner: BRAM, site }), put('smithy', 38, 20, { owner: BRAM }), put('smithy', 46, 20, { owner: BRAM, nth: 2 }), put('mill', 30, 30, { nth: 2 }), put('fire pit', 40, 30, { site }), put('workbench', 44, 30, { owner: BRAM }),
  ]);
  const town = mapNow(oldTown(), placed, new Map());
  const titles = [...placed.keys()].map((id) => titleOf(town.things!.find((t) => t.id === id)!, placed, town.places!));
  expect(titles).toEqual(['House', 'Smithy', 'Second smithy', 'Mill', 'Campfire', 'Workbench']);
});

test('the page takes the stairs with the character whose sheet is open, and stays as it is when they go anywhere else', () => {
  const [below, above] = ['smithy:1,1', 'smithy:1,1:upstairs'];
  expect([followed(below, below, above), followed(above, above, below)]).toEqual([above, below]);
  // They leave the building; the page shows the other floor, or the town; they stay where they are.
  expect([followed(below, below, undefined), followed(above, below, above), followed(undefined, below, above), followed(below, below, below)]).toEqual([undefined, undefined, undefined, undefined]);
});

test('the building\'s own card stays open on both of its floors, and that of a thing in it goes with its floor', () => {
  const [below, above] = ['smithy:1,1', 'smithy:1,1:upstairs'];
  const card = (id: string) => ({ kind: 'thing' as const, id });
  expect(showing({ room: below, card: card(below) }, { room: above })).toEqual({ room: above, card: card(below) });
  expect(showing({ room: below, card: card('counter:9,9') }, { room: above })).toEqual({ room: above, card: undefined });
});
