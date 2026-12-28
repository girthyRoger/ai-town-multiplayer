import merchantSheet from '../data/animations/tiny-merchant.json';
import horseSheet from '../data/animations/tiny-merchant-horse.json';
import { FLUTE_OUT } from '../convex/aiTown/merchant';
import { drawnVisit, follow, layersOf, standsBehind } from './merchant';

const way = [[0, 5], [1, 5], [2, 5], [3, 5], [3, 4], [3, 3], [2, 3], [1, 3]];
const flute = { left: 9e6, seed: 1 };

test('they are drawn a little behind the server, in even steps, and never past where they are', () => {
  let shown = follow(undefined, 2, 0);
  expect(shown).toBe(2);
  const steps = [];
  for (let s = 1; s <= 10; s++) {
    for (let f = 0; f < 60; f++) {
      const next = follow(shown, 2 + s * 0.75, 1000 / 60);
      expect(next).toBeLessThanOrEqual(2 + s * 0.75);
      if (s > 4) steps.push(next - shown);
      shown = next;
    }
  }
  expect(Math.min(...steps)).toBeGreaterThan(0);
  expect(Math.max(...steps)).toBeLessThan((2 * 0.75) / 60);
  // The page was in the background, or they set off on another visit.
  expect([follow(2, 30, 16), follow(30, 1, 16)]).toEqual([30, 1]);
});

test('each turns as it comes to the turn, with the rope between them only in a line across, and every way of being drawn is in the sheets', () => {
  const seen = new Set<string>();
  for (let walked = 0; walked <= 7; walked += 0.25) {
    const { merchant, horse, rope } = drawnVisit({ state: 'coming', way, flute }, walked);
    seen.add(merchant.animation).add(horse.animation);
    expect(merchant.animation in merchantSheet.animations && horse.animation in horseSheet.animations).toBe(true);
    if (rope) expect(merchant.y).toBe(horse.y);
  }
  expect([...seen].sort()).toEqual(['walk_left', 'walk_right', 'walk_up']);
  expect(drawnVisit({ state: 'coming', way, flute }, 4)).toMatchObject({ merchant: { animation: 'walk_up' }, horse: { animation: 'walk_right' }, rope: false });
});

test('where they stand the merchant looks out, and sits down to play, with notes only while the flute is heard', () => {
  const at = (more: object) => drawnVisit({ state: 'selling', way, flute: { ...flute, ...more } }, 7);
  expect(at({})).toMatchObject({ merchant: { x: 1, y: 3, animation: 'idle_down' }, horse: { x: 2.5, y: 3, animation: 'idle_left' }, notes: false, rope: false });
  expect(at({ playing: true, left: FLUTE_OUT / 2 })).toMatchObject({ merchant: { animation: 'sit' }, notes: false });
  expect(at({ playing: true, left: FLUTE_OUT * 2 })).toMatchObject({ merchant: { animation: 'play' }, notes: true });
  // The last steps are walked first.
  expect(drawnVisit({ state: 'selling', way, flute }, 6.5).merchant.animation).toBe('walk_left');
});

test('someone behind them is drawn before them', () => {
  expect([[1, 2], [1, 4], [4, 2], [1, 0]].map(([x, y]) => standsBehind({ x: 1, y: 3 }, { x, y }))).toEqual([true, false, false, false]);
});

test('the rope is drawn with the merchant while both are in the town, also with someone behind only one of the two', () => {
  const across = drawnVisit({ state: 'coming', way: [[0, 5], [1, 5], [2, 5], [3, 5], [4, 5], [5, 5]], flute }, 4);
  const layers = (...people: Array<{ x: number; y: number }>) => layersOf(across, 64, people);
  expect(layers()).toEqual({ merchant: 'under', horse: 'under', rope: 'under' });
  expect(layers({ x: 5, y: 4 })).toEqual({ merchant: 'over', horse: 'under', rope: 'over' });
  expect(layers({ x: 1, y: 4 })).toEqual({ merchant: 'under', horse: 'over', rope: 'under' });
  // The merchant has left the town, and then the horse has.
  expect([layersOf(across, 3, []), layersOf(across, 1, [])]).toEqual([{ horse: 'under' }, {}]);
});
