import { FEELINGS, FeelingKind, feelingView } from '../convex/aiTown/mood';
import { FEELING_LABELS, feelingAboutThem, feelingMark } from './feelings';

test('the page speaks of a feeling as someone else\'s, for every kind there is', () => {
  expect(feelingAboutThem(feelingView({ kind: 'malnourished' }))).toBe('Malnourished: lowers their mood a lot, while they are starving.');
  for (const kind of Object.keys(FEELINGS) as FeelingKind[]) {
    expect(feelingAboutThem(feelingView({ kind }))).not.toMatch(/\byou/i);
  }
});

test('on the sheet a feeling is a word or two and its marks: two when it moves their mood a lot (town-3fb.11)', () => {
  expect(FEELING_LABELS.sleptOnGround).toBe('Slept on ground');
  expect(['sleptOnGround', 'lonely', 'ateBread'].map((kind) => feelingMark(kind as keyof typeof FEELING_LABELS))).toEqual([
    { sign: 'minus', times: 2 },
    { sign: 'minus', times: 1 },
    { sign: 'plus', times: 1 },
  ]);
});
