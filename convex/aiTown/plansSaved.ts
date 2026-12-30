// Counting plans (town-w80.8), and telling what came of them. The engine says in a step what each character has, for those of whom
// that changed (planCounts.ts, `holdings`); as the step is saved, the open plans that this bears on are counted again, and the
// numbers are kept in them. The page loads this with the engine, so it imports only types of the server.
import type { Id } from '../_generated/dataModel';
import type { DatabaseReader, DatabaseWriter } from '../_generated/server';
import { RecordedEvent, makeEvent } from './eventLog';
import type { Counts, Holding, PlanFields, Step } from './planFields';
import { hasOf, stepWords } from './planSteps';
import { Plan, openPlans, planOf, stepQuoted } from './plans';

const holdingRow = (db: DatabaseReader, character: string) =>
  db
    .query('holdings')
    .withIndex('character', (q) => q.eq('character', character))
    .unique();

/** What there is of what a step counts: its owner has, and those who have taken it. */
async function countOf(db: DatabaseReader, owner: string, counts: Counts, takers: Step['takers']): Promise<number> {
  const has = async (character: string) => hasOf(await holdingRow(db, character), counts);
  const each = await Promise.all([has(owner), ...takers.map(({ character, left }) => left ?? has(character))]);
  return each.reduce((sum, n) => sum + n, 0);
}

/** The steps of a plan as they count now, and which of them reached their number by it. What is done stays so. */
export async function counted(db: DatabaseReader, { player, steps }: Pick<PlanFields, 'player' | 'steps'>, now: number): Promise<{ steps: Step[]; reached: number[] }> {
  const reached: number[] = [];
  const after = await Promise.all(
    steps.map(async (step, i) => {
      if (!step.counts || step.doneAt !== undefined) return step;
      const have = await countOf(db, player, step.counts, step.takers);
      if (have < step.counts.number) return { ...step, have };
      reached.push(i);
      return { ...step, have, doneAt: now };
    }),
  );
  return { steps: after, reached: reached.sort((a, b) => a - b) };
}

/** Something that a character is told of a plan. */
export type PlanNews = { to: string; n: number; text: string };

/** The open commitments for a plan's step, or for any of its steps. */
export const commitmentsFor = async (db: DatabaseReader, plan: Id<'plans'>, step?: number): Promise<Plan[]> =>
  (
    await db
      .query('plans')
      .withIndex('takes', (q) => q.eq('takes.plan', plan))
      .collect()
  ).filter((p) => p.open && (step === undefined || p.takes!.step === step));

export const allDoneText = (n: number) => `Every step of commitment ${n} is done. It stays open until you close it: town close ${n} "<what happened>".`;

/** Counts a plan again and keeps that. What of it is news: to its owner, and to those who took a step that is done now. `by`: whose goods or buildings changed. */
export async function countAgain(db: DatabaseWriter, plan: Plan, now: number, by: string[] = []): Promise<PlanNews[]> {
  const { steps, reached } = await counted(db, plan, now);
  if (JSON.stringify(steps) !== JSON.stringify(plan.steps)) await db.patch(plan._id, { steps });
  if (!reached.length) return [];
  const news: PlanNews[] = [];
  for (const i of reached) {
    const [step, at] = [steps[i], `${plan.n}.${i + 1}`];
    const helper = by.includes(plan.player) ? undefined : step.takers.find((t) => t.left === undefined && by.includes(t.character));
    news.push({ to: plan.player, n: plan.n, text: helper ? `${helper.name} brought step ${at}, ${stepWords(step)}, to its full count.` : `Step ${at}, ${stepWords(step)}, has reached its full count.` });
    for (const taken of await commitmentsFor(db, plan._id, i + 1)) {
      news.push({ to: taken.player, n: taken.n, text: `Step ${at} of ${taken.takes!.owner}'s plan, ${stepQuoted(step)}, has reached its full count. Your commitment ${taken.n} was for it, and stays open until you close it.` });
    }
  }
  if (steps.every((s) => s.doneAt !== undefined)) news.push({ to: plan.player, n: plan.n, text: allDoneText(plan.n) });
  return news;
}

type Players = { players: Array<{ id: string; human?: string }> };

/** As a step is saved: keeps what characters have now, and counts the plans that it bears on. The events that tell of it, and of what waited for those who came back. */
export async function savePlans(db: DatabaseWriter, before: Players, after: Players, changed: Holding[], now: number): Promise<RecordedEvent[]> {
  const theirs = new Map<string, string[]>();
  for (const holding of changed) {
    const { character } = holding;
    const was = await holdingRow(db, character);
    if (was && JSON.stringify([was.goods, was.buildings]) === JSON.stringify([holding.goods, holding.buildings])) continue;
    if (was) await db.replace(was._id, holding);
    else await db.insert('holdings', holding);
    theirs.set(character, [character]);
  }
  // Who comes into the town, too: a town that started again has nothing of what was counted.
  const came = after.players.flatMap(({ human }) => (human && !before.players.some((p) => p.human === human) ? [human] : []));
  const news: PlanNews[] = [];
  // Each plan once, whoever of its owner and those who took its steps has something else now.
  const plans = new Map<Id<'plans'>, string[]>();
  for (const character of new Set([...theirs.keys(), ...came])) {
    for (const plan of await openPlans(db, character)) {
      if (plan.waits && came.includes(character)) {
        news.push(...plan.waits.map((text) => ({ to: character, n: plan.n, text })));
        await db.patch(plan._id, { waits: undefined });
      }
      for (const id of [plan._id, ...(plan.takes ? [plan.takes.plan] : [])]) plans.set(id, [...(plans.get(id) ?? []), ...(theirs.has(character) ? [character] : [])]);
    }
  }
  for (const [id, by] of plans) {
    const plan = await db.get(id);
    if (plan?.open) news.push(...(await countAgain(db, plan, now, by)));
  }
  return await toldOrWaiting(db, after, news);
}

/** The events that tell those of them who are in the town; what is for the others waits for them. */
export async function toldOrWaiting(db: DatabaseWriter, { players }: Players, news: PlanNews[]): Promise<RecordedEvent[]> {
  const events: RecordedEvent[] = [];
  for (const { to, n, text } of news) {
    const player = players.find((p) => p.human === to);
    if (player) events.push(makeEvent({ kind: 'plan', playerId: player.id, commitment: n, says: text }, [player.id]));
    else {
      const plan = await planOf(db, to, n);
      if (plan) await db.patch(plan._id, { waits: [...(plan.waits ?? []), text] });
    }
  }
  return events;
}
