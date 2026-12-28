// How players are named to players (town-j75). A player is told other players' names, never their
// engine ids ("p:94" means nothing to a player, who can't act on it). Every name a player reads
// (look, events, command results and refusals) is looked up here; one that can't be found reads
// "someone", as a player out of view does.

/** What a player is called when this player can't know who it is. */
export const SOMEONE = 'someone';

/** The game itself, as the author of notices in a conversation (town-a6y). Not a player. */
export const TOWN_VOICE = 'The town';

/**
 * What stands for whoever it is, or for the game or its host, where the server's sentences have a name for others: "Somebody took
 * down the smithy", "Others paid you". No character is called so, nor by any other word that this module exports (reservedNames.ts).
 */
export const NO_NAMES: readonly string[] = ['you', 'they', 'them', 'somebody', 'no one', 'nobody', 'anyone', 'anybody', 'everyone', 'everybody', 'others', 'the host', 'the game'];

type Lookup =
  | ReadonlyMap<string, { name: string }>
  | ((playerId: string) => { name: string } | null | undefined);

/** The name a player is told for `playerId`: their name, or "someone", never the id. */
export function playerName(lookup: Lookup, playerId: string): string {
  if (playerId === TOWN_VOICE) return TOWN_VOICE;
  const found = typeof lookup === 'function' ? lookup(playerId) : lookup.get(playerId);
  return found?.name || SOMEONE;
}

/** "Ada, Bo and Rosa" */
export const listNames = (names: string[]) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

export const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/** "a barrel", "an oven", "an 11th barrel"; of stairs a room has no more than the one: "the stairs" */
export const aThing = (kind: string) => kind === 'stairs' ? `the ${kind}` : `${/^([aeiou]|8|1[18](?!\d))/.test(kind) ? 'an' : 'a'} ${kind}`;
