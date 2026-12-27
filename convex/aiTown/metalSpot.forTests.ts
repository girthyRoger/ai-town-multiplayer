// For tests only (not deployed, as its name has more than one dot): the busy spot (busySpot.forTests.ts) with a furnace, an
// anvil and rocks in reach of Tess, for what players are told of them (epics town-beo, town-r1r).
import type { busySpot } from './busySpot.forTests';
import type { SerializedPlayer } from './player';

type Spot = Awaited<ReturnType<typeof busySpot>>;
type Amounts = Record<string, number>;
/** `owner`: whose smithy they are fitted into; `rocks`: their kinds, in a row; `mined`: the first of them is rubble. */
type More = { owner?: string; furnace?: Amounts; anvil?: Amounts; rocks?: string[]; mined?: boolean };

const WHERE = [[40, 20], [40, 21], [40, 22]];
export async function metalSpot(spot: Spot, own: Partial<SerializedPlayer> = {}, { owner = 'Tess', furnace = {}, anvil = {}, rocks = ['copper rock', 'copper rock', 'iron rock'], mined = false }: More = {}) {
  await spot.change('Tess', own);
  const holds = (amounts: Amounts) => Object.entries(amounts).map(([kind, count]) => ({ kind, count }));
  // A smithy of the owner's that is not finished, far off, so that what is fitted into it stands out here, where the others are.
  await spot.putUp({ id: 'smithy:1,1', kind: 'smithy', x: 1, y: 1, owner: { character: spot.characterOf(owner), name: owner }, site: { brought: [], done: 0 } });
  await spot.putUp({ id: 'furnace:38,20', kind: 'furnace', x: 38, y: 20, area: 'smithy:1,1', state: { holds: holds(furnace) } });
  await spot.putUp({ id: 'anvil:39,20', kind: 'anvil', x: 39, y: 20, area: 'smithy:1,1', state: { holds: holds(anvil) } });
  const [map] = await spot.db.query('maps').collect();
  const added = rocks.map((kind, i) => ({ id: `rock:${i}`, kind, cells: [WHERE[i]] }));
  await spot.db.patch(map._id, { things: [...map.things, ...added] });
  if (mined) await spot.setWorld({ things: [{ id: 'rock:0', minedFor: 5 }] });
  return spot;
}
