import { Container, Graphics, Text } from '@pixi/react';
import { Graphics as PixiGraphics, TextStyle } from 'pixi.js';
import { useCallback } from 'react';
import { Place } from '../../convex/aiTown/worldMap';

// Debug overlay: outlines and labels for the map's named places (Vision, town-lx6).
// Shown when the page URL has ?places (or with the debug UI enabled).
export const SHOW_PLACES =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('places');

const labelStyle = new TextStyle({
  fontSize: 14,
  fill: '#ffffff',
  stroke: '#000000',
  strokeThickness: 3,
});

export function DebugPlaces({ places, tileDim }: { places: Place[]; tileDim: number }) {
  const draw = useCallback(
    (g: PixiGraphics) => {
      g.clear();
      for (const place of places) {
        const cells = new Set(place.cells.map(([x, y]) => `${x},${y}`));
        g.beginFill(0xffff00, 0.12);
        for (const [x, y] of place.cells) {
          g.drawRect(x * tileDim, y * tileDim, tileDim, tileDim);
        }
        g.endFill();
        // Outline: the cell edges that border a cell outside the place.
        g.lineStyle(2, 0xffff00, 0.9);
        for (const [x, y] of place.cells) {
          const [left, top, right, bottom] = [x, y, x + 1, y + 1].map((v) => v * tileDim);
          if (!cells.has(`${x},${y - 1}`)) g.moveTo(left, top).lineTo(right, top);
          if (!cells.has(`${x},${y + 1}`)) g.moveTo(left, bottom).lineTo(right, bottom);
          if (!cells.has(`${x - 1},${y}`)) g.moveTo(left, top).lineTo(left, bottom);
          if (!cells.has(`${x + 1},${y}`)) g.moveTo(right, top).lineTo(right, bottom);
        }
        g.lineStyle(0);
      }
    },
    [places, tileDim],
  );
  return (
    <Container>
      <Graphics draw={draw} />
      {places.map((place) => {
        const n = place.cells.length || 1;
        const cx = place.cells.reduce((s, [x]) => s + x, 0) / n;
        const cy = place.cells.reduce((s, [, y]) => s + y, 0) / n;
        return (
          <Text
            key={place.id}
            text={place.name}
            style={labelStyle}
            anchor={{ x: 0.5, y: 0.5 }}
            x={(cx + 0.5) * tileDim}
            y={(cy + 0.5) * tileDim}
          />
        );
      })}
    </Container>
  );
}
