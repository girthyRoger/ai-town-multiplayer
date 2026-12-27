import { isLit } from '../convex/aiTown/fires';
import type { ThingDef } from '../convex/aiTown/things';
import type { World } from '../convex/aiTown/world';
import type { WorkKind } from '../convex/aiTown/works';

// Who is at work at a thing, and whether a fire burns in it, as the page shows them (epics town-b4k, town-beo, town-mzt).

type Town = Pick<World, 'things' | 'players'>;

/** Whoever is at some work at a thing: a rock, a furnace. */
export const workerAt = ({ players }: Town, thingId: string, work: WorkKind) =>
  [...players.values()].find(({ crafting }) => {
    const at: { doing: string; thingId?: string } | undefined = crafting;
    return at?.doing === work && at.thingId === thingId;
  });

/** Whether a fire burns in a thing: it has wood in it that burns, or, of a furnace, someone smelts at it. */
export const isBurning = (town: Town, thing: Pick<ThingDef, 'id' | 'kind'>) => isLit(town.things, thing) || !!workerAt(town, thing.id, 'smelting');
