// How the page plays the town: from steps that the engine saves unevenly, a little behind.
import { HistoricalTimeManager } from './useHistoricalTime';
import { Replay } from './useReplay';

/** Plays steps that take `lengths` ms and reach the page as they end, 60 frames a second. Each frame: the time played, and the step shown. */
function play(lengths: number[]) {
  const [clock, replay] = [new HistoricalTimeManager(), new Replay()];
  const frames: Array<{ time: number; step: { from: number; until: number } }> = [];
  let [now, from] = [1_000_000, 1_000_000];
  for (const length of lengths) {
    const until = from + length;
    for (; now < until; now += 1000 / 60) {
      const time = clock.historicalServerTime(now);
      if (time !== undefined) frames.push({ time, step: replay.at(time) as any });
    }
    clock.receive({ lastStepTs: from, currentTime: until } as any);
    replay.receive(until, { from, until } as any);
    from = until;
  }
  return frames;
}

test('saves up to four seconds apart, as on a busy server, neither stop nor jump a walk once it has begun', () => {
  const quiet = Array<number>(20).fill(1200);
  const frames = play([...quiet, 3000, 2900, 1900, 4000, 1300, 2700, 3000, 2100, 3100, ...quiet]).slice(1200);
  const moved = frames.slice(1).map(({ time }, i) => time - frames[i].time);
  expect(Math.min(...moved)).toBeGreaterThan(10);
  expect(Math.max(...moved)).toBeLessThan(25);
});

test('what is shown is of the step that the walk is in, and never of a later one', () => {
  for (const { time, step } of play([1200, 1200, 5000, 1200, 9000, 1200, 1200, 1200])) {
    expect(time).toBeGreaterThanOrEqual(step.from);
    expect(time).toBeLessThanOrEqual(step.until);
  }
});

test('a page that draws nothing for an hour keeps only the last few seconds', () => {
  const replay = new Replay();
  for (let s = 1; s <= 3600; s++) replay.receive(s * 1000, s as any);
  expect(replay.at(undefined)).toBe(3594);
  // What is saved between two steps is of the later one.
  replay.receive(3_600_000, 'changed' as any);
  expect(replay.at(3_600_000)).toBe('changed');
});

test('a town put back to an earlier time, from a backup, is played on from there', () => {
  const [clock, replay] = [new HistoricalTimeManager(), new Replay()];
  const save = (until: number) => {
    clock.receive({ lastStepTs: until - 1000, currentTime: until } as any);
    replay.receive(until, until as any);
  };
  [500_000, 501_000, 502_000].forEach(save);
  clock.historicalServerTime(1);
  save(90_000);
  const time = clock.historicalServerTime(20);
  expect(time).toBe(89_000);
  expect(replay.at(time)).toBe(90_000);
});
