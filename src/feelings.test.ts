import { FEELINGS, FeelingKind, feelingView } from '../convex/aiTown/mood';
import { feelingAboutThem } from './feelings';

test('the page speaks of a feeling as someone else\'s, for every kind there is', () => {
  expect(feelingAboutThem(feelingView('malnourished'))).toBe('Malnourished: lowers their mood a lot, while they are starving.');
  for (const kind of Object.keys(FEELINGS) as FeelingKind[]) {
    expect(feelingAboutThem(feelingView(kind))).not.toMatch(/\byou/i);
  }
});
