import { START, moveNamed, moveName, playMove, type Side } from '../convex/aiTown/draughtsRules.ts';

// How a move is shown on the close-up board (town-7lw.3): one frame for each square a piece lands on.
// A piece keeps its id from frame to frame, so the page can slide it.

/** A position as the server has it, of a game being played or finished. */
export type Position = {
  red: { key: string };
  black: { key: string };
  board: string;
  moves: number;
  last?: { by: Side; path: number[]; taken: number[] };
};
export type ShownPiece = { id: string; square: number; piece: string; /** Captured: fading, and gone by the next move. */ gone?: boolean };

/** The pieces of a board put down afresh. `set`: sets the pieces of one apart from those before it. */
export const piecesOn = (board: string, set = 0): ShownPiece[] =>
  [...board].flatMap((piece, i) => (piece === '.' ? [] : [{ id: `${set}-${i + 1}`, square: i + 1, piece }]));

const samePair = (a: Position, b: Position) => a.red.key === b.red.key && a.black.key === b.black.key;

/**
 * The frames from one position to the next, starting at the pieces shown now. None when `next` isn't
 * the one move after `shown` (another game, or moves missed): then it is simply put on the board.
 */
export function framesTo(shown: Position, pieces: ShownPiece[], next: Position): ShownPiece[][] | undefined {
  const { last } = next;
  if (!last || !samePair(shown, next) || next.moves !== shown.moves + 1) return undefined;
  const move = moveNamed(shown.board, last.by, moveName(last));
  // Two captures can land on the same squares: the pieces taken are the ones the server says.
  if (!move || playMove(shown.board, last).board !== next.board) return undefined;
  const [from, ...landings] = last.path;
  let now = pieces.filter((p) => !p.gone);
  return landings.map((square, hop) => {
    const arrived = hop === landings.length - 1;
    now = now.map((p) =>
      p.square === (hop ? landings[hop - 1] : from) && !p.gone
        ? { ...p, square, piece: arrived ? next.board[square - 1] : p.piece }
        : p.square === last.taken[hop]
        ? { ...p, gone: true }
        : p,
    );
    return now;
  });
}

/** The board of a table nobody has played at. */
export const EMPTY_GAME = START;
