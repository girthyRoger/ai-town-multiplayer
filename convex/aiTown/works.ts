// Every kind of timed work, a row each (town-p59): what a player does with their hands for a while, one thing at a time,
// until it is done or something ends it. What a kind needs all over the town follows from its row: the commitment it is
// told as, what gets through to someone at it (commitment.ts), the event that tells its end and who is told of it
// (eventLog.ts), the first contract with a word for it (crafting.ts), and that its command ends a wait and a way into a
// group (game.ts).
//
// This is data alone, and imports nothing but the contracts, so that anything can read it.
import { FARMING_CONTRACT, FIELDS_CONTRACT, FIRE_CONTRACT, FISHING_CONTRACT, FURNITURE_CONTRACT, NEW_TOWN_CONTRACT, SAWMILL_CONTRACT, SMITHY_CONTRACT, TOOLS_CONTRACT, WOOD_CONTRACT } from '../contract';

/** The trades there are (practice.ts): whoever has one is quicker at all work of it. */
export type Trade = 'farmer' | 'fisher' | 'woodcutter' | 'smith' | 'builder' | 'baker' | 'cook';

type WorkDef = {
  /** The field of a player (actor.ts) that has it while they are at it. */
  on: 'tilling' | 'farming' | 'crafting';
  /** Whose trade it is. */
  trade: Trade;
  /** The command that begins it, as the engine is sent it. No two have the same: what is queued is told by its command. */
  input: string;
  commitment: string;
  /** The event that tells its end: of all that came with or after building, `worked`, which says what they did. */
  ended: string;
  /** The first contract with a word for it. */
  since: string;
  /** It is making goods by a recipe (recipeTable.ts). */
  makes?: true;
  /**
   * It takes them from cell to cell, so a talk ends it. All other work goes on through one, a new kind too: they stay where they are
   * for that, and whoever they talk with comes to them (conversation.ts, `planMeeting`).
   */
  walks?: true;
};

export const WORKS = {
  tilling: { on: 'tilling', trade: 'farmer', input: 'till', commitment: 'till', ended: 'tilled', since: FARMING_CONTRACT, walks: true },
  planting: { on: 'farming', trade: 'farmer', input: 'plant', commitment: 'plant', ended: 'planted', since: FARMING_CONTRACT, walks: true },
  harvesting: { on: 'farming', trade: 'farmer', input: 'harvest', commitment: 'harvest', ended: 'harvested', since: FARMING_CONTRACT, walks: true },
  watering: { on: 'farming', trade: 'farmer', input: 'water', commitment: 'water', ended: 'watered', since: FIELDS_CONTRACT, walks: true },
  milling: { on: 'crafting', trade: 'baker', input: 'mill', commitment: 'mill', ended: 'milled', since: FARMING_CONTRACT },
  baking: { on: 'crafting', trade: 'baker', input: 'bake', commitment: 'bake', ended: 'baked', since: FARMING_CONTRACT, makes: true },
  fishing: { on: 'crafting', trade: 'fisher', input: 'fish', commitment: 'fish', ended: 'fished', since: FISHING_CONTRACT },
  chopping: { on: 'crafting', trade: 'woodcutter', input: 'chop', commitment: 'chop', ended: 'chopped', since: WOOD_CONTRACT },
  cooking: { on: 'crafting', trade: 'cook', input: 'cook', commitment: 'cook', ended: 'cooked', since: FIRE_CONTRACT, makes: true },
  // `build` holds the ground for a building; this is the work on it.
  building: { on: 'crafting', trade: 'builder', input: 'work', commitment: 'build', ended: 'worked', since: TOOLS_CONTRACT },
  repairing: { on: 'crafting', trade: 'builder', input: 'repair', commitment: 'repair', ended: 'worked', since: NEW_TOWN_CONTRACT },
  toolmaking: { on: 'crafting', trade: 'builder', input: 'make', commitment: 'make', ended: 'worked', since: TOOLS_CONTRACT, makes: true },
  mining: { on: 'crafting', trade: 'smith', input: 'mine', commitment: 'mine', ended: 'worked', since: SMITHY_CONTRACT },
  smelting: { on: 'crafting', trade: 'smith', input: 'smelt', commitment: 'smelt', ended: 'worked', since: SMITHY_CONTRACT, makes: true },
  forging: { on: 'crafting', trade: 'smith', input: 'forge', commitment: 'forge', ended: 'worked', since: SMITHY_CONTRACT, makes: true },
  sawing: { on: 'crafting', trade: 'woodcutter', input: 'saw', commitment: 'saw', ended: 'worked', since: SAWMILL_CONTRACT, makes: true },
  // Furniture, at a workbench.
  woodworking: { on: 'crafting', trade: 'builder', input: 'woodwork', commitment: 'woodwork', ended: 'worked', since: FURNITURE_CONTRACT, makes: true },
  gutting: { on: 'crafting', trade: 'fisher', input: 'gut', commitment: 'gut', ended: 'worked', since: SMITHY_CONTRACT, makes: true },
} as const satisfies Record<string, WorkDef>;

export type WorkKind = keyof typeof WORKS;
type Of<Field extends keyof WorkDef, Value> = { [W in WorkKind]: (typeof WORKS)[W] extends { [F in Field]: Value } ? W : never }[WorkKind];
/** The work of making goods by a recipe. */
export type Make = Of<'makes', true>;
/** The work on the soil. */
export type SoilWork = Of<'on', 'tilling' | 'farming'>;

export const WORK_KINDS = Object.keys(WORKS) as WorkKind[];
/** One column of the table, by kind of work. */
export const eachWork = <Column extends 'commitment' | 'ended' | 'since'>(column: Column) =>
  Object.fromEntries(WORK_KINDS.map((work) => [work, WORKS[work][column]])) as { [W in WorkKind]: (typeof WORKS)[W][Column] };
/** The commands that begin work. */
export const WORK_INPUTS: string[] = WORK_KINDS.map((work) => WORKS[work].input);
export const isWork = (activity: string): activity is WorkKind => Object.hasOwn(WORKS, activity);
/** Whether some work goes on while they talk. */
export const goesOnTalking = (work: WorkKind) => !('walks' in WORKS[work]);
