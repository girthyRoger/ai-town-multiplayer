// Debts (epic town-g8u): what one character owes another by a day of the chapter, written down by the town as
// they agree to a trade with a side owed. The town records, and collects nothing.
//
// They are kept in the world, by character, so a debt stands while either of the two is away; the next chapter
// starts with none. What one is and how it is said are in debtWords.ts.
//
// The rules here work on plain data, as in buyers.ts, so the engine and the player API decide in the same way.

import { dayOf } from './chapter';
import type { Town } from './command';
import { Debt, debtText } from './debtWords';
import type { Offer } from './trades';

/** The day of the chapter running; undefined: none is. */
export function chapterToday({ chapterNow, clock }: Pick<Town['world'], 'chapterNow' | 'clock'>): { day: number; days: number } | undefined {
  return chapterNow.state === 'running' ? dayOf(chapterNow, clock) : undefined;
}

export type DebtHappened = { what: 'debtMade'; debt: Debt };

/** An offer is agreed to: each side of it that is owed is written down. */
export function writeDown(town: Pick<Town, 'world' | 'playerOf' | 'nameOf'>, { id, from, to, give, want }: Offer): DebtHappened[] {
  const { world } = town;
  const today = chapterToday(world)!;
  const party = (playerId: string) => ({ character: town.playerOf(playerId)!.human!, name: town.nameOf(playerId) });
  const made = [
    [from, to, give] as const,
    [to, from, want] as const,
  ].flatMap(([owes, owed, side]) =>
    side.flatMap(({ what, count, when }) => (when === 'now' ? [] : [{ owes: party(owes), owed: party(owed), what, count, left: count, by: when.by, made: today.day, offer: id, state: 'outstanding' as const }])),
  );
  return made.map((terms) => {
    const debt: Debt = { number: world.debts.length + 1, ...terms };
    world.debts = [...world.debts, debt];
    return { what: 'debtMade', debt };
  });
}

/** What a character owes and is owed, for their own `look`: the soonest day first. */
export function debtsView(world: Pick<Town['world'], 'debts' | 'chapterNow' | 'clock'>, character: string | undefined) {
  const today = chapterToday(world);
  if (!today) return [];
  return world.debts
    .filter((d) => d.owes.character === character || d.owed.character === character)
    .sort((a, b) => a.by - b.by || a.number - b.number)
    .map((d) => {
      const mine = d.owes.character === character;
      const { number, what, count, left, by, made, state } = d;
      return { number, mine, with: { name: (mine ? d.owed : d.owes).name }, what, count, left, by, made, state, text: debtText(d, character!, today.day) };
    });
}
