// The rules of draughts (town-7lw.2): English draughts, 8 by 8, as pure functions of a board.
//
// The 32 dark squares are numbered 1 to 32, row by row from the top. A board is 32 characters, one a
// square: r and b are men, R and B kings, . is empty. Red starts on 1 to 12, moves first and moves
// down; black starts on 21 to 32 and moves up. Men move and capture forward only; a capture must be
// taken, and goes on while it can; a man that reaches the far row becomes a king and stops there.
export type Side = 'red' | 'black';
/** From where, over which squares, to where; and the squares of the pieces it takes. */
export type Move = { path: number[]; taken: number[] };

export const START = 'r'.repeat(12) + '.'.repeat(8) + 'b'.repeat(12);
/** Moves in a row, both players' together, with no capture and no man moved, that make a draw: 20 each. */
export const QUIET_DRAW = 40;

export const otherSide = (side: Side): Side => (side === 'red' ? 'black' : 'red');
const sideOf = (piece: string): Side | undefined => (piece === '.' ? undefined : piece.toLowerCase() === 'r' ? 'red' : 'black');
const rowOf = (square: number) => Math.floor((square - 1) / 4);
/** The row and column of a square, from 0 at the top left. */
export const cellOfSquare = (square: number) => {
  const row = rowOf(square);
  return { row, col: ((square - 1) % 4) * 2 + (row % 2 === 0 ? 1 : 0) };
};
const squareAt = (row: number, col: number) =>
  row < 0 || col < 0 || row > 7 || col > 7 || (row + col) % 2 === 0 ? undefined : row * 4 + Math.floor(col / 2) + 1;

const FORWARD = { r: [1], b: [-1], R: [1, -1], B: [1, -1] } as Record<string, number[]>;
const steps = (piece: string) => FORWARD[piece].flatMap((dr) => [-1, 1].map((dc) => [dr, dc]));
const crowns = (piece: string, square: number) => (piece === 'r' && rowOf(square) === 7) || (piece === 'b' && rowOf(square) === 0);

function captures(board: string, piece: string, path: number[], taken: number[]): Move[] {
  const { row, col } = cellOfSquare(path[path.length - 1]);
  return steps(piece).flatMap(([dr, dc]) => {
    const over = squareAt(row + dr, col + dc);
    const to = squareAt(row + 2 * dr, col + 2 * dc);
    if (!over || !to || taken.includes(over)) return [];
    const theirs = sideOf(board[over - 1]);
    // The square it set out from is empty by now.
    if (!theirs || theirs === sideOf(piece) || (board[to - 1] !== '.' && to !== path[0])) return [];
    const next = { path: [...path, to], taken: [...taken, over] };
    const more = crowns(piece, to) ? [] : captures(board, piece, next.path, next.taken);
    return more.length ? more : [next];
  });
}

/** Every move `side` can make: only captures, when there is one. None: they have lost. */
export function legalMoves(board: string, side: Side): Move[] {
  const own = [...board].flatMap((piece, i) => (sideOf(piece) === side ? [{ piece, square: i + 1 }] : []));
  const taking = own.flatMap(({ piece, square }) => captures(board, piece, [square], []));
  if (taking.length) return taking;
  return own.flatMap(({ piece, square }) => {
    const { row, col } = cellOfSquare(square);
    return steps(piece).flatMap(([dr, dc]) => {
      const to = squareAt(row + dr, col + dc);
      return to && board[to - 1] === '.' ? [{ path: [square, to], taken: [] }] : [];
    });
  });
}

/** "9-13", or for a capture "13x22x29": every square it lands on. */
export const moveName = ({ path, taken }: Move) => path.join(taken.length ? 'x' : '-');

/** The legal move of that name; two captures that land on the same squares are the same move. */
export const moveNamed = (board: string, side: Side, name: string) => legalMoves(board, side).find((m) => moveName(m) === name);

/** The board after a move, whether it crowned a king, and whether it counts towards the draw. */
export function playMove(board: string, move: Move): { board: string; crowned: boolean; quiet: boolean } {
  const squares = [...board];
  const [from, to] = [move.path[0], move.path[move.path.length - 1]];
  const piece = squares[from - 1];
  for (const square of [from, ...move.taken]) squares[square - 1] = '.';
  const crowned = crowns(piece, to);
  squares[to - 1] = crowned ? piece.toUpperCase() : piece;
  return { board: squares.join(''), crowned, quiet: !move.taken.length && piece === piece.toUpperCase() };
}

export const piecesOf = (board: string, side: Side) => [...board].filter((piece) => sideOf(piece) === side).length;
