// A piece of furniture that someone brought into a building of another's (town-eno.31) is taken out for them, and not by them: by whose
// the building is, once they let them have it there no longer, or with the building as it is taken down. The town keeps it for them
// at the board (kept.ts), as worn as it was, with what they had in it, if it is a chest.
import type { Town } from './command';
import { isFurniture } from './furniture';
import { keepGoods } from './kept';
import { isBrought } from './permissions';
import { Placed, removePlaced } from './placed';
import type { Owner } from './soil';
import { wearCarried } from './upkeep';

/** `by`: whose building it was in, by name, as they took it out; absent: the building was taken down. */
export type PutAway = { what: 'putAway'; character: string; piece: string; by?: string; full?: true };

/** Whether a piece is kept for someone as what it stands in goes. */
export const isPutAway = (piece: Placed): piece is Placed & { owner: Owner } => !piece.site && isFurniture(piece.kind) && isBrought(piece);

/** Does it: it is gone from where it stood. Whoever calls it has the map joined again. */
export function putAway({ world }: Pick<Town, 'world'>, { id, kind, owner: { character } }: Placed & { owner: Owner }, by?: string): PutAway {
  const inIt = [...world.stores.values()].filter((s) => s.store === id).flatMap((s) => s.items);
  for (const goods of [{ kind, count: 1, ...wearCarried(world.things, id) }, ...inIt]) keepGoods(world.kept, character, goods);
  removePlaced(world, id);
  return { what: 'putAway', character, piece: kind, ...(by === undefined ? {} : { by }), ...(inIt.length ? { full: true } : {}) };
}
