// What the page keeps of its own troubles, for whoever asks later why it broke.
import { Trouble, withTrouble } from './trouble';

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));

test('the same failure is counted, whatever number the server gave it, and only the latest twenty kinds are kept', () => {
  let kept: Trouble[] = [];
  for (let i = 0; i < 3; i++) kept = withTrouble(kept, { kind: 'request', what: `state: [Request ID: ab${i}] Server Error` }, at(i), i * 60);
  expect(kept).toMatchObject([{ what: 'state: Server Error', times: 3, first: at(0).toISOString(), last: at(2).toISOString(), openFor: 120 }]);
  for (let i = 0; i < 25; i++) kept = withTrouble(kept, { kind: 'drawing', what: `error ${i}` }, at(5), 300);
  expect(kept.map((t) => t.what)).toEqual(Array.from({ length: 20 }, (_, i) => `error ${i + 5}`));
});
