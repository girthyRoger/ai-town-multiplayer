import { AnimatedSprite, Container, Graphics } from '@pixi/react';
import type { Graphics as Drawing, ISpritesheetData, Spritesheet } from 'pixi.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import merchantSheet from '../../data/animations/tiny-merchant.json';
import horseSheet from '../../data/animations/tiny-merchant-horse.json';
import notesSheet from '../../data/animations/tiny-notes.json';
import type { Merchant as Visiting } from '../../convex/aiTown/merchant.ts';
import type { Point } from '../../convex/util/types.ts';
import { Figure, drawnVisit, follow, standsBehind } from '../merchant.ts';
import { loadSpritesheet } from './spritesheets.ts';

// The visiting merchant and the horse (town-3fb.18), as the user approved them: six frames a second, the lead rope a thin line.

const SHEETS = { 'tiny-merchant': merchantSheet, 'tiny-merchant-horse': horseSheet, 'tiny-notes': notesSheet } as const;
type SheetName = keyof typeof SHEETS;
/** Where a frame begins, px from the middle of the cell its figure is on. */
const FROM: Record<SheetName, Point> = { 'tiny-merchant': { x: -16, y: -20 }, 'tiny-merchant-horse': { x: -24, y: -41 }, 'tiny-notes': { x: -24, y: -34 } };
/** Frames a tick, of which there are 60 a second. */
const FRAMES = 6 / 60;
const IDLE_FRAMES = 4 / 60;
const ROPE = 0x4a2123;
/** Its two ends as they walk to the right, px from the middles of their cells: at the horse's head, and in the merchant's hand. */
const ROPE_AT = { horse: { x: 11, y: -6 }, hand: { x: -7, y: -1 } };

function useSheet(name: SheetName) {
  const [sheet, setSheet] = useState<Spritesheet>();
  useEffect(() => {
    let live = true;
    void loadSpritesheet(`/ai-town/assets/tiny/${name}.png`, SHEETS[name] as unknown as ISpritesheetData).then((s) => live && setSheet(s));
    return () => {
      live = false;
    };
  }, [name]);
  return sheet;
}

function Sprite({ name, animation, x, y }: { name: SheetName } & Figure) {
  const textures = useSheet(name)?.animations[animation];
  if (!textures) return null;
  // Keyed by what it does, as a character is: setting the textures of one that plays would stop it.
  return <AnimatedSprite key={animation} isPlaying textures={textures} animationSpeed={animation.startsWith('idle') ? IDLE_FRAMES : FRAMES} x={x + FROM[name].x} y={y + FROM[name].y} />;
}

function Rope({ from, to }: { from: Point; to: Point }) {
  const draw = useCallback(
    (g: Drawing) => {
      g.clear();
      g.lineStyle(1, ROPE);
      g.moveTo(from.x, from.y);
      // It hangs a little.
      g.quadraticCurveTo((from.x + to.x) / 2, Math.max(from.y, to.y) + 2, to.x, to.y);
    },
    [from.x, from.y, to.x, to.y],
  );
  return <Graphics draw={draw} />;
}

type Props = { merchant: Visiting | undefined; players: Array<{ position: Point }>; width: number; tileDim: number };

/** Drawn twice, as what is tall is: `under` the characters, and `over` them, each of the two figures while someone is behind it. */
export function MerchantAndHorse({ merchant, players, width, tileDim, shown, layer }: Props & { shown: number | undefined; layer: 'under' | 'over' }) {
  const visit = merchant?.visit;
  if (!visit || shown === undefined) return null;
  const drawn = drawnVisit(visit, shown);
  const at = (figure: Figure): Figure => ({ ...figure, x: (figure.x + 0.5) * tileDim, y: (figure.y + 0.5) * tileDim });
  const [man, horse] = [at(drawn.merchant), at(drawn.horse)];
  // Beyond the edges of the town there is nothing to see them on.
  const shows = (figure: Figure) => figure.x > -1.5 && figure.x < width + 0.5 && (layer === 'over') === players.some((p) => standsBehind(figure, p.position));
  const side = drawn.merchant.x >= drawn.horse.x ? 1 : -1;
  const parts = [
    { y: horse.y, part: shows(drawn.horse) && <Sprite key="horse" name="tiny-merchant-horse" {...horse} /> },
    { y: man.y, part: shows(drawn.merchant) && <Sprite key="merchant" name="tiny-merchant" {...man} /> },
  ].sort((a, b) => a.y - b.y);
  return (
    <Container>
      {parts.map(({ part }) => part)}
      {drawn.rope && shows(drawn.merchant) && shows(drawn.horse) && (
        <Rope from={{ x: horse.x + side * ROPE_AT.horse.x, y: horse.y + ROPE_AT.horse.y }} to={{ x: man.x + side * ROPE_AT.hand.x, y: man.y + ROPE_AT.hand.y }} />
      )}
      {layer === 'over' && drawn.notes && <Sprite name="tiny-notes" animation="rise" x={man.x} y={man.y} />}
    </Container>
  );
}

/** How far along their way the two are drawn now, a little behind the server: undefined while they are not in the town. */
export function useWalked(merchant: Visiting | undefined): number | undefined {
  const last = useRef<{ walked: number; at: number }>();
  const visit = merchant?.visit;
  const now = performance.now();
  if (!visit) {
    last.current = undefined;
    return undefined;
  }
  const walked = follow(last.current?.walked, visit.walked, now - (last.current?.at ?? now));
  last.current = { walked, at: now };
  return walked;
}
