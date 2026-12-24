import type { Point } from '../util/types';
import type { MaybeOut } from './rest';
import type { Carrying } from './stacks';

/**
 * Who acts, as the rules on plain data see them (town-gko.1): where they are, the room they are in
 * (absent: out in the town), what they carry, their coins, their character (`characters` id, of a CLI
 * player only), and whether they are out cold. A player in the engine and one in the saved world both are one.
 */
export type Actor = {
  position: Point;
  inside?: string;
  carrying?: Carrying;
  /** On a chair: where they get up to, and put things down. */
  seat?: { beside: Point };
  coins?: number;
  human?: string;
} & MaybeOut;
