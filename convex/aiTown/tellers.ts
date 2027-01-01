// What players are told of the kinds of thing that came with building (epics town-b4k to town-mzt): in `look`, in what
// `look <thing>` says of one, and where a refusal points to one. A row for each kind, which its own module writes:
// `thingsInView` (things.ts) asks it here, and says itself where the thing is. A kind with no row, and none in
// `thingsInView`, is told to nobody. From which contract each is told is in toldKinds.ts.
import type { Actor } from './actor';
import { tellBuilding, tellShelter, tellSite, tellUpkeep, workbenchText, tellRunDown } from './buildTellers';
import { RUN_DOWN_HOUSE } from './publicHouse';
import { BUILDING_SITE, LEAN_TO, STRAW_BED, WORKBENCH } from './builds';
import { roomFor } from './belt';
import { planMill } from './crafting';
import { PICKLING_BARREL, SALTING_BARREL, curingText } from './curing';
import { aThing, capital } from './names';
import { tellCounter } from './counterWords';
import type { Shelves } from './shelves';
import { fireShown, isLit } from './fires';
import { COUNTER, MILLSTONE, SAW_BENCH } from './fittings';
import { whoseText } from './furnishing';
import { newPieces } from './furniture';
import { goodsIn, knowsTaken, planPut } from './containers';
import { CAN_BE_MINED, planMine } from './mining';
import type { Merchant, TreatOffer } from './merchant';
import { MERCHANT, MERCHANT_HORSE } from './merchantPlace';
import { tellMerchant } from './merchantTeller';
import type { Placed } from './placed';
import { foodsMade, planMake } from './recipes';
import type { FeeDue, LettingOf } from './rents';
import { knowsStack } from './stacks';
import type { ThingDef, ThingState } from './things';
import type { WearWord } from './wear';
import type { CounterView } from './counterWords';

/** Who looks, and what a teller may go by. */
export type LookOn = {
  viewer: Actor;
  states: Map<string, ThingState>;
  /** What players have put up, by its id: whose it is, its site, its price. */
  placed: ReadonlyMap<string, Placed>;
  /** How what is let stands to them (rents.ts). */
  lettingOf: LettingOf;
  /** Who is asleep in a bed. */
  sleeperOf?: (bed: string) => string | undefined;
  /** What characters have on counters (counters.ts). */
  counters: Shelves;
  /** The visiting merchant, if they are there (merchant.ts). */
  merchant?: Merchant;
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
  /** How long a fire that is lit will burn. */
  burns?: string;
  /** All that `look` says of it besides where it is, as a sentence. */
  text?: string;
  /** What its owner asks for the use of it, in coins. */
  price?: number;
  wear?: WearWord;
  /** The kinds of goods in it, never how many. */
  holds?: string[];
  /** What is for sale, wanted and waiting there, of a counter in reach. */
  counter?: CounterView;
  /** What the merchant sells, to whoever is next to them. */
  wares?: TreatOffer[];
  /** What can be done there now, as the words after `town`. */
  actions?: string[];
  /** What `look <thing>` says of it besides. */
  detail?: string;
};
export type Teller = (thing: ThingDef, on: LookOn) => ThingTold;

/** Of a furnace and an anvil (town-beo.7): what is in it, and what could be made there now, by name. A refusal never tells what that takes, and neither does this. */
const tellSmithy =
  (doing: 'smelting' | 'forging', verb: string): Teller =>
  (thing, on) => {
    const { viewer, states, contract, hands, free, feeDue } = on;
    const { actions, ...upkeep } = tellUpkeep(thing, on);
    const canPut = hands && planPut([thing], states, viewer, undefined, undefined, (container, kind) => knowsTaken(contract, container, kind), undefined, feeDue).ok;
    const can = free ? foodsMade(doing, (kind) => knowsStack(contract, kind)).filter((makes) => planMake(makes, [thing], states, viewer, () => undefined, feeDue).ok) : [];
    return {
      // Whether a furnace is still hot; that it is not says nothing, as smelting lights it.
      ...(isLit(states, thing) ? { state: 'lit', burns: fireShown(states, thing).burns } : {}),
      holds: goodsIn(states, thing, contract),
      ...upkeep,
      actions: [...(canPut ? [`put ${thing.kind}`] : []), ...can.map((makes) => `${verb} ${makes}`), ...actions],
    };
  };
/** Of a rock (town-beo.6). A mined one is told of as rubble (`withRubble`, mining.ts). */
const tellRock: Teller = (thing, { viewer, states, free }) => ({ state: CAN_BE_MINED, actions: free && planMine([thing], states, viewer, () => undefined).ok ? ['mine'] : [] });

