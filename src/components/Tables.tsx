import { Container } from '@pixi/react';
import type { SerializedPlayer } from '../../convex/aiTown/player.ts';
import { TABLE } from '../../convex/aiTown/furniture.ts';
import { tableFood } from '../../convex/aiTown/tableFood.ts';
import type { ThingDef, ThingState } from '../../convex/aiTown/things.ts';
import { ON_TABLE_SCALE, THING_PICTURES, onTable } from '../pictures.ts';
import { SmallThing } from './Placed.tsx';
import { StackItem } from './Stacks.tsx';

// The table in a house, with the food that is set out on it (town-eno.23). Its chairs are drawn with the other furniture
// (Placed.tsx), then whoever sits on them, then this, over their knees, and then everyone who stands.

/** Whether they sit at one: drawn before it. */
export const isAtTable = ({ seat }: Pick<SerializedPlayer, 'seat'>) => seat?.kind === TABLE;

/** Those in one area: a room's id, or undefined for the town. */
export function Tables({ things, states, area, tileDim }: { things: ThingDef[]; states: Map<string, ThingState>; area: string | undefined; tileDim: number }) {
  return (
    <Container>
      {things
        .filter((t) => t.kind === TABLE && t.area === area)
        .map((table) => (
          <Container key={table.id} x={table.cells[0][0] * tileDim} y={table.cells[0][1] * tileDim}>
            <SmallThing picture={THING_PICTURES[TABLE]} />
            {onTable(tableFood(states, table)).map(({ item, x, y }, i) => (
              <Container key={i} x={x} y={y} scale={ON_TABLE_SCALE}>
                <StackItem item={item} x={0} y={0} />
              </Container>
            ))}
          </Container>
        ))}
    </Container>
  );
}
