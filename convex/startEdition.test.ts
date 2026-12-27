// A server that runs a new edition of the town, and whose LLM settings do not match its embeddings, so that the new town can't be begun.
import { expect, jest, test } from '@jest/globals';
import * as llm from './util/llm';
import { memoryDb } from './util/memoryDb.forTests';

const WHY = "Are you trying to use OpenAI? If so, run: npx convex env set OPENAI_API_KEY 'your-key'";
jest.unstable_mockModule('./util/llm', () => ({
  ...llm,
  detectMismatchedLLMProvider: () => {
    throw new Error(WHY);
  },
}));

test('nothing is cleared, the host\'s log says why, and an engine that died is started again all the same', async () => {
  const { restartDeadWorlds } = await import('./world');
  const { default: init } = await import('./init');
  const { db, rows } = memoryDb();
  const engineId = await db.insert('engines', { running: true, generationNumber: 3, currentTime: 1 });
  const worldId = await db.insert('worlds', { nextId: 1, players: [], conversations: [], agents: [] });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, status: 'running', lastViewed: 1, edition: 1 });
  const runAfter = jest.fn(async () => 'job');
  const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  const run = (fn: any) => fn._handler({ db, scheduler: { runAfter } }, {});
  await run(restartDeadWorlds);
  expect([rows('clearings'), rows('worlds').length]).toEqual([[], 1]);
  expect(error).toHaveBeenCalledWith(expect.stringContaining(`it is not started again: ${WHY}`));
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('Restarting dead engine'));
  expect(rows('engines')[0].generationNumber).toBe(4);
  expect(runAfter).toHaveBeenCalledTimes(1);
  // A host who asks for it themselves is refused, as ever.
  await expect(run(init)).rejects.toThrow(WHY);
});
