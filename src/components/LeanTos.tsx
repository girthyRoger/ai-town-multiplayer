import { Container } from '@pixi/react';
import { LEAN_TO } from '../../convex/aiTown/builds.ts';
import type { Placed } from '../../convex/aiTown/placed.ts';
import type { ThingDef } from '../../convex/aiTown/things.ts';
import type { Point } from '../../convex/util/types.ts';
import { THING_PICTURES } from '../pictures.ts';
import { Zs } from './Character.tsx';
import { isBehind } from './Market.tsx';
import { SmallThing } from './Placed.tsx';

type Sleeping = { position: Point; sleep?: { thingId?: string } };
/** Whether someone is asleep in a lean-to: they are drawn before its roof, and everyone else after it. */
export const isUnderLeanTo = ({ sleep }: Sleeping, placed: ReadonlyMap<string, Placed>) => sleep?.thingId !== undefined && placed.get(sleep.thingId)?.kind === LEAN_TO;

// Where the z's of someone asleep in one rise from, px from its first cell: over the roof, or nobody would see them.
const ZS_AT = { x: 26, y: 0 };

type Props = { things: ThingDef[]; placed: ReadonlyMap<string, Placed>; players: Sleeping[]; area: string | undefined; tileDim: number };

/**
 * The roofs and posts of the lean-tos that stand (town-4rn.19); the straw in them is with what else is placed (Placed.tsx). Drawn twice: `under` those who
 * stand about, and `over` them while someone is behind it. A tap goes through them (town-8xx): to who sleeps there, or to the town, which
 * opens the lean-to's panel.
 */
export function LeanTos({ things, placed, players, area, tileDim, layer }: Props & { layer: 'under' | 'over' }) {
  return (
    <Container eventMode="none">
      {things
        .filter((t) => t.kind === LEAN_TO && t.area === area && (layer === 'over') === players.some((p) => isBehind(t, p.position)))
        .map(({ id, cells: [[x, y]] }) => (
          <Container key={id} x={x * tileDim} y={y * tileDim}>
            <SmallThing picture={THING_PICTURES[LEAN_TO]} />
            {players.some((p) => p.sleep?.thingId === id && isUnderLeanTo(p, placed)) && <Zs {...ZS_AT} />}
          </Container>
        ))}
    </Container>
  );
}
