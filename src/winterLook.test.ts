import manifest from '../data/art/manifest.json';
import { WINTER_PICTURES, WINTER_SHEETS, inWinter, winterPicture } from './winterLook';

// One that is missing here is never drawn, and one that is missing there leaves a hole in the town: neither shows until a winter comes.
const { winter, groups, sheets, ui, sources, composites } = manifest as unknown as {
  winter: { sources: Record<string, string>; composites: Record<string, { w: number; h: number }>; groups: Record<string, { src: string }>; sheets: Record<string, Array<{ src?: string }>>; ui: Record<string, { src: string; w: number; h: number }> };
  groups: Array<{ name: string }>;
  sheets: Record<string, { frames: unknown[] }>;
  ui: { images: Record<string, { w: number; h: number }> };
  sources: Record<string, string>;
  composites: Record<string, unknown>;
};

test('the page draws just the winter pictures and sheets that the art build makes', () => {
  expect(Object.keys(winter.ui).sort()).toEqual([...WINTER_PICTURES].sort());
  expect(Object.keys(winter.sheets).map((name) => `${name}.json`)).toEqual([...WINTER_SHEETS]);
});

test("each takes the place of one that is there, and is as big, so nothing in the town moves as the winter comes", () => {
  for (const [name, { w, h }] of Object.entries(winter.ui)) expect({ name, w, h }).toEqual({ name, w: ui.images[name]?.w, h: ui.images[name]?.h });
  expect(Object.keys(winter.groups).filter((name) => !groups.some((g) => g.name === name))).toEqual([]);
  for (const [name, frames] of Object.entries(winter.sheets)) expect({ name, frames: frames.length }).toEqual({ name, frames: sheets[name].frames.length });
});

test('each is taken from a sheet that the manifest names', () => {
  const known = new Set([sources, composites, winter.sources, winter.composites].flatMap((of) => Object.keys(of)));
  const taken = [...Object.values(winter.groups), ...Object.values(winter.sheets).flat(), ...Object.values(winter.ui)].map(({ src }) => src);
  expect(taken.filter((src) => src !== undefined && !known.has(src))).toEqual([]);
});

test('a picture with none for the winter stays as it is', () => {
  expect([winterPicture('house', true), winterPicture('house', false), winterPicture('lean-to', true)]).toEqual(['house-winter', 'house', 'lean-to']);
  expect(inWinter('/ai-town/assets/tiny/tileset.png')).toBe('/ai-town/assets/tiny/tileset-winter.png');
});
