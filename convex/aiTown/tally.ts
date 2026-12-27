// A list of goods, as a store has them or the town keeps them (town-p59.6): what is put into it, and taken out of it. Goods of
// a kind are alike, so they join as one entry (`together`, stacks.ts). Tools are not, for each has its own wear: every one is
// an entry of its own, and nothing here joins two of them, or says how worn some of them are together.
//
// Both work on plain data, and change nothing: they answer with the list as it is then.
import { Carrying, told, together } from './stacks';
import { isTool } from './tools';
import { wearWord } from './wear';

/** The least worn first, which is taken out first. */
export const leastWorn = (tools: Carrying[]) => [...tools].sort((a, b) => (a.wear ?? 0) - (b.wear ?? 0));

/** So many tools of a kind, each by itself; other goods as they are, as one. */
export const apart = (item: Carrying): Carrying[] => (isTool(item.kind) ? Array.from({ length: item.count }, () => together(item.kind, { ...item, count: 1 })) : item.count > 0 ? [item] : []);

const ofKind = (items: Carrying[], kind: string) => items.filter((i) => i.kind === kind);
export const countOf = (items: Carrying[], kind: string) => ofKind(items, kind).reduce((sum, i) => sum + i.count, 0);

/** The list with something put into it. */
export function addTo(items: Carrying[], item: Carrying): Carrying[] {
  if (item.count <= 0) return items;
  if (isTool(item.kind)) return [...items, ...apart(item)];
  const there = items.find((i) => i.kind === item.kind);
  return [...items.filter((i) => i !== there), together(item.kind, there, item)];
}

/** Takes up to `count` of a kind out of it, the least worn tools first. `taken`: each tool by itself. */
export function takeFrom(items: Carrying[], kind: string, count: number): { taken: Carrying[]; left: Carrying[] } {
  const taken: Carrying[] = [];
  const left = new Map(items.map((i) => [i, i.count]));
  let more = count;
  for (const item of leastWorn(ofKind(items, kind))) {
    const n = Math.min(more, item.count);
    if (!n) break;
    taken.push({ ...item, count: n });
    left.set(item, item.count - n);
    more -= n;
  }
  return { taken, left: items.flatMap((i) => (left.get(i) === i.count ? [i] : left.get(i) ? [{ ...i, count: left.get(i)! }] : [])) };
}

/** Tools of one kind to whoever has them, with how many are nearly worn out: "3 wooden axes (1 nearly worn out)". */
export function toolsTold(tools: Carrying[]): string {
  const [{ kind }] = tools;
  const worn = tools.filter((t) => wearWord(t.wear)).length;
  return `${told({ kind, count: tools.length })}${worn ? ` (${worn === tools.length ? '' : `${worn} `}nearly worn out)` : ''}`;
}
