// The art build's resize step (town-ryd.7: the loaf on the bakery's sign), on made-up pixels.
import { createImage, crop, shrink } from './png.mjs';

const image = (rows: string[], colours: Record<string, number[]>) => {
  const img = createImage(rows[0].length, rows.length);
  rows.forEach((row, y) => [...row].forEach((ch, x) => img.data.set(colours[ch], (y * img.width + x) * 4)));
  return img;
};
const pixels = (img: { width: number; height: number; data: Uint8Array }) =>
  Array.from({ length: img.width * img.height }, (_, i) => [...img.data.subarray(i * 4, i * 4 + 4)]);
const R = [200, 0, 0, 255];
const G = [0, 200, 0, 255];
const none = [0, 0, 0, 0];

test('shrink averages each box, keeps to the image\'s own colours, and cuts alpha at half', () => {
  // Boxes: three red and a green (red); one of four covered (empty); half covered (kept); all green.
  const src = image(['RRR.', 'RG..', 'G.GG', 'G.GG'], { R, G, '.': none });
  expect(pixels(shrink(src, 2, 2))).toEqual([R, none, G, G]);
});

test('shrink takes shares of pixels when the sizes do not divide, as 14 to 11 for the loaf', () => {
  const plain = shrink(image(Array(14).fill('R'.repeat(14)), { R }), 11, 11);
  expect(pixels(plain)).toEqual(Array(121).fill(R));
  // 3 to 2: each box is one and a half pixels wide, so the outer pixel outweighs the shared one.
  expect(pixels(shrink(image(['RG.'], { R, G, '.': none }), 2, 1))).toEqual([R, none]);
  expect(pixels(crop(image(['RG.'], { R, G, '.': none }), 1, 0, 2, 1))).toEqual([G, none]);
});
