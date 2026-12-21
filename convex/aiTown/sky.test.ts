// The light over the town through the day (src/sky.ts, town-4rn.11).
import { DAY_MS, timeOfDay } from './clock';
import { SKY, skyLight, toRgb } from '../../src/sky';

const MIN = 60_000;
const at = (minutes: number) => skyLight(timeOfDay({ time: minutes * MIN }));
const brightness = (c: number) => toRgb(c).reduce((a, b) => a + b, 0);

describe('the light over the town', () => {
  test('full day changes nothing; the night is blue and darker, but not black', () => {
    expect(at(10)).toBe(0xffffff); // morning
    expect(at(20)).toBe(0xffffff); // afternoon
    const night = at(50);
    const [r, g, b] = toRgb(night);
    expect(b).toBeGreaterThan(r);
    expect(brightness(night)).toBeLessThan(brightness(0xffffff) * 0.6);
    expect(Math.min(r, g, b)).toBeGreaterThan(60);
  });

  test('dusk starts in the evening, before the clock says night, and dawn runs into the morning', () => {
    expect(brightness(at(39))).toBeLessThan(brightness(0xffffff)); // late evening
    expect(brightness(at(39))).toBeGreaterThan(brightness(at(41))); // still falling as night starts
    expect(brightness(at(1))).toBeLessThan(brightness(0xffffff)); // first minute of the morning
    expect(brightness(at(59.5))).toBeGreaterThan(brightness(at(50))); // lifting before the morning
  });

  test('it never jumps: a second of game time changes each colour part by very little, all day and across midnight', () => {
    let before = toRgb(at(0));
    for (let ms = 1000; ms <= DAY_MS + 2000; ms += 1000) {
      const now = toRgb(skyLight(timeOfDay({ time: ms })));
      for (let i = 0; i < 3; i++) expect(Math.abs(now[i] - before[i])).toBeLessThanOrEqual(3);
      before = now;
    }
  });

  test('every entry of the table is shown at its own moment', () => {
    expect(at(0)).toBe(SKY[0].light);
    expect(at(40)).toBe(SKY.find((k) => k.phase === 'night' && k.at === 0)!.light);
  });
});
