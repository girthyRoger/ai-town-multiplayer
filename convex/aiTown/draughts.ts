// A game of draughts at the draughts table (town-7lw.2): asking for one, playing it, and how it ends.
// The rules are in draughtsRules.ts, the chairs in seating.ts.
//
// The world holds, for each table: the open ask, the game being played, and the last one finished
// (which the spectator page shows). Players are known by character (`key`, which outlasts leaving the
// town) and, while they play, by engine id. A paused game leaves the world for the `draughtsGames`
// table, one row a pair of characters; whoever asks for a game brings it along (convex/town.ts).
//
// Leaving the chair during a game loses it (Player.standUp, Player.leave), unless both agreed to
// pause. Nothing someone else does gets a player up: an invite that needs a walk is refused.
import { Infer, v } from 'convex/values';
import type { Game } from './game';
import type { Player } from './player';
import { parseGameId } from './ids';
import { START, QUIET_DRAW, Side, legalMoves, moveName, moveNamed, otherSide, piecesOf, playMove } from './draughtsRules';
import { joiningOf } from './group';
import { DRAUGHTS_TABLE, SeatLeft, tablemates } from './seating';
import { canSeePlayer, compassDirection, nearestCell, sameArea } from './vision';

/** An ask that isn't answered lapses. */
export const ASK_LASTS_MS = 2 * 60_000;
/** The player whose turn it is is reminded, and then loses, after this long without a move (game time). */
export const REMIND_AFTER_MS = 2 * 60_000;
export const LOSE_AFTER_MS = 5 * 60_000;

const side = v.union(v.literal('red'), v.literal('black'));
const character = v.object({ key: v.string(), name: v.string() });
const position = {
  board: v.string(),
  turn: side,
  // How many moves have been made, and how many of the last ones count towards the draw.
  moves: v.number(),
  quiet: v.number(),
  last: v.optional(v.object({ by: side, path: v.array(v.number()), taken: v.array(v.number()), crowned: v.optional(v.boolean()) })),
};
export const savedGameValidator = v.object({ red: character, black: character, ...position });
export type SavedGame = Infer<typeof savedGameValidator>;

export const HOW_OVER = ['noPieces', 'noMoves', 'resigned', 'left', 'gone', 'died', 'tooSlow', 'agreed', 'quiet'] as const;
export type HowOver = (typeof HOW_OVER)[number];

export const draughtsTableValidator = v.object({
  id: v.string(),
  ask: v.optional(v.object({ by: v.string(), to: v.string(), left: v.number() })),
  game: v.optional(
    v.object({
      red: character,
      black: character,
      ...position,
      // Their engine ids; how long the player whose turn it is has taken; what each has asked for.
      ids: v.object({ red: v.string(), black: v.string() }),
      waited: v.number(),
      drawAsked: v.optional(side),
      pauseAsked: v.optional(side),
    }),
  ),
  finished: v.optional(
    v.object({ red: character, black: character, ...position, winner: v.optional(side), how: v.string() }),
  ),
});
export type DraughtsTable = Infer<typeof draughtsTableValidator>;
type PlayedGame = NonNullable<DraughtsTable['game']>;

/** One row a pair of characters, whichever way round they are named. */
export const pairOf = (a: string, b: string) => [a, b].sort().join('|');

/** The game a player is in, their colour in it, and the other player. */
export function gameOf(tables: Iterable<DraughtsTable> | undefined, playerId: string) {
  for (const table of tables ?? []) {
    const { game } = table;
    const mine = game && (['red', 'black'] as const).find((s) => game.ids[s] === playerId);
    if (game && mine) return { table, game, side: mine, other: game.ids[otherSide(mine)] };
  }
  return undefined;
}

const savedFrom = ({ red, black, board, turn, moves, quiet, last }: PlayedGame): SavedGame => ({
  red, black, board, turn, moves, quiet, ...(last ? { last } : {}),
});

// ---------------------------------------------------------------------------
// What happened, for the two players and for those who can see the table
// ---------------------------------------------------------------------------

