import { START, legalMoves, playMove, type Side } from '../convex/aiTown/draughtsRules';
import { framesTo, piecesOn, type Position } from './draughtsFrames';

const board = (pieces: Record<number, string>) => Array.from({ length: 32 }, (_, i) => pieces[i + 1] ?? '.').join('');
const at = (b: string, moves: number, more: Partial<Position> = {}): Position => ({ red: { key: 'a' }, black: { key: 'b' }, board: b, moves, ...more });
/** The position after `side` plays its first legal move. */
const played = (from: Position, side: Side) => {
  const [last] = legalMoves(from.board, side);
  return at(playMove(from.board, last).board, from.moves + 1, { last: { by: side, ...last } });
};

test('a capture over two pieces: the same piece lands twice, each taken one leaves, and it is crowned at the end', () => {
  const from = at(board({ 14: 'r', 18: 'b', 27: 'b', 1: 'r' }), 7);
  const to = played(from, 'red');
  const frames = framesTo(from, piecesOn(from.board), to)!;
  const seen = frames.map((f) => f.map((p) => `${p.id.split('-')[1]}@${p.square}${p.piece}${p.gone ? ' gone' : ''}`).sort());
  expect(seen).toEqual([
    ['14@23r', '18@18b gone', '1@1r', '27@27b'],
    ['14@32R', '18@18b gone', '1@1r', '27@27b gone'],
  ]);
});

test('every frame of a whole game ends on the board the server has', () => {
  let from = at(START, 0);
  let pieces = piecesOn(START);
  for (let side: Side = 'red'; from.moves < 60 && legalMoves(from.board, side).length; side = side === 'red' ? 'black' : 'red') {
    const to = played(from, side);
    pieces = framesTo(from, pieces, to)!.at(-1)!;
    const shown = board(Object.fromEntries(pieces.filter((p) => !p.gone).map((p) => [p.square, p.piece])));
    expect(shown).toBe(to.board);
    from = to;
  }
  expect(from.moves).toBeGreaterThan(20);
});

test('another game, or moves that were missed, are put on the board at once', () => {
  const from = at(START, 0);
  const one = played(from, 'red');
  const two = played(one, 'black');
  expect(framesTo(from, piecesOn(START), two)).toBeUndefined();
  expect(framesTo(from, piecesOn(START), { ...one, black: { key: 'c' } })).toBeUndefined();
  expect(framesTo(one, piecesOn(one.board), at(START, 0))).toBeUndefined();
});
