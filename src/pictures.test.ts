import { BOOKS } from '../convex/aiTown/books';
import { BUILDS } from '../convex/aiTown/builds';
import { FIRES } from '../convex/aiTown/fires';
import { FITTINGS } from '../convex/aiTown/fittings';
import { CROPS } from '../convex/aiTown/soil';
import { GUTTED_FISH, RAW_FISH, STACK_KINDS } from '../convex/aiTown/stacks';
import { TOOLS } from '../convex/aiTown/tools';
import manifest from '../data/art/manifest.json';
import { PUBLIC_HOUSE_ID } from '../convex/aiTown/publicHouse';
import { FURNITURE } from '../convex/aiTown/furniture';
import { BuildingStage, CHAIRS, CROP_PICTURES, FIRE_PICTURES, LIGHTS, THING_PICTURES, buildingPicture, goodsPicture, goodsSize, onTable, thingPicture } from './pictures';

// A picture that is missing shows as a plain marker, or as nothing: easy to overlook on a running page.
// Of our own, the size is in the file's name.
const own = Object.entries(manifest.ui.own).map(([name, file]) => [name, /-(\d+)x(\d+)\.png$/.exec(file)!.slice(1).map(Number)] as const);
const images: Record<string, { w: number; h: number }> = { ...Object.fromEntries(own.map(([name, [w, h]]) => [name, { w, h }])), ...manifest.ui.images };
const names = new Set(Object.keys(images));

test('all goods have a picture, and those that spoil a stale one', () => {
  const wanted = Object.entries(STACK_KINDS).flatMap(([kind, { keepsMs }]) => [goodsPicture(kind), ...(keepsMs === undefined ? [] : [goodsPicture(kind, true)])]);
  expect(wanted.filter((name) => !names.has(name))).toEqual([]);
});

test("raw fish is in the owner's pink, and gutted fish as the pack has it, blue (town-b4k.18)", () => {
  const { [goodsPicture(RAW_FISH)]: raw, [goodsPicture(GUTTED_FISH)]: gutted }: Record<string, { src: string; swap?: unknown }> = manifest.ui.images;
  expect([raw.src, gutted.src]).toEqual(['salmon', 'salmon']);
  expect([!!raw.swap, !!gutted.swap]).toEqual([true, false]);
});

test('all that can hang on a belt has a picture, of the size it is drawn in its socket', () => {
  for (const tool of Object.keys(TOOLS)) {
    const name = goodsPicture(tool);
    expect({ name, w: images[name]?.w, h: images[name]?.h }).toEqual({ name, ...goodsSize(tool) });
  }
});

test('what else players put up has its picture, of the size it is drawn', () => {
  for (const { name, w, h } of [...Object.values(THING_PICTURES), ...Object.values(CHAIRS)]) expect({ name, w: images[name]?.w, h: images[name]?.h }).toEqual({ name, w, h });
});

test('furniture is carried in a picture as large as it says, and a candle has as many frames as there are', () => {
  for (const kind of Object.keys(FURNITURE)) {
    const { w, h } = images[goodsPicture(kind)] ?? { w: 16, h: 16 };
    expect({ kind, w, h }).toEqual({ kind, ...goodsSize(kind) });
  }
  for (const { name, frames, w, h } of Object.values(LIGHTS)) expect({ name, w: images[name]?.w, h: images[name]?.h }).toEqual({ name, w: w * frames, h });
});

test('all with a fire has its picture out and burning, of the size it is drawn, and as many frames as there are', () => {
  expect([...Object.keys(FIRES), 'furnace', 'fireplace'].filter((kind) => !FIRE_PICTURES[kind])).toEqual([]);
  for (const { name, lit, frames, w, h } of Object.values(FIRE_PICTURES)) {
    for (const [picture, wide] of [[name, w], [lit, w * frames]] as const) expect({ picture, w: images[picture]?.w, h: images[picture]?.h }).toEqual({ picture, w: wide, h });
  }
});

test('all that is fitted into a building is drawn, as is the public building, run-down and mended', () => {
  expect(Object.keys(FITTINGS).filter((kind) => !THING_PICTURES[kind] && !FIRE_PICTURES[kind])).toEqual([]);
  for (const name of [PUBLIC_HOUSE_ID, `${PUBLIC_HOUSE_ID}-run-down`]) expect({ name, w: images[name]?.w, h: images[name]?.h }).toEqual({ name, w: 80, h: 96 });
});

test('a rock is rubble while its ore is gone', () => {
  const rock = { id: 'copper-rock:1,1', kind: 'copper rock' };
  expect(thingPicture(rock, new Map())?.name).toBe('copper-rock');
  expect(thingPicture(rock, new Map([[rock.id, { id: rock.id, minedFor: 5 }]]))?.name).toBe('mined-rock');
});

test('all crops have a picture of each of their stages', () => {
  for (const [kind, { stages }] of Object.entries(CROPS)) {
    const { name, shows } = CROP_PICTURES[kind];
    for (const { word } of stages) expect({ kind, word, drawn: shows[word]! < images[name].w / 16 }).toEqual({ kind, word, drawn: true });
  }
});

test('all books have a cover', () => {
  expect(Object.keys(BOOKS).filter((book) => !names.has(`book-${book}`))).toEqual([]);
});

test('all buildings have a picture of each stage, as big as their cells', () => {
  const stages: BuildingStage[] = ['marked', 'frame', 'walls', 'standing', 'overgrown'];
  for (const [kind, { size: [w, h], classId }] of Object.entries(BUILDS)) {
    if (!classId) continue;
    for (const stage of stages) {
      const name = buildingPicture(kind, stage);
      expect({ name, w: images[name]?.w, h: images[name]?.h }).toEqual({ name, w: w * 16, h: h * 16 });
    }
  }
});

test('each piece of food on a table is drawn on its top, in a row or two, the nearer over the further', () => {
  const { x, y, w } = THING_PICTURES.table;
  for (const count of [1, 5, 6, 10]) {
    const pieces = onTable([{ kind: 'bread', count: count - 1 }, { kind: 'pumpkin pie', count: 1, age: 5 }]);
    expect([pieces.length, pieces[count - 1].item]).toEqual([count, { kind: 'pumpkin pie', age: 5 }]);
    expect(new Set(pieces.map((p) => p.y)).size).toBe(count > 5 ? 2 : 1);
    for (const p of pieces) expect(p.x > x && p.x < x + w && p.y > y).toBe(true);
  }
});
