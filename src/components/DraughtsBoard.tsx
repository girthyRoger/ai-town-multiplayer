import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { useWindowSize } from 'usehooks-ts';
import { cellOfSquare, type Side } from '../../convex/aiTown/draughtsRules.ts';
import { resultText, type DraughtsTable } from '../../convex/aiTown/draughts.ts';
import { EMPTY_GAME, framesTo, piecesOn, type Position, type ShownPiece } from '../draughtsFrames.ts';
import { Inset, PANEL_ART, Title } from './Panel.tsx';

// The draughts board close up (town-7lw.3): a tap on the table opens it over the town, a tap outside
// closes it. For watching only. It shows the game being played, each move as it comes, or the last one
// finished. Drawn by us, in the colours of the board on the table (data/art/own).

const HOP_MS = 450;
const SQUARE = 12;
const FRAME = 6;
const SIZE = 8 * SQUARE + 2 * FRAME;
const COLOURS = {
  red: { fill: '#c81e28', edge: '#8c151c', light: '#ff786e' },
  black: { fill: '#282a42', edge: '#1c1d2e', light: '#6e78a0' },
};
// A man and a king, one letter a pixel: outline, fill, edge, light, crown.
const MAN = ['..oooooo..', '.offffffo.', 'offllllffo', 'oflffffefo', 'oflffffefo', 'oflffffefo', 'offeeeeffo', 'oeffffffeo', '.oeeeeeeo.', '..oooooo..'];
const KING = ['..oooooo..', '.offffffo.', 'offffffffo', 'ofkfkkfkfo', 'ofkkkkkkfo', 'ofkkkkkkfo', 'offeeeeffo', 'oeffffffeo', '.oeeeeeeo.', '..oooooo..'];
const pixels = (rows: string[], letter: string) =>
  rows.flatMap((row, y) => [...row].flatMap((l, x) => (l === letter ? [`M${x + 1} ${y + 1}h1v1h-1z`] : []))).join('');
const DRAWN = [MAN, KING].map((rows) => Object.fromEntries([...'ofelk'].map((l) => [l, pixels(rows, l)])));
const sideOf = (piece: string): Side => (piece.toLowerCase() === 'r' ? 'red' : 'black');
const cornerOf = (square: number) => {
  const { row, col } = cellOfSquare(square);
  return { x: FRAME + col * SQUARE, y: FRAME + row * SQUARE };
};
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A man or a king, in a square with its corner at 0, 0. */
function Man({ side, king }: { side: Side; king?: boolean }) {
  const { fill, edge, light } = COLOURS[side];
  return (
    <>
      {Object.entries({ o: '#1c0a18', f: fill, e: edge, l: light, k: '#ffd34f' }).map(([letter, colour]) => (
        <path key={letter} d={DRAWN[king ? 1 : 0][letter]} fill={colour} />
      ))}
    </>
  );
}

/** The pieces as they stand, moved one hop at a time; moves that come at once are played in order. */
function usePieces(position: Position | undefined): ShownPiece[] {
  const board = position?.board ?? EMPTY_GAME;
  const [pieces, setPieces] = useState(() => piecesOn(board));
  // `at`: the last position given to the queue, and the pieces when all of the queue is shown.
  const at = useRef({ position, pieces });
  const set = useRef(0);
  const queue = useRef<ShownPiece[][]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const id = position && `${position.red.key}|${position.black.key}|${position.moves}|${position.board}`;
  useEffect(() => {
    const before = at.current;
    if (!position || before.position === position) return;
    const same = before.position && before.position.moves === position.moves && before.position.board === position.board;
    if (same) {
      at.current = { ...before, position };
      return;
    }
    const frames = before.position && !calm() && !document.hidden ? framesTo(before.position, before.pieces, position) : undefined;
    if (!frames) {
      clearTimeout(timer.current);
      timer.current = undefined;
      queue.current = [];
      at.current = { position, pieces: piecesOn(position.board, ++set.current) };
      setPieces(at.current.pieces);
      return;
    }
    at.current = { position, pieces: frames[frames.length - 1] };
    queue.current.push(...frames);
    const step = () => {
      const next = queue.current.shift();
      if (next) setPieces(next);
      timer.current = next && setTimeout(step, HOP_MS);
    };
    if (!timer.current) step();
    // `id` is the position: the page parses the world anew at every change of anything in it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      timer.current = undefined;
    },
    [],
  );
  return pieces;
}

