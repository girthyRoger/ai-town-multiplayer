// What someone who passes the board is told of what is on it (town-7wv): what is new to them, by name, and how much more there
// is. What a character has read, and been told of, is kept in the table `boardSeen` (boardSaved.ts). The rules here work on
// plain data.
import { Infer, v } from 'convex/values';
import type { CounterAt } from './counterWords';
import type { JobPost } from './job';
import { postNewsText } from './jobWords';
import { titleOf } from './notices';
import { some } from './stacks';

/** At most this many new things are named. */
const NAMED = 3;

/** One thing on the board: a notice, a job for anyone, or a kind of goods that somebody sells or asks for at a counter. `key`: the same for as long as it is no news. */
export type OnBoard = { key: string; of: 'notice' | 'plan' | 'job' | 'goods'; whose: string; says: string };

/** `read`: what was on the board as they last read it; `told`: what they have been told of by name since. By key. */
export const boardSeenFields = { character: v.string(), read: v.array(v.string()), told: v.array(v.string()) };
export type Seen = Pick<{ read: string[]; told: string[] }, 'read' | 'told'>;

export const boardNewsValidator = v.object({
  /** What is named of it, in words, and how many more things are new. */
  named: v.array(v.string()),
  more: v.number(),
  /** How many things there are that they have read of. */
  known: v.object({ notices: v.number(), plans: v.optional(v.number()), jobs: v.optional(v.number()), goods: v.number() }),
  /** What is named for the first time, by key: only that interrupts. */
  fresh: v.array(v.string()),
});
export type BoardNews = Infer<typeof boardNewsValidator>;

type PlanUp = { _id: string; player: string; name: string; text: string; pinnedAt?: number };
type NoticeUp = { _id: string; character: string; name: string; title?: string; text: string };

/** All that is on the board that a passer-by can be told of, in the order it is named: the notices, the latest first, then plans, jobs, then goods. */
export function onBoard(notices: NoticeUp[], counters: CounterAt[], posts: JobPost[] = [], plans: PlanUp[] = []): OnBoard[] {
  return [
    // Quotes in it are single, so that it can't seem to end before it does: these are a player's words among the town's.
    ...notices.map((n) => ({ key: `notice|${n._id}`, of: 'notice' as const, whose: n.character, says: `a notice from ${n.name}, "${titleOf(n).replace(/["“”]/g, "'")}"` })),
    ...plans.map((p) => ({ key: `plan|${p._id}|${p.pinnedAt}`, of: 'plan' as const, whose: p.player, says: `a plan from ${p.name}, "${titleOf({ text: p.text }).replace(/["“”]/g, "'")}"` })),
    ...posts.filter((p) => p.state === 'up').map((p) => ({ key: `job|${p.number}|${p.hirer.character}|${p.made}`, of: 'job' as const, whose: p.hirer.character, says: postNewsText(p.hirer.name, p) })),
    ...counters.flatMap(({ shelves, shared }) =>
      shelves.flatMap(({ counter, who, wares, orders }) => {
        const goods = (kind: string, how: 'for sale' | 'wanted') => ({
          key: `${how}|${counter}|${who.character}|${kind}`,
          of: 'goods' as const,
          whose: who.character,
          says: `${some(kind)} ${how} ${shared ? `by ${who.name} at the market counter` : `at ${who.name}'s counter`}`,
        });
        return [...wares.map((w) => goods(w.kind, 'for sale')), ...orders.map((o) => goods(o.kind, 'wanted'))];
      }),
    ),
  ];
}

/**
 * What `reader` is told as the board comes into view; undefined with nothing on it but their own. What is new and was not named
 * to them yet goes first, so that all of it is in time.
 */
export function boardNews(all: OnBoard[], { read, told }: Seen, reader: string): BoardNews | undefined {
  const others = all.filter((o) => o.whose !== reader);
  if (!others.length) return undefined;
  const isNew = others.filter((o) => !read.includes(o.key));
  const named = [...isNew.filter((o) => !told.includes(o.key)), ...isNew.filter((o) => told.includes(o.key))].slice(0, NAMED);
  const known = (of: OnBoard['of']) => others.filter((o) => o.of === of && read.includes(o.key)).length;
  return {
    named: named.map((o) => o.says),
    more: isNew.length - named.length,
    known: { notices: known('notice'), ...(known('plan') ? { plans: known('plan') } : {}), ...(known('job') ? { jobs: known('job') } : {}), goods: known('goods') },
    fresh: named.filter((o) => !told.includes(o.key)).map((o) => o.key),
  };
}

const counted = (count: number, one: string, many: string) => (count ? [`${count} ${count === 1 ? one : many}`] : []);

/** "New on it: a notice from Sorrel, "Reapers wanted", and bread for sale at Edda's counter. There are also 2 notices you have seen." */
export function boardNewsText({ named, more, known }: BoardNews): string {
  const { jobs = 0, plans = 0 } = known;
  const seen = [...counted(known.notices, 'notice', 'notices'), ...counted(plans, 'plan', 'plans'), ...counted(jobs, 'job to take', 'jobs to take'), ...counted(known.goods, 'kind of goods for sale or wanted', 'kinds of goods for sale or wanted')];
  const are = (known.notices || plans || jobs || known.goods) === 1 ? 'is' : 'are';
  return [
    ...(named.length ? [`New on it: ${named.length > 1 ? `${named.slice(0, -1).join(', ')}, and ${named[named.length - 1]}` : named[0]}.`] : []),
    ...(more ? [`${more} more ${more === 1 ? 'thing is' : 'things are'} new.`] : []),
    ...(seen.length ? [`There ${are} ${named.length ? 'also' : 'still'} ${seen.length > 2 ? `${seen.slice(0, -1).join(', ')}, and ${seen[seen.length - 1]}` : seen.join(' and ')}${named.length ? ' you have seen' : ''}.`] : []),
  ].join(' ');
}
