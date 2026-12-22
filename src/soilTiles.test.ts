import { soilTile } from './soilTiles';

// However the tiles round it are tilled, a tile of soil has a picture of its own that joins them
// (town-ryd.7). Which picture is the art's business; that none is missing is ours.
test('every arrangement of tilled neighbours has a soil tile', () => {
  const round = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
  const used = new Set<string>();
  for (let mask = 0; mask < 256; mask++) {
    const tile = soilTile((dx, dy) => !!(mask & (1 << round.findIndex(([x, y]) => x === dx && y === dy))));
    expect(tile).toBeDefined();
    used.add(`${tile!.col},${tile!.row}`);
  }
  // A set of this kind has 47 joins.
  expect(used.size).toBe(47);
});
