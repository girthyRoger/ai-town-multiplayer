// Who put down what lies on the ground, and who put what in a thing that something is made in. For the town's
// own log (town-3fb.10): so that a stack picked up by someone else, and bread baked from another's
// flour, can be counted. And, of what is in a thing, so that whoever put it there can take it out again, and nobody else but
// whose the thing is (`planTakeBack`, containers.ts). No player is told of another's, and the page is not sent any of it (world.ts).
//
// It is kept apart from the stacks and the things, and changes nothing about them. How many there are is theirs to say: what is
// kept here is made to agree with it each time it is used, so what spoils or is set by a host needs no care here.

import { Infer, v } from 'convex/values';
import type { Point } from '../util/types';
import { Carrying, Stack, settle } from './stacks';

// `count` of them, put there by a character (`characters` id); none: nobody knows by whom. `age`: of what is in a thing, how old
// it was as it was put there, where it grows no older, so that it is no fresher as it is taken out; a stack has its own.
export const shareValidator = v.object({ character: v.optional(v.string()), count: v.number(), age: v.optional(v.number()) });
export type Share = Infer<typeof shareValidator>;

// `id`: a stack's, or an oven's; `what`: the kind; `shares`: the first put there first.
export const putByValidator = v.object({ id: v.string(), what: v.string(), shares: v.array(shareValidator) });
export type PutByEntry = Infer<typeof putByValidator>;
export type PutBy = Map<string, PutByEntry>;

const keyOf = (id: string, what: string) => `${id}|${what}`;
export const loadPutBy = (saved: PutByEntry[] | undefined): PutBy => new Map((saved ?? []).map((e) => [keyOf(e.id, e.what), e]));

export const countOf = (shares: Share[]) => shares.reduce((sum, s) => sum + s.count, 0);
type Part = Pick<Share, 'count' | 'age'>;
/** As goods that are joined have it (`together`, stacks.ts). */
const joinedAge = (a: Part, b: Part) => ((a.age ?? 0) * a.count + (b.age ?? 0) * b.count) / (a.count + b.count);

function merged(shares: Share[]): Share[] {
  const list: Share[] = [];
  for (const { character, count, age } of shares) {
    if (count <= 0) continue;
    const last = list[list.length - 1];
    if (last && last.character === character) {
      const joined = joinedAge(last, { count, age });
      last.count += count;
      if (joined) last.age = joined;
    } else list.push({ ...(character === undefined ? {} : { character }), count, ...(age ? { age } : {}) });
  }
  return list;
}

/** Splits shares into the first `n` and the rest. */
function split(shares: Share[], n: number): [Share[], Share[]] {
  const [first, rest]: [Share[], Share[]] = [[], []];
  let left = n;
  for (const s of shares) {
    const here = Math.min(s.count, left);
    left -= here;
    first.push({ ...s, count: here });
    rest.push({ ...s, count: s.count - here });
  }
  return [merged(first), merged(rest)];
}

/** Whose the `there` that are there are: any too many are the oldest; any too few, nobody's known. */
function agreed(putBy: PutBy, id: string, what: string, there: number): Share[] {
  const shares = putBy.get(keyOf(id, what))?.shares ?? [];
  const over = countOf(shares) - there;
  // A copy, either way.
  return over > 0 ? split(shares, over)[1] : merged([{ count: -over }, ...shares]);
}

function save(putBy: PutBy, id: string, what: string, shares: Share[]) {
  if (shares.some((s) => s.character !== undefined)) putBy.set(keyOf(id, what), { id, what, shares });
  else putBy.delete(keyOf(id, what));
}

/** Some more is put where `there` were. */
export function notePut(putBy: PutBy, id: string, what: string, there: number, more: Share[]) {
  save(putBy, id, what, merged([...agreed(putBy, id, what, there), ...more]));
}

/** How many of the `there` that are there a character put there, or, for whoever may take them `all`, how many there are; and how old those are; undefined: none. */
export function takeableOf(putBy: PutBy, id: string, what: string, there: number, character: string | undefined, all: boolean): Part | undefined {
  const own = agreed(putBy, id, what, there).filter((s) => all || (character !== undefined && s.character === character));
  return own.length ? own.reduce<Part>((a, b) => ({ count: a.count + b.count, age: joinedAge(a, b) }), { count: 0 }) : undefined;
}

/** `count` of the `there` that were there are taken: whose they were. The taker's own go first, then the oldest. */
export function noteTaken(putBy: PutBy, id: string, what: string, there: number, count: number, taker?: string): Share[] {
  const shares = agreed(putBy, id, what, there);
  const isOwn = (s: Share) => taker !== undefined && s.character === taker;
  const taken: Share[] = [];
  let left = count;
  for (const s of [...shares.filter(isOwn), ...shares.filter((s) => !isOwn(s))]) {
    const here = Math.min(s.count, left);
    taken.push({ ...(s.character === undefined ? {} : { character: s.character }), count: here });
    s.count -= here;
    left -= here;
  }
  save(putBy, id, what, merged(shares));
  return merged(taken);
}

/** A host has set what is there: nobody knows whose it is. */
export const forgetPut = (putBy: PutBy, id: string, what?: string) => {
  for (const [key, e] of putBy) if (e.id === id && (what === undefined || e.what === what)) putBy.delete(key);
};

type Lying = { id: string; kind: string; count: number };
/** How many of a kind lie on each tile, before something is laid down. */
export const lying = (stacks: Iterable<Lying>, kind: string) => new Map([...stacks].filter((s) => s.kind === kind).map((s) => [s.id, s.count]));

/** Notes what has been laid down since `before`, on however many tiles, as these shares of it. */
export function noteLaid(putBy: PutBy, before: Map<string, number>, stacks: Iterable<Lying>, kind: string, shares: Share[]) {
  let rest = shares;
  for (const s of stacks) {
    const there = before.get(s.id) ?? 0;
    if (s.kind !== kind || s.count <= there) continue;
    const [here, left] = split(rest, s.count - there);
    notePut(putBy, s.id, kind, there, here);
    rest = left;
  }
}

// `putBy`: absent where the player API replays what is no command (carryState), which keeps no log.
type Ground = { stacks: Map<string, Stack>; putBy?: PutBy };
type CanLie = (x: number, y: number) => boolean;

/** Lays goods on the ground (`settle`), and notes whose they are: `sharesOf` so many of them. Returns how many found a place. */
export function layDown({ stacks, putBy }: Ground, item: Carrying, from: Point, area: string | undefined, canLie: CanLie, sharesOf: (laid: number) => Share[], reach?: number): number {
  const before = lying(stacks.values(), item.kind);
  const laid = settle(stacks, item, from, area, canLie, reach);
  if (putBy) noteLaid(putBy, before, stacks.values(), item.kind, sharesOf(laid));
  return laid;
}

/** Takes a stack off its tile, to be laid down elsewhere: whose the next so many of it are (`layDown`). */
export function takeUp({ stacks, putBy = new Map() }: Ground, { id, kind, count }: Stack): (laid: number) => Share[] {
  stacks.delete(id);
  let there = count;
  return (laid) => {
    const shares = noteTaken(putBy, id, kind, there, laid);
    there -= laid;
    return shares;
  };
}

/** Moves a stack off its tile to the nearest ground from `to` on that can take it, in an area. What finds no place stays. */
export function moveStack(ground: Ground, stack: Stack, to: Point, area: string | undefined, canLie: CanLie) {
  const left = stack.count - layDown(ground, stack, to, area, canLie, takeUp(ground, stack));
  if (left > 0) ground.stacks.set(stack.id, { ...stack, count: left });
}