export type DraughtsTold =
  | { what: 'asked'; saved?: boolean }
  | { what: 'lapsed' | 'reminder' | 'drawAsked' | 'pauseAsked' | 'paused' }
  | { what: 'started'; colour: Side; yourTurn: boolean; saved?: boolean }
  | { what: 'turn'; move: string; captures: number; crowned?: boolean }
  | { what: 'over'; result: 'won' | 'lost' | 'draw'; how: HowOver };
export type DraughtsNews = { what: 'started'; saved?: boolean } | { what: 'over'; winner?: string } | { what: 'unfinished' };

function tell(game: Game, playerId: string, other: string, told: DraughtsTold) {
  game.recordEvent({ kind: 'draughts', playerId, other, ...told }, [playerId]);
}

/** Told to everyone else who can see the table: starts and ends only, never a move. */
function news(game: Game, tableId: string, members: string[], what: DraughtsNews) {
  const table = game.worldMap.things.find((t) => t.id === tableId);
  if (!table) return;
  for (const viewer of game.world.players.values()) {
    if (!viewer.human || viewer.outCold || members.includes(viewer.id)) continue;
    const { cell, distance: cells } = nearestCell(table, viewer.position);
    if (!sameArea(viewer, { inside: table.area }) || !canSeePlayer(viewer.position, cell)) continue;
    const direction = compassDirection(viewer.position, cell);
    game.recordEvent({ kind: 'draughtsNews', viewer: viewer.id, members, direction, cells: Math.round(cells), ...what }, [viewer.id]);
  }
}

const REASONS: Record<HowOver, (loser: string, has: string) => string> = {
  noPieces: (loser, has) => `${loser} ${has} no pieces left`,
  noMoves: (loser, has) => `${loser} ${has} no move left to make`,
  resigned: (loser) => `${loser} resigned`,
  left: (loser) => `${loser} left the table`,
  gone: (loser) => `${loser} left the town`,
  died: (loser) => `${loser} died`,
  tooSlow: (loser) => `${loser} made no move for ${LOSE_AFTER_MS / 60_000} minutes`,
  agreed: () => 'you both agreed to it',
  quiet: () => `${QUIET_DRAW / 2} moves each with no capture and no man moved`,
};

/** "Sorrel moved 22-17." */
export function lastMoveText(who: string, move: string, captures: number, crowned?: boolean): string {
  const took = captures ? `, taking ${captures} ${captures === 1 ? 'piece' : 'pieces'}` : '';
  return `${who} moved ${move}${took}${crowned ? ', and has a new king' : ''}.`;
}

/** What a player is told, in a sentence. */
export function draughtsText(e: DraughtsTold, other: string): string {
  switch (e.what) {
    case 'asked':
      return e.saved ? `${other} asks you to pick up your saved game of draughts.` : `${other} asks you to play draughts.`;
    case 'lapsed':
      return `${other} hasn't answered: you are no longer asking them to play draughts.`;
    case 'started':
      return `${e.saved ? `You and ${other} pick up your saved game of draughts` : `You and ${other} start a game of draughts`}. You are ${e.colour}, and ${e.yourTurn ? 'you move' : `${other} moves`} ${e.saved ? 'next' : 'first'}.`;
    case 'turn':
      return `${lastMoveText(other, e.move, e.captures, e.crowned)} It is your turn.`;
    case 'reminder':
      return `It has been your turn at draughts for ${REMIND_AFTER_MS / 60_000} minutes. At ${LOSE_AFTER_MS / 60_000} minutes without a move you lose the game.`;
    case 'drawAsked':
      return `${other} asks you to call the game a draw.`;
    case 'pauseAsked':
      return `${other} asks you to pause the game: it is saved, and nobody wins or loses.`;
    case 'paused':
      return `You and ${other} paused your game of draughts. It is saved: you pick it up when you two next play.`;
    case 'over':
      if (e.result === 'draw') return `Your game of draughts with ${other} is a draw: ${REASONS[e.how]('', '')}.`;
      return e.result === 'won'
        ? `You beat ${other} at draughts: ${REASONS[e.how](other, 'has')}.`
        : `${other} beat you at draughts: ${REASONS[e.how]('you', 'have')}.`;
  }
}

