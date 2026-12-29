import { ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SCROLL_BAR } from '../scrollBar.ts';

// The Talk tab of a character's sheet on desktop (town-pr2), as a messaging app has it: the newest message is at the bottom, and what
// was said before floats up. It scrolls by itself, so that `details`, above the tabs, stay in sight with the newest. They fold away
// while someone reads back, which gives the talk the whole panel (town-vub), and are there again at the newest message.

/** Px from the end within which one is at the newest message. */
const AT_END = 40;

export default function NewestLast({ details, tabs, children }: { details: ReactNode; tabs: ReactNode; children: ReactNode }) {
  const viewRef = useRef<HTMLDivElement>(null);
  const talkRef = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState(false);
  const [away, setAway] = useState(false);
  const [unseen, setUnseen] = useState(0);
  // Where the reader is, by how far from the end, and what that was measured by.
  const at = useRef<{ fromEnd: number; top: number; viewHeight: number; talkHeight: number; newest?: Element; newestUp: number; seen?: Element }>({ fromEnd: 0, top: 0, viewHeight: 0, talkHeight: 0, newestUp: 0 });

  /** After the talk or the room for it has changed: at the newest message one stays there; further up, what one reads stays where it is. */
  const settle = useCallback(() => {
    const [view, talk, was] = [viewRef.current, talkRef.current, at.current];
    if (!view || !talk) return;
    const up = (of: Element) => talk.getBoundingClientRect().bottom - of.getBoundingClientRect().top;
    // By how much what was the newest went up: what comes in above it moves nothing.
    const rise = was.newest?.isConnected ? up(was.newest) - was.newestUp : 0;
    was.fromEnd = was.fromEnd < AT_END ? 0 : Math.max(0, was.fromEnd + rise);
    view.scrollTop = view.scrollHeight - view.clientHeight - was.fromEnd;
    // Where all of it fits, there is no further up.
    was.fromEnd = Math.max(0, view.scrollHeight - view.clientHeight - view.scrollTop);
    // A panel with room left grows at its foot instead, and nothing in it moves.
    const float = rise - Math.max(0, view.clientHeight - was.viewHeight);
    if (was.fromEnd < AT_END && float > 0 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      talk.animate([{ transform: `translateY(${float}px)` }, { transform: 'none' }], { duration: 250, easing: 'ease-out' });
    }
    const said = [...talk.querySelectorAll('[data-said]')];
    was.newest = said[said.length - 1];
    was.newestUp = was.newest ? up(was.newest) : 0;
    if (was.fromEnd < AT_END || !was.seen?.isConnected) was.seen = was.newest;
    was.top = view.scrollTop;
    was.viewHeight = view.clientHeight;
    was.talkHeight = talk.offsetHeight;
    setAway(was.fromEnd >= AT_END);
    setUnseen(was.seen ? said.length - 1 - said.indexOf(was.seen) : 0);
  }, []);

  useLayoutEffect(() => {
    settle();
    // Both answer before the page is painted. A message that takes the place of "typing..." may be just as tall.
    const sizes = new ResizeObserver(settle);
    const lines = new MutationObserver(settle);
    sizes.observe(viewRef.current!);
    sizes.observe(talkRef.current!);
    lines.observe(talkRef.current!, { childList: true, subtree: true });
    return () => {
      sizes.disconnect();
      lines.disconnect();
    };
  }, [settle]);

  const toNewest = useCallback(() => {
    at.current.fromEnd = 0;
    setFolded(false);
    settle();
  }, [settle]);

  const onScroll = () => {
    const [view, talk, was] = [viewRef.current!, talkRef.current!, at.current];
    const moved = view.scrollTop - was.top;
    const isSettled = view.clientHeight === was.viewHeight && talk.offsetHeight === was.talkHeight;
    was.fromEnd = Math.max(0, isSettled ? view.scrollHeight - view.clientHeight - view.scrollTop : was.fromEnd - moved);
    was.top = view.scrollTop;
    if (was.fromEnd >= AT_END) {
      setAway(true);
      if (moved < 0) setFolded(true);
    } else if (moved > 0 && was.fromEnd < 4) toNewest();
  };
  // Where all of the talk fits once the details are folded, nothing scrolls: the wheel brings them back all the same.
  useEffect(() => {
    const view = viewRef.current!;
    const onWheel = (e: WheelEvent) => {
      if (folded && e.deltaY > 0 && at.current.fromEnd < 4) toNewest();
    };
    view.addEventListener('wheel', onWheel, { passive: true });
    return () => view.removeEventListener('wheel', onWheel);
  }, [folded, toNewest]);

  return (
    // Folded, the panel stays as tall as it was, which is all the height there is, though less may be in it: only a full one scrolls.
    <div className="flex flex-col min-h-0 flex-grow" style={folded ? { flexBasis: '100vh' } : undefined}>
      <div className={`grid shrink-0 transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${folded ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]'}`}>
        <div className="min-h-0 overflow-hidden">
          {/* The space at the right is that of the scroll bar, as in the other tabs. */}
          <div className="flex flex-col gap-3 pb-3 pr-3">{details}</div>
        </div>
      </div>
      <div className="shrink-0 pr-3">
        <div className="ui-tabs-stuck">{tabs}</div>
      </div>
      <div className="ui-talk town-scroll flex flex-col flex-grow min-h-0 overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable]" style={SCROLL_BAR} ref={viewRef} onScroll={onScroll}>
        {/* What floats up starts under the end, and is no more to scroll. */}
        <div className="ui-inset flex flex-col flex-grow shrink-0 overflow-hidden">
          <div ref={talkRef}>{children}</div>
        </div>
        {/* In what scrolls, so that the wheel works over it too. */}
        {(folded || away) && (
          <div className="sticky bottom-0 h-0 shrink-0">
            <button type="button" className="ui-newest" onClick={toNewest}>
              {unseen ? `${unseen} new ${unseen === 1 ? 'message' : 'messages'}` : away ? 'Newest' : 'Show details'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