function Board({ position, scale }: { position: Position | undefined; scale: number }) {
  const pieces = usePieces(position);
  const marked = position?.last?.path ?? [];
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE * scale} height={SIZE * scale} shapeRendering="crispEdges" className="block mx-auto" role="img" aria-label="The board">
      <rect width={SIZE} height={SIZE} fill="#1c0a18" />
      <rect x={1} y={1} width={SIZE - 2} height={SIZE - 2} fill="#8a3625" />
      <rect x={FRAME - 1} y={FRAME - 1} width={8 * SQUARE + 2} height={8 * SQUARE + 2} fill="#1c0a18" />
      <rect x={FRAME} y={FRAME} width={8 * SQUARE} height={8 * SQUARE} fill="#f7daa1" />
      {Array.from({ length: 32 }, (_, i) => (
        <rect key={i} {...cornerOf(i + 1)} width={SQUARE} height={SQUARE} fill="#c46120" />
      ))}
      {/* The last move: every square it touched. */}
      {marked.map((square, i) => {
        const { x, y } = cornerOf(square);
        return <rect key={`${square}-${i}`} x={x + 0.5} y={y + 0.5} width={SQUARE - 1} height={SQUARE - 1} fill="#ffe46b" fillOpacity={0.35} stroke="#ffe46b" />;
      })}
      {pieces.map(({ id, square, piece, gone }) => {
        const { x, y } = cornerOf(square);
        return (
          <g key={id} style={{ transform: `translate(${x}px, ${y}px)`, opacity: gone ? 0 : 1, transition: `transform ${HOP_MS - 100}ms ease-in-out, opacity ${HOP_MS}ms ease-in` }}>
            <Man side={sideOf(piece)} king={piece !== piece.toLowerCase()} />
          </g>
        );
      })}
    </svg>
  );
}

function Name({ side, name, toMove }: { side: Side; name: string; toMove: boolean }) {
  return (
    <div className={clsx('flex items-center gap-2 px-2 py-1 min-w-0', toMove && 'bg-[#240d15] shadow-[inset_0_0_0_2px_#ffd34f]')}>
      <svg viewBox="0 0 12 12" width={24} height={24} shapeRendering="crispEdges" className="shrink-0" aria-hidden>
        <Man side={side} />
      </svg>
      <div className="min-w-0 leading-tight">
        <div className="truncate text-lg">{name}</div>
        <div className="text-sm text-brown-200">{side === 'red' ? 'Red' : 'Black'}{toMove && ', to move'}</div>
      </div>
    </div>
  );
}

export default function DraughtsBoard({ table, onClose }: { table: DraughtsTable | undefined; onClose: () => void }) {
  // The game seen being played while this was open. When it stops without a new result, it was paused.
  const [watched, setWatched] = useState<{ game: NonNullable<DraughtsTable['game']>; finished: string | undefined }>();
  const { game, finished } = table ?? {};
  const over = JSON.stringify(finished);
  useEffect(() => {
    if (game) setWatched({ game, finished: over });
  }, [game, over]);
  const paused = !game && watched && watched.finished === over ? watched.game : undefined;
  const shown = game ?? paused ?? finished;
  const result = !game && !paused && finished ? resultText(finished) : undefined;

  // A whole number of screen px for each of the board's: all but 60 px of the width, and 260 of the height, is its.
  const { width, height } = useWindowSize();
  const scale = Math.max(2, Math.min(4, Math.floor(Math.min((width - 60) / SIZE, (height - 260) / SIZE))));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => void (e.key === 'Escape' && onClose());
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    // Closed on a press, not on a click: the click that ends the tap that opened this lands here too.
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40 p-3" onPointerDown={onClose}>
      <div
        role="dialog"
        aria-label="Draughts"
        className="ui-window flex flex-col gap-3 p-1.5 text-brown-100"
        style={{ ...PANEL_ART, width: Math.max(300, SIZE * scale + 36) }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <Title onClose={onClose}>Draughts</Title>
        <Board position={shown} scale={scale} />
        <Inset>
          {shown && (
            <div className="grid grid-cols-2 gap-2">
              {(['red', 'black'] as const).map((side) => (
                <Name key={side} side={side} name={shown[side].name} toMove={!!game && game.turn === side} />
              ))}
            </div>
          )}
          <div role="status" className={clsx('text-center', shown && !game && 'mt-2')}>
            {!shown && 'Nobody has played here yet.'}
            {paused && 'The game has stopped, unfinished. It is saved for when they next play.'}
            {result && (
              <>
                <div className="font-display text-2xl leading-none text-[#ffd3a0]">{result.result}</div>
                <p className="text-sm text-brown-200">{result.why}{!watched && ' This was the last game played here.'}</p>
              </>
            )}
          </div>
        </Inset>
      </div>
    </div>
  );
}
