// Telling what came of plans (town-w80.8): those who are in the town now, the others as they come back.
// The page loads this with the engine, so it imports only types of the server.
import type { Id } from '../_generated/dataModel';
import type { DatabaseReader, DatabaseWriter } from '../_generated/server';
import { RecordedEvent, makeEvent } from './eventLog';
import { Plan, openPlans, planOf } from './plans';

/** Something that a character is told of a plan: the number of their own commitment that it is about, and the words. */
export type PlanNews = { to: string; n: number; text: string };

/** The open commitments for a plan's step, or for any of its steps. */
export const commitmentsFor = async (db: DatabaseReader, plan: Id<'plans'>, step?: number): Promise<Plan[]> =>
  (
    await db
      .query('plans')
      .withIndex('takes', (q) => q.eq('takes.plan', plan))
      .collect()
  ).filter((p) => p.open && (step === undefined || p.takes!.step === step));

type Players = { players: Array<{ id: string; human?: string }> };

const planEvent = (playerId: string, { n, text }: Pick<PlanNews, 'n' | 'text'>) => makeEvent({ kind: 'plan', playerId, commitment: n, says: text }, [playerId]);

/** As a step is saved: what waited for those who came into the town in it. */
export async function plansWaited(db: DatabaseWriter, before: Players, after: Players): Promise<RecordedEvent[]> {
  const events: RecordedEvent[] = [];
  for (const { id, human } of after.players) {
    if (!human || before.players.some((p) => p.human === human)) continue;
    for (const plan of await openPlans(db, human)) {
      if (!plan.waits) continue;
      events.push(...plan.waits.map((text) => planEvent(id, { n: plan.n, text })));
      await db.patch(plan._id, { waits: undefined });
    }
  }
  return events;
}

/** The events that tell those of them who are in the town; what is for the others waits for them. */
export async function toldOrWaiting(db: DatabaseWriter, { players }: Players, news: PlanNews[]): Promise<RecordedEvent[]> {
  const events: RecordedEvent[] = [];
  for (const { to, n, text } of news) {
    const player = players.find((p) => p.human === to);
    if (player) events.push(planEvent(player.id, { n, text }));
    else {
      const plan = await planOf(db, to, n);
      if (plan) await db.patch(plan._id, { waits: [...(plan.waits ?? []), text] });
    }
  }
  return events;
}