/** Of a barrel where things are kept in salt (curing.ts): whose it is, how much of what is in it, and what of that they could take out. */
const tellCuring: Teller = (thing, on) => {
  const { viewer, states, placed, contract, hands, inReach } = on;
  const { owner } = placed.get(thing.id) ?? {};
  const { actions, ...upkeep } = tellUpkeep(thing, on);
  const held = states.get(thing.id)?.holds ?? [];
  const canPut = hands && planPut([thing], states, viewer, undefined, undefined, (container, kind) => knowsTaken(contract, container, kind)).ok;
  const takes = hands && inReach && owner && owner.character === viewer.human ? held.filter(({ kind }) => roomFor(viewer, kind).ok).map(({ kind }) => `grab ${kind}`) : [];
  return {
    text: `${capital(owner ? (owner.character === viewer.human ? `your ${thing.kind}` : `${owner.name}'s ${thing.kind}`) : `${aThing(thing.kind)} that is nobody's`)}. ${curingText(thing.kind, held, states.get(thing.id)?.curing)}`,
    ...upkeep,
    actions: [...(canPut ? [`put ${thing.kind}`] : []), ...takes, ...actions],
  };
};

export const TELLERS: Record<string, Teller> = {
  [BUILDING_SITE]: tellSite,
  [RUN_DOWN_HOUSE]: tellRunDown,
  smithy: tellBuilding,
  sawmill: tellBuilding,
  mill: tellBuilding,
  bakery: tellBuilding,
  house: tellBuilding,
  [STRAW_BED]: tellShelter,
  [LEAN_TO]: tellShelter,
  // For anyone to use, whoever built it (town-p59.8). What can be made there now, of what they carry.
  [WORKBENCH]: (thing, on) => {
    const { viewer, states, contract, hands, free } = on;
    const { actions, ...upkeep } = tellUpkeep(thing, on);
    const holds = goodsIn(states, thing, contract);
    const canPut = hands && planPut([thing], states, viewer, undefined, undefined, (container, kind) => knowsTaken(contract, container, kind)).ok;
    const making = free ? (['toolmaking', 'woodworking'] as const).flatMap((doing) => foodsMade(doing, (kind) => knowsStack(contract, kind))).flatMap((tool) => (planMake(tool, [thing], states, viewer, () => undefined, () => undefined).ok ? [`make ${tool}`] : [])) : [];
    return { text: workbenchText(thing, on), ...(holds.length ? { holds } : {}), ...upkeep, actions: [...(canPut ? [`put ${WORKBENCH}`] : []), ...making, ...actions] };
  },
  // For anyone to put things in, and for its owner to take all out of.
  [SALTING_BARREL]: tellCuring,
  [PICKLING_BARREL]: tellCuring,
  // Where its owner lets them, or they have paid for today (town-r1r).
  [SAW_BENCH]: (thing, on) => {
    const { viewer, states, contract, free, feeDue } = on;
    const { actions, ...upkeep } = tellUpkeep(thing, on);
    const canSaw = free && foodsMade('sawing', (kind) => knowsStack(contract, kind)).some((makes) => planMake(makes, [thing], states, viewer, () => undefined, feeDue).ok);
    return { text: 'Logs are sawn into planks here.', ...upkeep, actions: [...(canSaw ? ['saw'] : []), ...actions] };
  },
  [MILLSTONE]: (thing, on) => {
    const { viewer, states, free, feeDue } = on;
    const { actions, ...upkeep } = tellUpkeep(thing, on);
    return { text: 'Wheat is ground into flour here.', ...upkeep, actions: [...(free && planMill([thing], viewer, feeDue, states).ok ? ['mill'] : []), ...actions] };
  },
  // What is on it is townMap.ts's.
  'town map': (_, { inReach, hands }) => ({ text: 'The whole town is on it, by its cells.', actions: inReach && hands ? ['read map'] : [] }),
  'copper rock': tellRock,
  'iron rock': tellRock,
  rubble: () => ({ state: 'mined out, growing back' }),
  furnace: tellSmithy('smelting', 'smelt'),
  anvil: tellSmithy('forging', 'make'),
  [COUNTER]: (thing, on) => tellCounter(thing, on),
  [MERCHANT]: tellMerchant,
  [MERCHANT_HORSE]: () => ({ text: 'It carries what Gideon the merchant sells.' }),
  // Whose it is. A bed and a chest are told of in thingsInView, where taking up any piece is offered.
  ...Object.fromEntries(newPieces().map((kind): [string, Teller] => [kind, (thing, { viewer, placed }) => whoseText(placed, thing, viewer)])),
};
