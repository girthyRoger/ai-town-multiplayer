// What salt keeps (town-0jt.7): gutted fish in a salting barrel and cabbage in a pickling barrel, each with a pinch of salt for every
// one. Nobody works at it: as soon as the two are in there together they are in salt, and CURES_IN later what has become of them lies in
// the same barrel, and never spoils. Whoever put in what was salted may take it out again, as of all that is put into a thing (putBy.ts);
// what is in salt already can't be taken.
//
// This is what there is of it, as plain data. What a barrel holds, and how time passes for it, is in containers.ts.
import { DAY_MS } from './clock';
import { listNames } from './names';
import { CABBAGE, GUTTED_FISH, PICKLED_CABBAGE, SALT, SALTED_FISH, told } from './stacks';

export const SALTING_BARREL = 'salting barrel';
export const PICKLING_BARREL = 'pickling barrel';

/** By what comes of it: of what, and in which barrel. */
export const CURES: Record<string, { of: string; at: string }> = {
  [SALTED_FISH]: { of: GUTTED_FISH, at: SALTING_BARREL },
  [PICKLED_CABBAGE]: { of: CABBAGE, at: PICKLING_BARREL },
};
/** Game time it is in salt. */
export const CURES_IN = DAY_MS;
/** How much food one of these barrels holds, salted or not, all together; and as much salt beside it. A trial number. */
export const CURING_HOLDS = 25;

/** What a kind of barrel makes; undefined: it is none of these. */
export const curedIn = (kind: string) => Object.keys(CURES).find((makes) => CURES[makes].at === kind);
export const isCuring = (kind: string) => curedIn(kind) !== undefined;
export const takenByCuring = (kind: string): Record<string, number> => {
  const makes = curedIn(kind)!;
  return { [CURES[makes].of]: CURING_HOLDS, [SALT]: CURING_HOLDS, [makes]: CURING_HOLDS };
};

/** Some that went in together: how many, and the game time until they are ready. */
export type Batch = { makes: string; count: number; left: number };

/** "about half a day" */
export const readyIn = (ms: number) => {
  const share = ms / CURES_IN;
  return share > 0.75 ? 'about a day' : share > 0.4 ? 'about half a day' : 'a few hours';
};
/** What is in one, to whoever sees it: "In it: 3 salted fish; 5 gutted fish in salt, ready in about half a day; 4 salt." */
export function curingText(kind: string, held: Array<{ kind: string; count: number }>, curing: Batch[] = []): string {
  const makes = curedIn(kind)!;
  const { of } = CURES[makes];
  const last = curing[curing.length - 1];
  const inSalt = curing.reduce((sum, b) => sum + b.count, 0);
  const has = (what: string) => held.filter((h) => h.kind === what && h.count > 0).map((h) => told(h));
  const parts = [...has(makes), ...(last ? [`${told({ kind: of, count: inSalt })} in salt, all ready in ${readyIn(last.left)}`] : []), ...has(of).map((t) => `${t} waiting for salt`), ...has(SALT)];
  return parts.length ? `In it: ${parts.join('; ')}.` : 'It is empty.';
}
/** "Gutted fish and salt": what goes in. */
export const curesText = (kind: string) => listNames([CURES[curedIn(kind)!].of, SALT]);
