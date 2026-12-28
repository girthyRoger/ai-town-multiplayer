// The days of the playtest report (playtestDays.ts, playtestReport.ts) and what they are called.
import { NO_CHAPTER, dayCalled, dayOf, loadChapter } from './aiTown/chapter';
import { DAY_MS } from './aiTown/clock';
import { townDays } from './playtestDays';

const ended = (at: number, day: number) => ({ at, kind: 'dayEnded', data: { kind: 'dayEnded', day, next: day + 1, coins: [] } });

test('a day is called by the chapter that players are told it of, wherever on the clock that began (the end-to-end run, F-5)', () => {
  // It began on the town's third day, so what the log calls 3 is their day 1.
  const chapter = loadChapter({ id: 1, firstDay: 3, days: 2 });
  const days = townDays([ended(10, 2), ended(20, 3), ended(30, 4)], 0, 40);
  expect(days.map(({ day }) => [day, dayCalled(chapter, day)])).toEqual([[2, 'town day 2'], [3, 'day 1'], [4, 'day 2'], [5, 'town day 5']]);
  expect(dayCalled(NO_CHAPTER, 3)).toBe('town day 3');
  // As the standing that they are told has it.
  if (chapter.state !== 'running') throw new Error('It runs');
  for (const day of [3, 4]) expect(dayCalled(chapter, day)).toBe(`day ${dayOf(chapter, { time: (day - 1) * DAY_MS }).day}`);
});
