import type { CSSProperties, ReactNode } from 'react';
import clsx from 'clsx';
import { Carrying, freshness, told } from '../../convex/aiTown/stacks.ts';
import { isTool } from '../../convex/aiTown/tools.ts';
import { WORN_OUT, wearWord } from '../../convex/aiTown/wear.ts';
import { artUrl } from '../art.ts';
import { goodsPicture, goodsSize } from '../pictures.ts';

// The pieces every panel on the page is made of (town-3fb.9, town-3fb.11; the user's choices of 24 Dec 2026):
// the art pack's wooden window with a plank for its title, plain dark insets for what is told, folder tabs,
// slots for goods, and parchment, for the notice board alone. The art is built by npm run art
// (data/art/manifest.json, "ui") and stretched from its edges in src/index.css; without it plain colours show.

const UI = '/ai-town/assets/tiny/ui';
const uiUrl = (name: string) => artUrl(`${UI}/${name}.png`);
const PIECES = ['window', 'title-plank', 'tab', 'paper', 'speech', 'slot', 'bar', 'close'];

/** The art of the pieces, for the style of whatever holds them: src/index.css draws them from it. */
export const PANEL_ART = Object.fromEntries(PIECES.map((name) => [`--ui-${name}`, `url(${uiUrl(name)})`])) as CSSProperties;

/** A picture of the page's art, at a whole number of screen px for each of its own. */
export function Pixels({ name, w, h, scale = 2, className }: { name: string; w: number; h: number; scale?: number; className?: string }) {
  return <img src={uiUrl(name)} alt="" className={clsx('shrink-0', className)} style={{ imageRendering: 'pixelated', width: w * scale, height: h * scale, maxWidth: 'none' }} />;
}

/** One frame, w by h, of a picture whose frames are side by side (`at`, from 0), or all of one that has no others. */
export const Frame = ({ name, w, h, at = 0, scale = 2 }: { name: string; w: number; h: number; at?: number; scale?: number }) => (
  <div className="shrink-0" style={{ width: w * scale, height: h * scale, imageRendering: 'pixelated', background: `#240d15 url(${uiUrl(name)}) ${-at * w * scale}px 100% / auto ${h * scale}px no-repeat` }} />
);

export function Title({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <div className="flex gap-3 items-center">
      <h2 className="ui-plank flex-grow min-w-0 truncate text-center font-display text-3xl leading-none tracking-wider shadow-solid">{children}</h2>
      <button type="button" className="ui-close shrink-0 pointer-events-auto" onClick={onClose} aria-label="Close" />
    </div>
  );
}

export const Label = ({ children }: { children: ReactNode }) => <h3 className="ui-label">{children}</h3>;

/** One block of what is told, under its label if it has one. */
export function Inset({ label, children, className }: { label?: string; children: ReactNode; className?: string }) {
  return (
    <section>
      {label && <Label>{label}</Label>}
      <div className={clsx('ui-inset', className)}>{children}</div>
    </section>
  );
}

/** Folder tabs: the open one is of a piece with the inset right under it. */
export function Tabs<T extends string>({ tabs, open, onOpen }: { tabs: readonly T[]; open: T; onOpen: (tab: T) => void }) {
  return (
    <div className="flex items-end gap-1 px-2 shrink-0" role="tablist">
      {tabs.map((tab) => (
        <button key={tab} type="button" role="tab" aria-selected={tab === open} className="ui-tab flex-1 font-display text-xl" onClick={() => onOpen(tab)}>
          {tab}
        </button>
      ))}
    </div>
  );
}

export function Coins({ count }: { count: number }) {
  return (
    <span className="ui-coins inline-flex items-center gap-2 font-display text-2xl leading-none" aria-label={`${count} ${count === 1 ? 'coin' : 'coins'}`}>
      <Pixels name="coin" w={8} h={8} />
      {count}
    </span>
  );
}

/** Any number of good days (town-3fb.17): in words, as there are few of them on a page and no picture says it. */
export function GoodDays({ count }: { count: number }) {
  return (
    <span className="inline-flex items-baseline gap-2 whitespace-nowrap">
      <b className="font-display text-2xl leading-none font-normal">{count}</b>
      {count === 1 ? 'good day' : 'good days'}
    </span>
  );
}

/** One kind of goods, in a slot: how many, or greyed when there are none. Without a count, the kind alone. */
export function Slot({ kind, count, stale }: { kind: string; count?: number; stale?: boolean }) {
  return (
    <div className={clsx('ui-slot shrink-0', count === 0 && 'opacity-40')} title={count === undefined ? kind : told({ kind, count }, stale ? 'stale' : undefined)}>
      <Pixels name={goodsPicture(kind, stale)} {...goodsSize(kind)} />
      {!!count && <b className="font-display">{count}</b>}
    </div>
  );
}

/**
 * A socket (town-p59.10): a place on a character for one tool, or for what is in their arms, with what is in it or empty. How much of
 * a tool is left is a bar, with no number, as a need is. Several tools worn alike are one socket with how many.
 */
export function Socket({ item }: { item?: Carrying }) {
  if (!item) return <div className="ui-slot ui-slot-empty shrink-0" title="Empty" />;
  const { kind, count, wear = 0 } = item;
  if (!isTool(kind)) return <Slot kind={kind} count={count} stale={freshness(item) === 'stale'} />;
  const worn = wearWord(wear);
  return (
    <div className="ui-slot shrink-0" title={(count > 1 ? told({ kind, count }) : kind) + (worn ? `, ${worn}` : '')}>
      <Pixels name={goodsPicture(kind)} {...goodsSize(kind)} />
      <Bar part={WORN_OUT - wear} whole={WORN_OUT} />
      {count > 1 && <b className="font-display">{count}</b>}
    </div>
  );
}

/** A character's face, small; an empty frame when how they look is not known. */
export const Face = ({ look }: { look?: string | null }) => (
  <div className="portrait-box ui-face shrink-0 overflow-hidden">{look && <Pixels name={`portrait-${look}`} w={48} h={48} scale={1} />}</div>
);

/** How much of a whole is left. */
export function Bar({ part, whole }: { part: number; whole: number }) {
  const filled = whole > 0 ? Math.max(0, Math.min(1, part / whole)) : 0;
  return (
    <div className="ui-bar" aria-hidden>
      <div style={{ width: `${filled * 100}%` }} />
    </div>
  );
}

/** How many of a few steps are done: a bar in as many pieces. */
export const Steps = ({ done, of }: { done: number; of: number }) => (
  <div className="ui-steps">
    {Array.from({ length: of }, (_, i) => (
      <Bar key={i} part={i < done ? 1 : 0} whole={1} />
    ))}
  </div>
);
