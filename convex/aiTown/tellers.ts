// What players are told of the kinds of thing that came with building (epics town-b4k to town-mzt): in `look`, in what
// `look <thing>` says of one, and where a refusal points to one. A row for each kind, which its own module writes:
// `thingsInView` (things.ts) asks it here, and says itself where the thing is. A kind with no row, and none in
// `thingsInView`, is told to nobody. From which contract each is told is in toldKinds.ts.
import type { Actor } from './actor';
import { tellBuilding, tellSite, tellUpkeep, workbenchText } from './buildTellers';
import { BUILDING_SITE, WORKBENCH } from './builds';
import { goodsIn, knowsTaken, planPut } from './containers';
import { closedTo } from './equipment';
import { planMine } from './mining';
import type { Placed } from './placed';
import { foodsMade, planMake } from './recipes';
import { knowsStack } from './stacks';
import type { ThingDef, ThingState } from './things';
import type { WearWord } from './wear';

/** Who looks, and what a teller may go by. */
export type LookOn = {
  viewer: Actor;
  states: Map<string, ThingState>;
  /** What players have put up, by its id: whose it is, its site, its price. */
  placed: ReadonlyMap<string, Placed>;
  /** The contract of their CLI. */
  contract: string | undefined;
  inReach: boolean;
  /** Whether they can use their hands, and whether they could begin what takes time. */
  hands: boolean;
  free: boolean;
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
  /** The kinds of goods in it, never how many. */
  holds?: string[];
  /** What can be done there now, as the words after `town`. */
  actions?: string[];
  /** What `look <thing>` says of it besides. */
  detail?: string;
};
export type Teller = (thing: ThingDef, on: LookOn) => ThingTold;

/** Of a furnace and an anvil (town-beo.7): what is in it, whose it is, if another's, and what could be made there now, by name. A refusal never tells what that takes, and neither does this. */
const tellSmithy =
  (doing: 'smelting' | 'forging', verb: string): Teller =>
  (thing, on) => {
    const { viewer, states, placed, contract, hands, free } = on;
    const { actions, ...upkeep } = tellUpkeep(thing, on);
    const closed = closedTo(placed, viewer.human);
    const { owner } = closed(thing) ?? {};
    const canPut = hands && planPut([thing], states, viewer, undefined, undefined, (container, kind) => knowsTaken(contract, container, kind)).ok;
    const can = free ? foodsMade(doing, (kind) => knowsStack(contract, kind)).filter((makes) => planMake(makes, [thing], states, viewer, () => undefined, () => undefined, 1, closed).ok) : [];
    return {
      ...(owner ? { text: `Only ${owner.name} can use it.` } : {}),
      holds: goodsIn(states, thing, contract),
      ...upkeep,
      actions: [...(canPut ? [`put ${thing.kind}`] : []), ...can.map((makes) => `${verb} ${makes}`), ...actions],
    };
  };
/** Of a rock (town-beo.6). A mined one is told of as rubble (`withRubble`, mining.ts). */
const tellRock: Teller = (thing, { viewer, states, free }) => ({ state: 'can be mined', actions: free && planMine([thing], states, viewer, () => undefined).ok ? ['mine'] : [] });

export const TELLERS: Record<string, Teller> = {
  [BUILDING_SITE]: tellSite,
  smithy: tellBuilding,
  sawmill: tellBuilding,
  mill: tellBuilding,
  bakery: tellBuilding,
  // For anyone to use, whoever built it (town-p59.8). What can be made there now, of what they carry.
  [WORKBENCH]: (thing, on) => {
    const { viewer, states, contract, free } = on;
    const { actions, ...upkeep } = tellUpkeep(thing, on);
    const making = free ? foodsMade('toolmaking', (kind) => knowsStack(contract, kind)).flatMap((tool) => (planMake(tool, [thing], states, viewer, () => undefined, () => undefined).ok ? [`make ${tool}`] : [])) : [];
    return { text: workbenchText(thing, on), ...upkeep, actions: [...making, ...actions] };
  },
  // What is on it is townMap.ts's.
  'town map': (_, { inReach, hands }) => ({ text: 'The whole town is on it, by its cells.', actions: inReach && hands ? ['read map'] : [] }),
  'copper rock': tellRock,
  'iron rock': tellRock,
  rubble: () => ({ state: 'mined out, growing back' }),
  furnace: tellSmithy('smelting', 'smelt'),
  anvil: tellSmithy('forging', 'make'),
  // Only that it is there, and where: what can be done at it comes with selling (town-beo.21).
  counter: () => ({}),
};
