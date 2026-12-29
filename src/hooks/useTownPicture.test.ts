// What the page takes for a town that can't be seen (town-4ju).
import { isNowhere } from './useTownPicture';

test('a view with no zoom or no place is nowhere, and one far off or zoomed far out is not', () => {
  const at = (x: number, zoom: number) => isNowhere({ x, y: 0, scale: { x: zoom, y: zoom } });
  expect([at(0, 0), at(NaN, 1), at(0, NaN), at(Infinity, 1)]).toEqual([true, true, true, true]);
  expect([at(0, 1), at(-90_000, 0.001)]).toEqual([false, false]);
});
