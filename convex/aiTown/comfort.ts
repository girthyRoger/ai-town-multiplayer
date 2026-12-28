// How good a home is (town-eno.27), in one word: by which kinds of comfort are in a building that has places for furniture, each
// counted once. It is judged as it stands now, and for whoever sleeps in a bed of it as they fall asleep (Player.fallAsleep): a
// night slept out there leaves the feeling of its word, for its owner and a guest alike.
//
// The rules here work on plain data, as in stacks.ts, so that the engine, the player API and the page decide in the same way.
import { buildingOf, isUpstairs } from './areas';
import { BUILDS, homeSpotsOf } from './builds';
import { hasFire, isLit } from './fires';
import { FURNITURE, PlaceFor, isFurniture } from './furniture';
import type { TimedKind } from './mood';
import type { Placed } from './placed';
import type { ThingState } from './things';
import { WORN_OUT } from './wear';

/** From the least up. */
export const HOME_WORDS = ['bare', 'plain', 'comfortable', 'fine'] as const;
export type HomeWord = (typeof HOME_WORDS)[number];
/** The feeling that a night in it leaves; of a bare one, none. */
export const HOME_FEELS: Partial<Record<HomeWord, TimedKind>> = { plain: 'plainHome', comfortable: 'comfortableHome', fine: 'fineHome' };

/** What each kind of comfort is made of: the pieces of furniture that have all to be there. The other one is warmth, a lit fire. */
const COMFORTS: Record<string, PlaceFor[]> = {
  bed: ['bed'],
  table: ['table', 'chair'],
  light: ['light'],
  decoration: ['decoration'],
  storage: ['chest'],
};
const WARMTH = 'warmth';
/** How many kinds there are. */
const ALL = Object.keys(COMFORTS).length + 1;
/** With a bed, how many other kinds make it comfortable; and with all of them, how many better pieces make it fine. Trial numbers. */
const COMFORTABLE_WITH = 2;
const FINE_WITH = 3;
/** The buildings that can be fine; a workshop is comfortable at most. */
const CAN_BE_FINE = ['house'];

/** The word for a building of a kind. `kinds`: the kinds of comfort in it; `better`: how many of them are of a better piece. */
export function wordFor(building: string, kinds: ReadonlySet<string>, better: number): HomeWord {
  if (!kinds.has('bed')) return 'bare';
  if (kinds.size === ALL && better >= FINE_WITH && CAN_BE_FINE.includes(building)) return 'fine';
  return kinds.size > COMFORTABLE_WITH ? 'comfortable' : 'plain';
}

/** The word for a building as it is now; undefined: it is no home, as it has no place for a bed. */
export function homeWordOf(placed: ReadonlyMap<string, Placed>, states: Map<string, ThingState>, building: string | undefined): HomeWord | undefined {
  const home = building === undefined ? undefined : placed.get(building);
  if (!home || home.site || !homeSpotsOf(home.kind).length) return undefined;
  // What is worn out does nothing for a home until it is repaired, and nothing does in a building that is.
  const isWornOut = ({ id }: Placed) => (states.get(id)?.wear ?? 0) >= WORN_OUT;
  if (isWornOut(home)) return 'bare';
  const inIt = [...placed.values()].filter((p) => p.area === building && !p.site);
  const pieces = inIt.filter((p) => isFurniture(p.kind) && !isWornOut(p)).map((p) => FURNITURE[p.kind]);
  const there = Object.entries(COMFORTS).filter(([, needs]) => needs.every((goes) => pieces.some((p) => p.goes === goes)));
  const kinds = new Set(there.map(([kind]) => kind));
  if (inIt.some((p) => hasFire(p.kind) && isLit(states, p))) kinds.add(WARMTH);
  return wordFor(home.kind, kinds, there.filter(([, needs]) => pieces.some((p) => p.better && needs.includes(p.goes))).length);
}

/** The building whose home an area is; undefined: it is none, as the workshop under one (town-1cf.2). */
export function homeAt(placed: ReadonlyMap<string, Placed>, area: string | undefined): string | undefined {
  const building = buildingOf(area);
  const { upper } = BUILDS[placed.get(building ?? '')?.kind ?? ''] ?? {};
  return !upper || isUpstairs(area) ? building : undefined;
}
/** The word for the home that an area is. */
export const homeWordIn = (placed: ReadonlyMap<string, Placed>, states: Map<string, ThingState>, area: string | undefined) => homeWordOf(placed, states, homeAt(placed, area));

/** "a comfortable home" */
export const homeText = (word: HomeWord) => `a ${word} home`;
