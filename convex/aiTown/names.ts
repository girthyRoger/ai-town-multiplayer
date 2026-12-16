// How players are named to players (town-j75). A player is told other players' names, never their
// engine ids ("p:94" means nothing to a player, who can't act on it). Every name a player reads
// (look, events, command results and refusals) is looked up here; one that can't be found reads
// "someone", as a player out of view does.

/** What a player is called when this player can't know who it is. */
export const SOMEONE = 'someone';

type Lookup =
  | ReadonlyMap<string, { name: string }>
  | ((playerId: string) => { name: string } | null | undefined);

/** The name a player is told for `playerId`: their name, or "someone", never the id. */
export function playerName(lookup: Lookup, playerId: string): string {
  const found = typeof lookup === 'function' ? lookup(playerId) : lookup.get(playerId);
  return found?.name || SOMEONE;
}
