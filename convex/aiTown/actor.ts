import type { Point, Vector } from '../util/types';
import type { Body } from './body';
import type { Commitment } from './commitment';
import type { Crafting } from './crafting';
import type { Farming, Tilling } from './farming';
import type { Practice } from './practice';
import type { Collapsed, MaybeOut } from './rest';
import type { Carrying } from './stacks';
import type { Eating } from './things';

/**
 * Who acts, as the rules on plain data see them (town-gko.1): where they are, the room they are in
 * (absent: out in the town), what they carry, their coins, their character (`characters` id, of a CLI
 * player only), and whether they are out cold; and what they are at, for a command that puts it down to begin
 * something else (work.ts). A player in the engine and one in the saved world both are one.
 */
export type Actor = {
  position: Point;
  inside?: string;
  carrying?: Carrying;
  /** The tools at hand, BELT of them at most (belt.ts). */
  belt?: Carrying[];
  /** On a chair: where they get up to, and put things down. */
  seat?: { thingId?: string; beside: Point };
  coins?: number;
  /** The game time in good spirits that they have had in the chapter, where that is what counts (chapter.ts). */
  goodTime?: number;
  /** Their trade, and the work it comes of, in a chapter in which there are any (practice.ts). */
  practice?: Practice;
  /** The books they have bought (books.ts). */
  books?: string[];
  human?: string;
  facing?: Vector;
  /** Where they walk, how fast, and why their last walk ended short. */
  pathfinding?: { atWork?: boolean };
  speed?: number;
  lastStop?: unknown;
  eating?: Eating;
  tilling?: Tilling;
  farming?: Farming;
  crafting?: Crafting;
  /** How warm they are, while a hard winter is on (cold.ts); absent: warm. */
  warmth?: { value: number; level?: number };
  /** What their body suffers from (body.ts); absent: their CLI knows of none. */
  body?: Body;
  /** Whom they carry, and who carries them (lifting.ts). */
  lifting?: string;
  liftedBy?: string;
  /** Of a CLI player: how full they are. */
  hunger?: { value?: number };
  /** What they set out to do, and why. */
  commitment?: Commitment;
  /** Asleep: in which bed, if in one. */
  sleep?: { thingId?: string };
  /** Too weak to stand; and in which bed, if someone laid them in one. */
  collapsed?: Collapsed;
} & MaybeOut;
