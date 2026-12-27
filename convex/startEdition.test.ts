// A server that runs a new edition of the town, and whose LLM settings do not match its embeddings, so that the new town can't be begun.
import { expect, jest, test } from '@jest/globals';
import { TOWN_EDITION } from './aiTown/edition';
import * as llm from './util/llm';
import { memoryDb } from './util/memoryDb.forTests';

const WHY = "Are you trying to use OpenAI? If so, run: npx convex env set OPENAI_API_KEY 'your-key'";
jest.unstable_mockModule('./util/llm', () => ({
  ...llm,
  detectMismatchedLLMProvider: () => {
    throw new Error(WHY);
  },
}));

test('nothing is cleared, and the town stands still until the host has set it right, which the log says, with why; no engine is started for it', async () => {
  const { restartDeadWorlds } = await import('./world');
  const { default: init } = await import('./init');
  const { Game } = await import('./aiTown/game');
  const { db, rows } = memoryDb();
  const engineId = await db.insert('engines', { running: true, generationNumber: 3, currentTime: 1 });
  const worldId = await db.insert('worlds', { nextId: 1, players: [], conversations: [], agents: [] });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, status: 'running', lastViewed: 1, edition: 1 });
  const runAfter = jest.fn(async () => 'job');
  const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const run = (fn: any) => fn._handler({ db, scheduler: { runAfter } }, {});
  await run(restartDeadWorlds);
  expect([rows('clearings'), rows('worlds').length]).toEqual([[], 1]);
  expect(error).toHaveBeenCalledWith(expect.stringMatching(/^The town stands still until this server's settings are put right: .*it is not started again: Are you trying to use OpenAI/));
  // One would not run: its rules are not those of this town.
  await expect(Game.load(db as any, worldId, 3)).rejects.toMatchObject({ data: { kind: 'engineNotRunning' } });
  expect([rows('engines')[0].generationNumber, runAfter.mock.calls.length]).toEqual([3, 0]);
  // A world of this edition beside it is watched as ever.
  const other = await db.insert('engines', { running: true, generationNumber: 7, currentTime: 1 });
  const beside = await db.insert('worlds', { nextId: 1, players: [], conversations: [], agents: [] });
  await db.insert('worldStatus', { worldId: beside, engineId: other, isDefault: false, status: 'running', lastViewed: 1, edition: TOWN_EDITION });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  await run(restartDeadWorlds);
  expect([rows('engines').map((e) => e.generationNumber), runAfter.mock.calls.length]).toEqual([[3, 8], 1]);
  // A host who asks for it themselves is refused, as ever.
  await expect(run(init)).rejects.toThrow(WHY);
});
