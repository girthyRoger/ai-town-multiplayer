// The belt (town-p59): which tool does a job, how much faster, and how it wears. The commands, and the ways a tool goes from
// one hand to another, are not here.
import { coinsTown } from './coinsTown.forTests';
import { BELT, toolFor, toolSpeed, wearTool } from './belt';
import { Carrying } from './stacks';
import { Job, TOOLS } from './tools';
import { wearWord } from './wear';

const tool = (kind: string, wear?: number): Carrying => ({ kind, count: 1, ...(wear === undefined ? {} : { wear }) });
const wearing = (...belt: Carrying[]) => ({ belt }) as { belt?: Carrying[] };

test('the fastest tool for the job on the belt does it; one in the arms, or for another job, does nothing', () => {
  const who = { ...wearing(tool('wooden axe'), tool('iron axe', 90)), carrying: tool('iron hoe') };
  expect([toolFor(who, 'felling')?.kind, toolSpeed(who, 'felling')]).toEqual(['iron axe', 2]);
  expect([toolFor(who, 'tilling'), toolSpeed(who, 'tilling'), toolSpeed({}, 'felling')]).toEqual([undefined, 1, 1]);
  expect(['wooden axe', 'copper axe', 'iron axe'].map((kind) => toolSpeed(wearing(tool(kind)), 'felling'))).toEqual([1.25, 1.5, 2]);
  expect(toolSpeed(wearing(tool('mallet')), 'hammering')).toBe(1.25);
});

test.each(Object.entries(TOOLS))('%s: it is told once that it is nearly worn out, and at the end of its last use it is gone', (kind, { job, wears, scrap }) => {
  const who = wearing(tool(kind));
  const uses = 100 / wears;
  const told = Array.from({ length: uses }, (_, i) => ({ use: i + 1, ...wearTool(who, job) })).filter((t) => 'what' in t);
  expect(told).toEqual([
    { use: Math.ceil((75 / 100) * uses), what: 'worn', tool: kind },
    { use: uses, what: 'broke', tool: kind, ...(scrap ? { scrap } : {}) },
  ]);
  expect(who).toEqual({});
  // And from then on it is their bare hands.
  expect([toolSpeed(who, job), wearTool(who, job)]).toEqual([1, undefined]);
});

test('only the tool that is used wears, however many uses at once; the other stays on the belt as it breaks', () => {
  const hoe = tool('wooden hoe', 10);
  const who = wearing(hoe, tool('copper axe'));
  const job: Job = 'felling';
  expect(wearTool(who, job, 10)).toBeUndefined();
  expect(who.belt).toEqual([hoe, tool('copper axe', 20)]);
  expect(wearTool(who, job, 60)).toMatchObject({ what: 'broke' });
  expect(who.belt).toEqual([hoe]);
});

test('how something has worn is told in words, and only from a quarter left on', () => {
  expect([undefined, 0, 74.5, 75, 99.5, 100].map((wear) => wearWord(wear))).toEqual([undefined, undefined, undefined, 'nearly worn out', 'nearly worn out', 'worn out']);
});

test('what is on the belt is saved and loaded with the player, with how it has worn', () => {
  const belt = [tool('wooden axe', 12), tool('copper hammer', 0.5)];
  expect(belt).toHaveLength(BELT);
  const t = coinsTown([{ id: 'p:1', belt }, { id: 'p:2' }]);
  expect([t.p('p:1').serialize().belt, 'belt' in t.p('p:2').serialize()]).toEqual([belt, false]);
});
