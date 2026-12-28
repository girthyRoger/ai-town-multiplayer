// What the town itself has on its board while the public house is boarded up (publicHouse.ts): how it is mended, and how to eat on the
// first day without what is in it. The map of the town and the bookshelf, which would tell that, are behind the boards. It goes as
// the house is opened. No amounts but the two that are told in full everywhere: this mending's and a campfire's.
import { FIRE_CONTRACT, TOOLS_CONTRACT, knows } from '../contract';
import { BUILDS } from './builds';
import { STAND } from './buyers';
import { cellText } from './cells';
import { FIRE_PIT } from './fires';
import { boardedText, isBoarded } from './publicHouse';
import { FISHING_SPOT } from './reach';
import { WOOD } from './stacks';
import { BERRY_BUSH, type ThingState } from './things';
import type { SerializedWorldMap } from './worldMap';

export type BoardedSection = { kind: 'boarded'; text: string; lines: string[] };

/** Told from the town as it is now; nothing once it is open. */
export function boardedSection(states: ReadonlyMap<string, ThingState>, map: Pick<SerializedWorldMap, 'things'> | null, contract: string | undefined): BoardedSection | undefined {
  if (!isBoarded(states)) return undefined;
  /** Those of a kind out in the town, each by a cell of it. */
  const at = (kind: string) => (map?.things ?? []).filter((t) => t.kind === kind && t.area === undefined).map(({ cells: [[x, y]] }) => cellText({ x, y })).join(', ');
  const [bushes, spots, stands] = [at(BERRY_BUSH), at(FISHING_SPOT), at(STAND)];
  const fire = knows(contract, TOOLS_CONTRACT) ? `a campfire, which anyone can build of ${BUILDS[FIRE_PIT].takes[WOOD]} wood` : 'a fire pit';
  return {
    kind: 'boarded',
    text: `From the town: ${boardedText(states, contract)}`,
    lines: [
      'Wood is cut from any tree, with bare hands.',
      ...(bushes ? [`Berries grow on bushes, for anyone to eat: ${bushes}.`] : []),
      ...(spots && knows(contract, FIRE_CONTRACT) ? [`Fish are caught at the fishing spots, with no tool: ${spots}. Raw fish is cooked at ${fire}.`] : []),
      ...(stands ? [`For coins, the stand buys what you bring: ${stands}.`] : []),
    ],
  };
}