/** How a finished game ended, as a spectator reads it (town-7lw.3). */
export function resultText({ red, black, winner, how }: NonNullable<DraughtsTable['finished']>): { result: string; why: string } {
  const loser = winner && { red, black }[otherSide(winner)].name;
  const why = how === 'agreed' ? 'they both agreed to it' : REASONS[how as HowOver]?.(loser ?? '', 'has') ?? '';
  return { result: winner ? `${{ red, black }[winner].name} wins!` : 'A draw', why: why && `${why.charAt(0).toUpperCase()}${why.slice(1)}.` };
}

/** What others at hand are told. */
export function draughtsNewsText(e: DraughtsNews, [one, two]: string[], winner: string | undefined, at: string): string {
  if (e.what === 'started') return `${one} and ${two} ${e.saved ? 'picked up their game' : 'started a game'} of draughts (${at}).`;
  if (e.what === 'unfinished') return `${one} and ${two}'s game of draughts ended unfinished.`;
  return winner ? `${winner} beat ${winner === one ? two : one} at draughts.` : `${one} and ${two} drew at draughts.`;
}

// ---------------------------------------------------------------------------
// Playing
// ---------------------------------------------------------------------------

/** The table a player sits at, its state created the first time it is needed. */
function tableOf(game: Game, player: Player): DraughtsTable {
  const id = player.seat?.kind === DRAUGHTS_TABLE && player.seat.thingId;
  if (!id) throw new Error(`${player.id} isn't sitting at a draughts table`);
  const table = game.world.draughts.get(id) ?? { id };
  game.world.draughts.set(id, table);
  return table;
}

function mustPlay(game: Game, player: Player) {
  const playing = gameOf(game.world.draughts.values(), player.id);
  if (!playing) throw new Error(`${player.id} isn't playing draughts`);
  return playing;
}

/**
 * A seated player asks another to play; when that one has already asked them, the game starts.
 * `saved`: the game the two paused, if any.
 */
export function askToPlay(game: Game, player: Player, to: Player, saved?: SavedGame) {
  const table = tableOf(game, player);
  if (table.game) throw new Error(`A game is being played at ${table.id}`);
  const across = [...game.world.players.values()].find((p) => p.id !== player.id && tablemates(p, player));
  if (across && across.id !== to.id) throw new Error(`${across.id} has the other chair at ${table.id}`);
  if (across && table.ask?.by === to.id && table.ask.to === player.id) {
    // On their way off the chair: a game started now would be lost to them at once.
    if (joiningOf(game, to.id)) throw new Error(`${to.id} is joining a conversation`);
    return start(game, table, player, to, saved);
  }
  if (table.ask?.by === player.id && table.ask.to === to.id) return;
  table.ask = { by: player.id, to: to.id, left: ASK_LASTS_MS };
  tell(game, to.id, player.id, { what: 'asked', ...(saved ? { saved: true } : {}) });
}

/** The one who was asked has red, which moves first; a saved game goes on as it stood. */
function start(game: Game, table: DraughtsTable, asked: Player, asker: Player, saved?: SavedGame) {
  const known = (p: Player) => ({ key: p.human ?? p.id, name: game.playerDescriptions.get(p.id)?.name ?? p.id });
  const [red, black] = saved && saved.red.key !== known(asked).key ? [asker, asked] : [asked, asker];
  delete table.ask;
  table.game = {
    ...(saved ?? { board: START, turn: 'red' as const, moves: 0, quiet: 0 }),
    red: known(red),
    black: known(black),
    ids: { red: red.id, black: black.id },
    waited: 0,
  };
  const { turn } = table.game;
  tell(game, red.id, black.id, { what: 'started', colour: 'red', yourTurn: turn === 'red', ...(saved ? { saved: true } : {}) });
  tell(game, black.id, red.id, { what: 'started', colour: 'black', yourTurn: turn === 'black', ...(saved ? { saved: true } : {}) });
  news(game, table.id, [red.id, black.id], { what: 'started', ...(saved ? { saved: true } : {}) });
}

