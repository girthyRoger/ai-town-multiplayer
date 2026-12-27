import type { api } from '../convex/_generated/api';
import type { FunctionReturnType } from 'convex/server';
import type { Clock } from '../convex/aiTown/clock';
import { passedShelf } from '../convex/aiTown/shelves';

/** What the page is sent of the counters: what each character has on one, as of a moment of the town's clock. */
type CountersSent = FunctionReturnType<typeof api.world.countersNow>;

/** What is for sale and wanted on one counter now, by whom (town-beo.21): the time since it was sent has passed, so what has spoiled is gone. */
export const shelvesOn = (sent: CountersSent, counter: string, clock: Clock | undefined) =>
  sent
    .filter((shelf) => shelf.counter === counter)
    // What waits there is not sent, and who it is of by name alone.
    .map(({ name, ...shelf }) => ({ name, ...passedShelf({ ...shelf, who: { character: name, name }, waiting: [] }, (clock?.time ?? 0) - shelf.asOf) }))
    .filter(({ wares, orders }) => wares.length || orders.length);
