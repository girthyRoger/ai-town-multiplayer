// What the page does about a request that a busy server fails (town-h8t).
import { jest } from '@jest/globals';
import { AskAgain } from './askAgain';

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

test('what failed is asked for again, less and less often, by nobody asking for it for a moment', () => {
  const again = new AskAgain();
  const asked: number[] = [];
  let [now, resting] = [0, false];
  again.subscribe(() => {
    // Two parts of the page ask for the map. As it is asked for once more, the server fails it at once.
    if (resting && !again.resting('map')) {
      asked.push(Math.round(now / 1000));
      again.hasFailed('map');
      again.hasFailed('map');
    }
    resting = again.resting('map');
    expect(again.resting('soil')).toBe(false);
  });
  again.hasFailed('map');
  again.hasFailed('map');
  for (; now < 100_000; now += 100) jest.advanceTimersByTime(100);
  expect(asked).toEqual([1, 3, 8, 16, 32, 62, 92]);
});

test('what has come by itself is not asked for again', () => {
  const again = new AskAgain();
  const rested = jest.fn();
  again.subscribe(rested);
  again.hasFailed('state');
  again.hasCome('state');
  jest.advanceTimersByTime(60_000);
  expect(rested).not.toHaveBeenCalled();
});