/** `at`: how many moves had been made when the player chose it, so a repeated command is played once. */
export function makeMove(game: Game, player: Player, name: string, at: number) {
  const { table, game: g, side: mine, other } = mustPlay(game, player);
  if (g.turn !== mine || g.moves !== at) throw new Error(`It isn't ${player.id}'s turn`);
  const move = moveNamed(g.board, mine, name);
  if (!move) throw new Error(`${player.id} can't move ${name}`);
  const { board, crowned, quiet } = playMove(g.board, move);
  const theirs = otherSide(mine);
  Object.assign(g, { board, turn: theirs, moves: g.moves + 1, quiet: quiet ? g.quiet + 1 : 0, waited: 0 });
  g.last = { by: mine, path: move.path, taken: move.taken, ...(crowned ? { crowned } : {}) };
  // Moving on is the answer to what the other had asked.
  if (g.drawAsked === theirs) delete g.drawAsked;
  if (g.pauseAsked === theirs) delete g.pauseAsked;
  if (!piecesOf(board, theirs)) return finish(game, table, mine, 'noPieces');
  if (!legalMoves(board, theirs).length) return finish(game, table, mine, 'noMoves');
  if (g.quiet >= QUIET_DRAW) return finish(game, table, undefined, 'quiet');
  tell(game, other, player.id, { what: 'turn', move: moveName(move), captures: move.taken.length, ...(crowned ? { crowned } : {}) });
}

/** Asks the other for a draw or a pause, or agrees when they have asked. */
export function askInGame(game: Game, player: Player, what: 'draw' | 'pause') {
  const { table, game: g, side: mine, other } = mustPlay(game, player);
  const field = what === 'draw' ? 'drawAsked' : 'pauseAsked';
  if (g[field] === mine) return;
  if (!g[field]) {
    g[field] = mine;
    return tell(game, other, player.id, { what: field });
  }
  if (what === 'draw') return finish(game, table, undefined, 'agreed');
  pause(game, table);
}

/** The game is saved and nobody has won or lost. */
export function pause(game: Game, table: DraughtsTable) {
  const g = table.game;
  if (!g) return;
  delete table.game;
  game.savedDraughts.push({ pair: pairOf(g.red.key, g.black.key), saved: savedFrom(g) });
  tell(game, g.ids.red, g.ids.black, { what: 'paused' });
  tell(game, g.ids.black, g.ids.red, { what: 'paused' });
  news(game, table.id, [g.ids.red, g.ids.black], { what: 'unfinished' });
}

/** A player loses: they resigned, left, died, or took too long. Nothing when they aren't playing. */
export function lose(game: Game, player: { id: string }, how: 'resigned' | 'left' | 'gone' | 'died' | 'tooSlow') {
  const playing = gameOf(game.world.draughts.values(), player.id);
  if (playing) finish(game, playing.table, otherSide(playing.side), how);
}

function finish(game: Game, table: DraughtsTable, winner: Side | undefined, how: HowOver) {
  const g = table.game!;
  delete table.game;
  table.finished = { ...savedFrom(g), ...(winner ? { winner } : {}), how };
  game.savedDraughts.push({ pair: pairOf(g.red.key, g.black.key) });
  for (const s of ['red', 'black'] as const) {
    tell(game, g.ids[s], g.ids[otherSide(s)], { what: 'over', result: !winner ? 'draw' : winner === s ? 'won' : 'lost', how });
    // It leaves each a feeling about the other (town-7lw.5), told by itself after this.
    if (winner) game.world.players.get(parseGameId('players', g.ids[s]))?.feel(winner === s ? 'wonAtDraughts' : 'lostAtDraughts', undefined, g[otherSide(s)]);
  }
  news(game, table.id, [g.ids.red, g.ids.black], { what: 'over', ...(winner ? { winner: g.ids[winner] } : {}) });
}

