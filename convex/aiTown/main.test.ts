// The engine's action goes on through a call the server fails on, and starts itself again when it cannot (town-v4u.11).
import { jest } from '@jest/globals';
import { getFunctionName } from 'convex/server';
import { loadWorld, saveWorld } from './game';
import { note, restart, restartDelay, runStep } from './main';
import { loadInputs } from '../engine/queries';
import init from '../init';
import { memoryDb } from '../util/memoryDb.forTests';

jest.setTimeout(60_000);

/** A town whose saves fail `failing` times, as a save past the server's time limit does: nothing of it is kept. */
async function town(failing: number) {
  const { db, rows } = memoryDb();
  const scheduled: Array<{ ms: number; name: string; args: any }> = [];
  const scheduler = { runAfter: async (ms: number, fn: any, args: object) => void scheduled.push({ ms, name: getFunctionName(fn), args }) };
  let saves = 0;
  const FUNCTIONS: Record<string, any> = { 'aiTown/game:loadWorld': loadWorld, 'engine/queries:loadInputs': loadInputs, 'aiTown/main:restart': restart, 'aiTown/main:note': note };
  const ctx: any = {
    db,
    scheduler,
    runQuery: (ref: any, args: object) => FUNCTIONS[getFunctionName(ref)]._handler(ctx, args),
    runMutation: async (ref: any, args: object) => {
      const name = getFunctionName(ref);
      if (name !== 'aiTown/game:saveWorld') return FUNCTIONS[name]._handler(ctx, args);
      if (saves++ < failing) throw new Error('Function execution timed out (maximum duration: 1s)');
      return (saveWorld as any)._handler(ctx, args);
    },
  };
  await (init as any)._handler(ctx, { numAgents: 0 });
  scheduled.length = 0;
  const [{ worldId }] = rows('worldStatus');
  const engine = () => rows('engines')[0];
  const began = engine().generationNumber;
  // One step, then the action hands over to the next.
  const run = () => (runStep as any)._handler(ctx, { worldId, generationNumber: engine().generationNumber, maxDuration: 1 });
  return { db, rows, scheduled, engine, began, run, worldId, saved: () => saves };
}

test('a save the server fails on is made again, and the town goes on as if it had not', async () => {
  const t = await town(2);
  await t.run();
  // Saved once, on the third try: one step further, and the next action is the ordinary one.
  expect([t.saved(), t.engine().generationNumber]).toEqual([3, t.began + 1]);
  expect(t.scheduled).toEqual([{ ms: 0, name: 'aiTown/main:runStep', args: { worldId: t.worldId, generationNumber: t.began + 1, maxDuration: 1 } }]);
  // And it is written down, for whoever asks later what happened.
  expect(t.rows('engineLog')).toMatchObject([{ kind: 'retried', what: 'Saving the world', error: 'Function execution timed out (maximum duration: 1s)', tries: 3 }]);
});

test('when it goes on failing the engine starts again by itself, from what was last saved, a little later each time', async () => {
  const t = await town(Infinity);
  const before = t.engine().currentTime;
  await t.run();
  // Nothing was saved; a new engine takes over, so the old one can do nothing more.
  expect([t.engine().currentTime, t.engine().generationNumber]).toEqual([before, t.began + 1]);
  expect(t.scheduled).toEqual([{ ms: restartDelay(1), name: 'aiTown/main:runStep', args: { worldId: t.worldId, generationNumber: t.began + 1, maxDuration: 1, failures: 1 } }]);
  expect([restartDelay(1), restartDelay(2), restartDelay(20)]).toEqual([1000, 2000, 60_000]);
  expect(t.rows('engineLog')).toMatchObject([{ kind: 'gaveUp', what: 'Saving the world', tries: 4 }, { kind: 'restarted', error: 'Function execution timed out (maximum duration: 1s)', failures: 1 }]);
  // An engine that another has taken over from, or that was stopped, starts nothing.
  t.scheduled.length = 0;
  await (restart as any)._handler({ db: t.db, scheduler: { runAfter: async () => t.scheduled.push({} as any) } }, { worldId: t.worldId, generationNumber: t.began, maxDuration: 1, failures: 1 });
  await t.db.patch(t.engine()._id, { running: false });
  await t.run();
  expect([t.scheduled.length, t.engine().generationNumber, t.rows('engineLog').length]).toEqual([0, t.began + 1, 2]);
});
