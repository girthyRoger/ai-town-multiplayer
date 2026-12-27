// The character sprite sheets (data/spritesheets, written by npm run art or art:characters from
// data/art/manifest.json): every look has every animation the page plays, the sleep pose included
// (town-4rn.8), and no two frames overlap.
import { data as f1 } from '../../data/spritesheets/f1';
import { data as f2 } from '../../data/spritesheets/f2';
import { data as f3 } from '../../data/spritesheets/f3';
import { data as f4 } from '../../data/spritesheets/f4';
import { data as f5 } from '../../data/spritesheets/f5';
import { data as f6 } from '../../data/spritesheets/f6';
import { data as f7 } from '../../data/spritesheets/f7';
import { data as f8 } from '../../data/spritesheets/f8';

const sheets = [f1, f2, f3, f4, f5, f6, f7, f8];

const DIRECTIONS = ['down', 'up', 'right', 'left'];

describe('character sheets', () => {
  test('every look has every animation the page plays', () => {
    for (const sheet of sheets) {
      const { animations, frames } = sheet;
      for (const d of DIRECTIONS) {
        for (const name of [d, ...['idle', 'dead', 'carry', 'carrywalk', 'lift', 'hoe', 'sickle', 'water', 'pickaxe'].map((k) => `${k}_${d}`)]) expect(animations?.[name]?.length).toBeGreaterThan(0);
      }
      expect(animations?.sleep).toEqual(['sleep0', 'sleep1']);
      // Each animation's frames exist, and each frame has its own place on the sheet.
      for (const list of Object.values(animations ?? {})) for (const f of list) expect(frames[f]).toBeDefined();
      const places = Object.values(frames).map((f) => `${f.frame.x},${f.frame.y}`);
      expect(new Set(places).size).toBe(places.length);
    }
  });
});
