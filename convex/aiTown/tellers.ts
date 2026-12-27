// What players are told of the kinds of thing that came with building (epics town-b4k to town-mzt): in `look`, in what
// `look <thing>` says of one, and where a refusal points to one. A row for each kind, which its own module writes:
// `thingsInView` (things.ts) asks it here, and says itself where the thing is. A kind with no row, and none in
// `thingsInView`, is told to nobody. From which contract each is told is in toldKinds.ts.
import type { Actor } from './actor';
import { tellBuilding, tellSite } from './buildTellers';
import { BUILDING_SITE, WORKBENCH } from './builds';
import { planMill } from './crafting';
import { tellCounter } from './counterWords';
import type { Shelves } from './shelves';
import { COUNTER, MILLSTONE, SAW_BENCH } from './fittings';
import type { Placed } from './placed';
import { foodsMade, planMake } from './recipes';
import type { FeeDue, LettingOf } from './rents';
import { knowsStack } from './stacks';
import type { ThingDef, ThingState } from './things';
import type { WearWord } from './wear';

/** Who looks, and what a teller may go by. */
export type LookOn = {
  viewer: Actor;
  states: Map<string, ThingState>;
  /** What players have put up, by its id: whose it is, its site, its price. */
  placed: ReadonlyMap<string, Placed>;
  /** How what is let stands to them (rents.ts). */
  lettingOf: LettingOf;
  /** What characters have on counters (counters.ts). */
  counters: Shelves;
  /** The contract of their CLI. */
  contract: string | undefined;
  inReach: boolean;
  /** Whether they can use their hands, and whether they could begin what takes time. */
  hands: boolean;
  free: boolean;
  /** What is in the way of their using a thing: it is not let to them, or not paid for today (rents.ts). */
  feeDue: FeeDue;
  /** A player as they are told: "you", a name, or "someone" out of view. */
  who: (playerId: string) => string;
};
export type ThingTold = {
  state?: string;
  /** All that `look` says of it besides where it is, as a sentence. */
  text?: string;
  /** What its owner asks for the use of it, in coins. */
  price?: number;
  wear?: WearWord;
  /** What can be done there now, as the words after `town`. */
  actions?: string[];
  /** What `look <thing>` says of it besides. */
  detail?: string;
};
export type Teller = (thing: ThingDef, on: LookOn) => ThingTold;

export const TELLERS: Record<string, Teller> = {
  [BUILDING_SITE]: tellSite,
  smithy: tellBuilding,
  sawmill: tellBuilding,
  mill: tellBuilding,
  bakery: tellBuilding,
  house: tellBuilding,
  // For anyone to use, whoever built it (town-p59.8). What can be made there now, of what they carry.
  [WORKBENCH]: (thing, { viewer, states, contract, free }) => ({
    actions: free ? foodsMade('toolmaking', (kind) => knowsStack(contract, kind)).flatMap((tool) => (planMake(tool, [thing], states, viewer, () => undefined, () => undefined).ok ? [`make ${tool}`] : [])) : [],
  }),
  // Where its owner lets them, or they have paid for today (town-r1r).
  [SAW_BENCH]: (thing, { viewer, states, contract, free, feeDue }) => ({
    text: 'Logs are sawn into planks here.',
    actions: free && foodsMade('sawing', (kind) => knowsStack(contract, kind)).some((makes) => planMake(makes, [thing], states, viewer, () => undefined, feeDue).ok) ? ['saw'] : [],
  }),
  [MILLSTONE]: (thing, { viewer, free, feeDue }) => ({ text: 'Wheat is ground into flour here.', actions: free && planMill([thing], viewer, feeDue).ok ? ['mill'] : [] }),
  // What is on it is townMap.ts's.
  'town map': (_, { inReach, hands }) => ({ text: 'The whole town is on it, by its cells.', actions: inReach && hands ? ['read map'] : [] }),
  // Only that they are there, and where: what can be done at them comes with mining (town-beo.6).
  'copper rock': () => ({}),
  'iron rock': () => ({}),
  [COUNTER]: (thing, on) => tellCounter(thing, on),
};
