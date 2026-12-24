import { ReactNode, RefObject, useRef, useState } from 'react';
import { useElementSize } from 'usehooks-ts';
import { SCROLL_BAR } from '../scrollBar.ts';
import { PANEL_ART } from './Panel.tsx';

// The phone's character sheet (town-f51): it peeks up from the bottom showing `top`; drag it up (or
// tap its handle) for `children`, with a strip of town still showing above; drag it down to go
// back a step, and down from the peek to close it. Remount it (a key) for each character, so each
// opens at the peek.

const TOWN_STRIP = 72; // px of town left showing above the sheet when it is all the way up
const DRAG_STEP = 40; // px a drag must travel to change step

export default function BottomSheet({
  top,
  children,
  onClose,
  scrollRef,
  fit = false,
}: {
  top: ReactNode;
  children: ReactNode;
  onClose: () => void;
  scrollRef: RefObject<HTMLDivElement>;
  // No peek: it opens with all it holds showing, no taller than that, and a drag down closes it.
  fit?: boolean;
}) {
  const [full, setFull] = useState(fit);
  const [dragY, setDragY] = useState<number | null>(null);
  const start = useRef<{ y: number; id: number } | null>(null);
  const [sheetRef, { height }] = useElementSize();
  const [topRef, { height: topHeight }] = useElementSize();

  // How far down the sheet sits: 0 when all the way up, so only the top shows at the peek.
  const peekOffset = Math.max(0, height - topHeight);
  const rest = full ? 0 : peekOffset;
  const offset = dragY === null ? rest : Math.max(0, rest + dragY);

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    start.current = { y: e.clientY, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragY(0);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (start.current?.id !== e.pointerId) return;
    setDragY(e.clientY - start.current.y);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (start.current?.id !== e.pointerId) return;
    const dy = e.clientY - start.current.y;
    start.current = null;
    setDragY(null);
    if (fit) {
      if (dy > DRAG_STEP) onClose();
    } else if (Math.abs(dy) < 6) setFull(!full);
    else if (dy < -DRAG_STEP) setFull(true);
    else if (dy > DRAG_STEP) {
      if (full) setFull(false);
      else onClose();
    }
  };

  return (
    <div
      ref={sheetRef}
      className="ui-window ui-sheet fixed inset-x-0 bottom-0 z-20 flex flex-col text-brown-100"
      style={{
        ...PANEL_ART,
        ...(fit ? { maxHeight: `calc(100% - ${TOWN_STRIP}px)` } : { top: TOWN_STRIP }),
        transform: `translateY(${offset}px)`,
        transition: dragY === null ? 'transform 200ms ease-out' : 'none',
        // Hidden until measured, so it doesn't flash all the way up before settling at the peek.
        visibility: height && topHeight ? 'visible' : 'hidden',
      }}
    >
      <div
        ref={topRef}
        className="shrink-0 px-1 pt-1 pb-3 touch-none select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div className="mx-auto mb-3 h-[5px] w-12 rounded-full bg-[#ffd3a0]" aria-hidden />
        {top}
      </div>
      <div
        ref={scrollRef}
        className={'town-scroll flex flex-col px-1 pb-6 min-h-0 flex-grow ' + (full ? 'overflow-y-auto' : 'overflow-hidden')}
        style={SCROLL_BAR}
      >
        {children}
      </div>
    </div>
  );
}
