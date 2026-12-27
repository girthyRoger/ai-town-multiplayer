import { BOOKS } from '../convex/aiTown/books';
import { BUILDS } from '../convex/aiTown/builds';
import { CROPS } from '../convex/aiTown/soil';
import { STACK_KINDS } from '../convex/aiTown/stacks';
import { TOOLS } from '../convex/aiTown/tools';
import manifest from '../data/art/manifest.json';
import { BuildingStage, CROP_PICTURES, THING_PICTURES, buildingPicture, goodsPicture, goodsSize } from './pictures';

// A picture that is missing shows as a plain marker, or as nothing: easy to overlook on a running page.
const images: Record<string, { w: number; h: number }> = manifest.ui.images;
const names = new Set([...Object.keys(images), ...Object.keys(manifest.ui.own)]);

test('all goods have a picture, and those that spoil a stale one', () => {
  const wanted = Object.entries(STACK_KINDS).flatMap(([kind, { keepsMs }]) => [goodsPicture(kind), ...(keepsMs === undefined ? [] : [goodsPicture(kind, true)])]);
  expect(wanted.filter((name) => !names.has(name))).toEqual([]);
});

test('all that can hang on a belt has a picture, of the size it is drawn in its socket', () => {
  for (const tool of Object.keys(TOOLS)) {
    const name = goodsPicture(tool);
    expect({ name, w: images[name]?.w, h: images[name]?.h }).toEqual({ name, ...goodsSize(tool) });
  }
});

test('what else players put up has its picture, of the size it is drawn', () => {
  for (const { name, w, h } of Object.values(THING_PICTURES)) expect({ name, w: images[name]?.w, h: images[name]?.h }).toEqual({ name, w, h });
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