/**
 * A player is off their chair, or out of the town: their game is lost, and what they asked is off.
 * When the table itself is gone it is nobody's doing, and the game is saved.
 */
export function leftTable(game: Game, player: { id: string }, how: SeatLeft) {
  if (how === 'moved') {
    const playing = gameOf(game.world.draughts.values(), player.id);
    if (playing) pause(game, playing.table);
  } else lose(game, player, how);
  for (const table of game.world.draughts.values()) if (table.ask?.by === player.id) delete table.ask;
}

/** `dt` of game time passes: asks lapse, and the player whose turn it is is reminded, then loses. */
export function tickDraughts(game: Game, dt: number) {
  for (const table of game.world.draughts.values()) {
    if (table.ask && (table.ask.left -= dt) <= 0) {
      const { by, to } = table.ask;
      delete table.ask;
      tell(game, by, to, { what: 'lapsed' });
    }
    const g = table.game;
    if (!g) continue;
    const was = g.waited;
    g.waited += dt;
    const [due, other] = [g.ids[g.turn], g.ids[otherSide(g.turn)]];
    if (g.waited >= LOSE_AFTER_MS) lose(game, { id: due }, 'tooSlow');
    else if (was < REMIND_AFTER_MS && g.waited >= REMIND_AFTER_MS) tell(game, due, other, { what: 'reminder' });
  }
}

// ---------------------------------------------------------------------------
// Seen from outside
// ---------------------------------------------------------------------------

/** A player who plays can only talk with someone they needn't get up for. */
export const mustStaySeated = (tables: Iterable<DraughtsTable> | undefined, ...ids: string[]) => {
  const all = [...(tables ?? [])];
  return ids.find((id) => gameOf(all, id));
};

/** "Rowan (red) and Sorrel (black) are playing; Rowan to move; red has 9 pieces, black 7" */
export function playingText({ board, turn, ids }: PlayedGame, nameOf: (id: string) => string): string {
  const [red, black] = [nameOf(ids.red), nameOf(ids.black)];
  const count = piecesOf(board, 'red');
  return `${red} (red) and ${black} (black) are playing; ${nameOf(ids[turn])} to move; red has ${count} ${count === 1 ? 'piece' : 'pieces'}, black ${piecesOf(board, 'black')}`;
}

/** A game as one of its players reads it, every move they can make included. */
export function draughtsView(tables: Iterable<DraughtsTable> | undefined, meId: string, nameOf: (id: string) => string) {
  const all = [...(tables ?? [])];
  const ask = all.find((t) => t.ask && (t.ask.by === meId || t.ask.to === meId))?.ask;
  const playing = gameOf(all, meId);
  if (!playing) {
    return ask ? { draughtsAsk: { by: ask.by === meId ? 'you' : nameOf(ask.by), to: ask.to === meId ? 'you' : nameOf(ask.to) } } : {};
  }
  const { game: g, side: mine, other } = playing;
  const them = nameOf(other);
  const asked = (s: Side | undefined) => s && (s === mine ? 'you' : them);
  return {
    draughts: {
      with: { playerId: other, name: them },
      colour: mine,
      yourTurn: g.turn === mine,
      board: g.board,
      moves: g.moves,
      pieces: { you: piecesOf(g.board, mine), them: piecesOf(g.board, otherSide(mine)) },
      quiet: g.quiet,
      ...(g.last ? { last: lastMoveText(g.last.by === mine ? 'You' : them, moveName(g.last), g.last.taken.length, g.last.crowned) } : {}),
      ...(g.turn === mine ? { legal: legalView(g.board, mine) } : {}),
      ...(g.drawAsked ? { drawAsked: asked(g.drawAsked) } : {}),
      ...(g.pauseAsked ? { pauseAsked: asked(g.pauseAsked) } : {}),
    },
  };
}

/** The moves by name, each once, with how many pieces it takes. */
export const legalView = (board: string, s: Side) =>
  [...new Map(legalMoves(board, s).map((m) => [moveName(m), { move: moveName(m), captures: m.taken.length }])).values()];
