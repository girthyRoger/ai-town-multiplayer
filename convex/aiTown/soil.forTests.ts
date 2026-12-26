// For tests only (not deployed, as its name has more than one dot).
import { Owner, Plot, cellIn, plotOf } from './soil';

/** A cell of soil in a state, somebody's. */
export const plotIn = (x: number, y: number, state: Parameters<typeof cellIn>[0], crop: string, character?: string, name = character ?? ''): Plot =>
  plotOf(x, y, cellIn(state, crop)!, character === undefined ? undefined : ({ character, name } satisfies Owner));
