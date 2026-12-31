// What a debt is, as it is stored, and what its two are told of it (epic town-g8u). What makes one and moves it on
// is in debts.ts, and how it is said in debtWords.ts.
//
// A debt is of the chapter it was made in, and its days are days of that chapter.
//
// This imports nothing of the town: others here need it as they load, whichever of them comes first.

import { Infer, v } from 'convex/values';

// Who owes, or is owed: the character (a player's `human`), not the player of one visit; and their name as it was
// when the debt was made, for when they are away. `gone`: the character has been deleted (town-gko.5).
export const partyValidator = v.object({ character: v.string(), name: v.string(), gone: v.optional(v.boolean()) });

/** What a debt is now. The last four are final; the moves between them are in debts.ts. */
export const debtStateValidator = v.union(
  v.literal('outstanding'),
  v.literal('overdue'),
  v.literal('paid'),
  v.literal('paidLate'),
  v.literal('unpaid'),
  // By who it is owed to (terms.ts): `left` is what they let go.
  v.literal('letGo'),
);
export type DebtState = Infer<typeof debtStateValidator>;

const changeFields = { left: v.number(), by: v.optional(v.number()) };
/** What one of the two did about a change to one. `letGo`: who it is owed to, alone or as the other asked. */
export type DebtChange = 'changeAsked' | 'changed' | 'changeKept' | 'changeWithdrawn' | 'letGo';
export type DebtTerms = { left: number; by?: number };

// `number`: of its own in the chapter, from 1. `count`: how much was owed; `left`: how much still is. `by` and
// `made`: days of the chapter; without a `by`, it is owed for the job of that number (jobs.ts), by no day;
// `forJob`: it is so too, and the two have agreed on a day (terms.ts). `offer`: the one it came from.
export const debtValidator = v.object({
  number: v.number(),
  owes: partyValidator,
  owed: partyValidator,
  what: v.string(),
  count: v.number(),
  left: v.number(),
  by: v.optional(v.number()),
  forJob: v.optional(v.boolean()),
  made: v.number(),
  offer: v.string(),
  state: debtStateValidator,
  // The day the last of it was paid; absent while anything is owed.
  paidOn: v.optional(v.number()),
  // What one of its two asks to change it to, until the other answers (terms.ts): how much is still owed, 0 being none, and by when.
  change: v.optional(v.object({ from: v.union(v.literal('owes'), v.literal('owed')), ...changeFields })),
});
export type Debt = Infer<typeof debtValidator>;

// One as the board has it (town-g8u.5): by name, and nothing of what the town keeps, or of who is away.
export const boardDebtValidator = v.object({
  number: v.number(),
  owes: v.string(),
  owed: v.string(),
  what: v.string(),
  count: v.number(),
  left: v.number(),
  by: v.number(),
  state: debtStateValidator,
  paidOn: v.optional(v.number()),
});
export type BoardDebt = Infer<typeof boardDebtValidator>;

// A payment, as it was made. `with`: who the other is; `left`: what is still owed after it; `day`: the day of the
// chapter it was made on; `through`: the town, not into their hands; `gone`: to one who has been deleted, so that nothing is kept.
const paymentFields = { number: v.number(), with: v.string(), what: v.string(), count: v.number(), by: v.optional(v.number()), day: v.number(), through: v.optional(v.boolean()), gone: v.optional(v.boolean()) };
const youPaidValidator = v.object({ news: v.literal('youPaid'), ...paymentFields, left: v.number() });
export type Payment = Omit<Infer<typeof youPaidValidator>, 'news'>;

/** Why a payment can't be made, or was not. `holding`: what the one who owes carries; `coins`: those they have. */
const cantPayValidator = v.object({
  reason: v.union(
    // Of the debt: no such one in the chapter; another's; one that is owed to them; nothing is owed on it any more;
    // more than is still owed; or the chapter has ended with it unpaid.
    v.literal('noDebt'),
    v.literal('notYours'),
    v.literal('owedToYou'),
    v.literal('settled'),
    v.literal('tooMany'),
    v.literal('unpaid'),
    // Of what the one who owes has.
    v.literal('lacks'),
    v.literal('stale'),
    // Of a tool (town-p59.6) or furniture: it is nearly worn out, or worn out.
    v.literal('worn'),
    // Of the other: not within reach, out cold beside them, or with arms that can't take it.
    v.literal('apart'),
    v.literal('otherAsleep'),
    v.literal('otherFainted'),
    v.literal('otherCollapsed'),
    v.literal('cantTake'),
    // Of themselves, by the time the engine came to it.
    v.literal('youAsleep'),
    v.literal('youFainted'),
    v.literal('youCollapsed'),
    v.literal('youLift'),
    v.literal('youLeft'),
  ),
  // With `lacks`.
  holding: v.optional(v.object({ kind: v.string(), count: v.number() })),
  coins: v.optional(v.number()),
});
export type CantPay = Infer<typeof cantPayValidator>;

// What one of the two is told of a debt as it happens (the event `debt`). `paid`: to whom it is owed, `owed` being
// what was still owed just before. To the one who owes: `youPaid`, when a payment went otherwise than they were
// answered, and `notPaid`, when it was not made though they were answered that it was. Kept for one who is away
// until they come in (kept.ts).
export const debtToldValidator = v.union(
  v.object({ news: v.literal('paid'), ...paymentFields, owed: v.number() }),
  // To each of the two (`mine`: they owe it): its day has passed, or the chapter has ended, with `count` still owed.
  v.object({ news: v.union(v.literal('overdue'), v.literal('unpaid')), number: v.number(), with: v.string(), mine: v.boolean(), what: v.string(), count: v.number(), by: v.optional(v.number()) }),
  // The other asks to change it (terms.ts), agrees to, does not, or no longer asks; or has let it go. `count`: what is still owed, or was; `to`: what they ask for, or
  // it is now; `instead`: it takes the place of what the one told had asked for.
  v.object({
    news: v.union(v.literal('changeAsked'), v.literal('changed'), v.literal('changeKept'), v.literal('changeWithdrawn'), v.literal('letGo')),
    number: v.number(), with: v.string(), mine: v.boolean(), what: v.string(), count: v.number(), by: v.optional(v.number()), forJob: v.optional(v.boolean()), to: v.optional(v.object(changeFields)), instead: v.optional(v.boolean()),
  }),
  youPaidValidator,
  v.object({ news: v.literal('notPaid'), number: v.number(), with: v.string(), what: v.string(), count: v.number(), left: v.number(), why: cantPayValidator }),
);
export type DebtTold = Infer<typeof debtToldValidator>;
/** With what is added as it is told: whether goods paid through the town are still kept, and the coins held then. */
export type DebtNews = DebtTold & { kept?: boolean; coins?: number };
