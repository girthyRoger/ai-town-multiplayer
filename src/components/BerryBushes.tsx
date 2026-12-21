import * as PIXI from 'pixi.js';
import { Container, Sprite } from '@pixi/react';
import { useMemo } from 'react';
import { WorldMap } from '../../convex/aiTown/worldMap.ts';
import { BERRY_BUSH, ThingState, berriesOf } from '../../convex/aiTown/things.ts';
import { artUrl } from '../art.ts';

// Berry bushes (town-3xm.2): the map draws every bush bare; a bush that has berries gets the pack's
// bush with berries drawn over it (the same 3x2 frame with berries, from npm run art's UI pieces).
const BERRIES_URL = '/ai-town/assets/tiny/ui/berry-bush.png';

export function BerryBushes({ map, states }: { map: WorldMap; states: Map<string, ThingState> }) {
  const texture = useMemo(() => PIXI.Texture.from(artUrl(BERRIES_URL), { scaleMode: PIXI.SCALE_MODES.NEAREST }), []);
  const { tileDim } = map;
  return (
    <Container>
      {map.things
        .filter((t) => t.kind === BERRY_BUSH && berriesOf(states, t.id) > 0)
        .map((t) => (
          <Sprite
            key={t.id}
            texture={texture}
            x={Math.min(...t.cells.map(([x]) => x)) * tileDim}
            y={Math.min(...t.cells.map(([, y]) => y)) * tileDim}
          />
        ))}
    </Container>
  );
}
