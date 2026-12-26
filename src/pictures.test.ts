import { readFileSync } from 'fs';
import { BOOKS } from '../convex/aiTown/books';
import { CROPS } from '../convex/aiTown/soil';
import { STACK_KINDS } from '../convex/aiTown/stacks';
import { CROP_PICTURES, goodsPicture } from './pictures';

// A picture that is missing shows as a plain marker, or as nothing: easy to overlook on a running page.
const { images } = (JSON.parse(readFileSync('data/art/manifest.json', 'utf8')) as { ui: { images: Record<string, { w: number }> } }).ui;

test('all goods have a picture, and those that spoil a stale one', () => {
  const wanted = Object.entries(STACK_KINDS).flatMap(([kind, { keepsMs }]) => [goodsPicture(kind), ...(keepsMs === undefined ? [] : [goodsPicture(kind, true)])]);
  expect(wanted.filter((name) => !images[name])).toEqual([]);
});

test('all crops have a picture of each of their stages', () => {
  for (const [kind, { stages }] of Object.entries(CROPS)) {
    const { name, shows } = CROP_PICTURES[kind];
    for (const { word } of stages) expect({ kind, word, drawn: shows[word]! < images[name].w / 16 }).toEqual({ kind, word, drawn: true });
  }
});

test('all books have a cover', () => {
  expect(Object.keys(BOOKS).filter((book) => !images[`book-${book}`])).toEqual([]);
});
