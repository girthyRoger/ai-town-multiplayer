import { PLACES } from '../../data/places';
import { mapheight, mapwidth } from '../../data/town-map';
import { Game } from './game';
import { Place } from './worldMap';
import { PLAYER_SIGHT_RANGE, approachCell, canSeePlace, findTarget, placeRange, viewFrom } from './vision';

const SIZE = 64;
const emptyLayer = () => Array.from({ length: SIZE }, () => Array(SIZE).fill(-1));

function player(id: string, x: number, y: number, path?: Array<[number, number]>) {
  return {
    id,
    lastInput: 0,
    position: { x, y },
    facing: { dx: 1, dy: 0 },
    speed: 0,
    ...(path && {
      pathfinding: {
        destination: { x: path[path.length - 1][0], y: path[path.length - 1][1] },
        started: 0,
        state: { kind: 'moving' as const, path: path.map(([px, py], i) => [px, py, 0, 0, i * 1000]) },
      },
    }),
  };
}

function rect(x0: number, y0: number, w: number, h: number): number[][] {
  const cells = [];
  for (let x = x0; x < x0 + w; x++) for (let y = y0; y < y0 + h; y++) cells.push([x, y]);
  return cells;
}

function place(id: string, name: string, classId: string, height: number, cells: number[][]): Place {
  return { id, name, classId, description: `The ${name}.`, height, blocksSight: height > 1, cells };
}

const names: Record<string, string> = {
  'p:1': 'Sam',
  'p:2': 'Lucky',
  'p:3': 'Bob',
  'p:4': 'Carol',
  'p:5': 'Dana',
  'p:6': 'Eli',
};
const info = (id: string) =>
  names[id] ? { name: names[id], description: `${names[id]} is here.` } : undefined;

test('look shows only the players and places in view, with direction, status and heading', () => {
  // Ranges grow with height and with width (square root of the footprint area).
  expect(PLAYER_SIGHT_RANGE).toBe(12);
  const windmill = place('windmill', 'Old Windmill', 'structure.windmill', 4, rect(20, 0, 2, 5));
  const lake = place('lake', 'Lake', 'water.open', 0, rect(0, 14, 10, 10));
  const flowers = place('flowers', 'Flower patch', 'ground.flowers', 0, [[10, 25]]);
  const forest = place('forest', 'Deep Forest', 'vegetation.forestCanopy', 2, rect(40, 28, 20, 20));
  expect(placeRange(windmill)).toBeCloseTo(8 + 3 * 4 + Math.sqrt(10));
  expect(placeRange(lake)).toBe(18);
  expect(placeRange(flowers)).toBe(9);
  expect(placeRange(forest)).toBe(34);

  const me = player('p:1', 10, 10);
  const players = [
    me,
    player('p:2', 15, 10, [[15, 10], [11, 10]]), // Lucky: 5 east, walking west towards me
    player('p:3', 10, 4, [[10, 4], [10, 0]]), // Bob: 6 north, walking away, over to Carol
    player('p:4', 10, 30), // Carol: out of view
    player('p:5', 30, 30), // Dana: out of view
    player('p:6', 28, 10, [[28, 10], [29, 10], [29, 9], [30, 9], [30, 8]]), // Eli: my partner
  ];
  const conversations = [
    {
      creator: 'p:3',
      participants: [
        { playerId: 'p:3', status: { kind: 'walkingOver' as const } },
        { playerId: 'p:4', status: { kind: 'walkingOver' as const } },
      ],
    },
    {
      creator: 'p:6',
      participants: [
        { playerId: 'p:6', status: { kind: 'walkingOver' as const } },
        { playerId: 'p:1', status: { kind: 'invited' as const } },
      ],
    },
  ];
  const view = viewFrom({
    me,
    players,
    conversations,
    places: [forest, flowers, windmill, lake],
    info,
    agentPlayerIds: new Set(['p:2']),
  });

  // Players: nearest first; Carol and Dana are out of view and not mentioned; Eli is out of
  // range but is my conversation partner.
  expect(view.players.map((p) => p.name)).toEqual(['Lucky', 'Bob', 'Eli']);
  const [lucky, bob, eli] = view.players;
  expect(lucky).toMatchObject({
    kind: 'player',
    controlledBy: 'agent',
    description: 'Lucky is here.',
    distance: 5,
    direction: 'east',
    status: 'free',
    movement: { kind: 'walking', heading: 'west', relative: 'towards' },
  });
  expect(bob).toMatchObject({
    controlledBy: 'player',
    direction: 'north',
    status: 'accepted',
    withName: 'someone',
    movement: { kind: 'walking', heading: 'north', relative: 'away' },
  });
  expect(eli).toMatchObject({
    distance: 18,
    status: 'invited',
    role: 'inviter',
    withName: 'you',
    withYou: true,
    movement: { kind: 'walking', heading: 'north-east', relative: 'away' },
  });
  expect(JSON.stringify(view)).not.toMatch(/Carol|Dana|destination/);

  // Places: nearest first, by distance to the nearest footprint cell. The flower patch (flat,
  // one cell) is 15 away and the forest, big as it is, 35: both out of view.
  expect(view.places.map((p) => [p.name, p.kind, p.distance, p.direction])).toEqual([
    ['Lake', 'open water', 4.12, 'south'],
    ['Old Windmill', 'windmill', 11.66, 'north-east'],
  ]);
  expect(view.places[0].description).toBe('The Lake.');

  // Targets: only what is in view can be named, whatever its prefix or case. A refusal lists
  // what is in view instead: places, then players, nearest first.
  const target = (query: string, playersOnly = false) =>
    findTarget({ me, players, conversations, places: [forest, flowers, windmill, lake], info, query, playersOnly });
  const playersInView = 'In view: Lucky, Bob, Eli.';
  expect(target('Dana', true)).toEqual({ error: `You can't see Dana from here. ${playersInView}` });
  expect(target('carol', true)).toEqual({ error: `You can't see carol from here. ${playersInView}` });
  expect(target('Eli', true)).toMatchObject({ kind: 'player', id: 'p:6' });
  expect(target('Lake', true)).toEqual({ error: `You can't see Lake from here. ${playersInView}` });
  expect(target('old')).toMatchObject({ kind: 'place', id: 'windmill' });
  expect(target('Flower')).toEqual({
    error: "You can't see Flower from here. In view: Lake, Old Windmill, Lucky, Bob, Eli.",
  });

  // Walking around changes the view: from the far corner the forest comes into view.
  const there = viewFrom({ me: player('p:1', 45, 20), players, conversations, places: [forest, flowers], info, agentPlayerIds: new Set() });
  expect(there.places.map((p) => [p.name, p.direction])).toEqual([['Deep Forest', 'south']]);
  expect(there.players.map((p) => p.name)).toEqual(['Eli']);
});

test('move to a place or player walks to the spot at it that is shortest to walk to (town-03d)', () => {
  const objectTiles = emptyLayer();
  const block = (x: number, y: number) => (objectTiles[x][y] = 1);
  block(10, 5); // a boulder
  // A walkable patch fenced in by blocked cells, like a waterfall in a pool below cliffs.
  for (const [x, y] of rect(30, 30, 3, 3)) if (x !== 31 || y !== 31) block(x, y);
  // A pen in the corner that nobody inside can leave.
  block(1, 0);
  block(0, 1);
  // A long wall down x=37 (y 0..30), with a target just behind it at (38, 10).
  for (let y = 0; y <= 30; y++) block(37, y);
  const map = { width: SIZE, height: SIZE, objectTiles: [objectTiles] };
  const me = { x: 10, y: 10 };

  // Next to the boulder (diagonals count), not where someone stands, nearest walk first.
  const spot = approachCell(map, me, [{ x: 10, y: 5 }], [{ x: 10, y: 6 }]);
  expect([{ x: 9, y: 6 }, { x: 11, y: 6 }]).toContainEqual({ x: spot?.x, y: spot?.y });
  // Right next to a walkable place is nearer than its own cells: no walking onto it.
  expect(approachCell(map, me, [{ x: 12, y: 10 }])).toEqual({ x: 11, y: 10, gap: 1, steps: 1, already: false, stranded: false });
  // Already on it or right next to it (diagonals count): stay put.
  expect(approachCell(map, { x: 12, y: 10 }, [{ x: 12, y: 10 }])).toMatchObject({ x: 12, y: 10, already: true });
  expect(approachCell(map, { x: 11, y: 9 }, [{ x: 12, y: 10 }])).toMatchObject({ x: 11, y: 9, steps: 0, already: true });
  // A spot 2 cells out is used when it saves more than 3 steps: here the other side of the wall
  // is a long walk round.
  expect(approachCell(map, { x: 34, y: 10 }, [{ x: 38, y: 10 }])).toMatchObject({ x: 36, y: 10, gap: 2, steps: 2, stranded: false });
  // Nothing on or right next to the fenced patch can be reached: stop just outside the fence.
  expect(approachCell(map, me, [{ x: 31, y: 31 }])).toMatchObject({ x: 29, y: 29, gap: 2, stranded: true });
  // From inside the pen nothing can be reached.
  expect(approachCell(map, { x: 0, y: 0 }, [{ x: 10, y: 5 }])).toBeNull();
  // Next to a player: the nearest free cell beside them.
  expect(approachCell(map, me, [{ x: 15, y: 10 }], [{ x: 15, y: 10 }])).toMatchObject({ x: 14, y: 10, gap: 1 });
});

test('move to a thing used only from in front ends in front of it, the row to its south (town-3fb.9)', () => {
  const objectTiles = emptyLayer();
  const block = (x: number, y: number) => (objectTiles[x][y] = 1);
  const cells = [10, 11, 12].map((x) => ({ x, y: 5 }));
  for (const { x, y } of cells) block(x, y);
  const map = { width: SIZE, height: SIZE, objectTiles: [objectTiles] };
  const inFront = (from: { x: number; y: number }, occupied: Array<{ x: number; y: number }> = []) => approachCell(map, from, cells, occupied, true);
  // From behind and from a side it is walked round, though its cells are next to me; from in front, corners included, stay put.
  expect(inFront({ x: 11, y: 4 })).toMatchObject({ y: 6, gap: 1, already: false, stranded: false });
  expect(inFront({ x: 9, y: 5 })).toEqual({ x: 9, y: 6, gap: 1, steps: 1, already: false, stranded: false });
  for (const x of [9, 11, 13]) expect(inFront({ x, y: 6 })).toMatchObject({ x, y: 6, already: true });
  // From the south, not where someone stands, nor 2 cells short of it to save a walk.
  expect(inFront({ x: 11, y: 12 }, [{ x: 11, y: 6 }])).toMatchObject({ y: 6, gap: 1 });
  for (let x = 0; x < 20; x++) block(x, 7);
  expect(inFront({ x: 11, y: 8 })).toMatchObject({ y: 6, gap: 1, stranded: false });
  // The row in front fenced off: as near to the south of it as can be got to, and never behind it.
  for (const x of [8, 14]) block(x, 6);
  for (const x of [8, 9, 13, 14]) block(x, 5);
  const { y, gap, stranded } = inFront({ x: 11, y: 2 })!;
  expect([y > 5, gap > 1, stranded]).toEqual([true, true, true]);
});

test('built-in characters only consider players in view when looking for someone to invite', () => {
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const game = new Game(engine, 'world' as any, {
    world: {
      nextId: 100,
      players: [player('p:1', 2, 2), player('p:2', 8, 2), player('p:3', 40, 40)],
      conversations: [],
      agents: [{ id: 'a:1', playerId: 'p:1' }],
    },
    playerDescriptions: [],
    agentDescriptions: [],
    worldMap: {
      width: SIZE,
      height: SIZE,
      tileSetUrl: '',
      tileSetDimX: 32,
      tileSetDimY: 32,
      tileDim: 32,
      bgTiles: [emptyLayer()],
      objectTiles: [emptyLayer()],
      animatedSprites: [],
    },
  });
  game.world.agents.get('a:1' as any)!.tick(game, 1000);
  const op = game.pendingOperations.find((o) => o.name === 'agentDoSomething');
  expect(op?.args.otherFreePlayers.map((p: { id: string }) => p.id)).toEqual(['p:2']);
});

test('look describes a road in view as a route from where the player is, and move to takes its places (town-db9)', () => {
  const map = { width: mapwidth, height: mapheight };
  const lookFrom = (x: number, y: number) =>
    viewFrom({ me: player('p:1', x, y), players: [player('p:1', x, y)], conversations: [], places: PLACES, info, agentPlayerIds: new Set(), map });
  const routeOf = (x: number, y: number, road: string) => lookFrom(x, y).places.find((p) => p.id === road)?.route;
  // Each way as "direction: place ids passed in order > where it ends", the way look --json gives it.
  const ways = (x: number, y: number, road: string) =>
    routeOf(x, y, road)?.ways.map((w) => `${w.direction}: ${w.past.map((s) => s.id).join(' ')} > ${w.to?.id ?? `${w.edge} edge`}`);

  // On the north road: which road, and where it leads each way from here, to both ends.
  expect(routeOf(34, 10, 'north-road')).toMatchObject({ onRoad: true, from: { x: 34, y: 10 } });
  expect(ways(34, 10, 'north-road')).toEqual([
    'south: copse meadow east-house bakery > crossroads',
    'north: copse north-east-woods cliffs-at-the-falls east-green > north edge',
  ]);
  // Further south on the same road: the copse is now behind, to the north.
  expect(ways(35, 20, 'north-road')).toEqual([
    'south: bakery meadow > crossroads',
    'north: bakery east-house meadow copse north-east-woods cliffs-at-the-falls east-green > north edge',
  ]);
  // Off the road, 3 tiles east of it: the route starts from the point on it nearest the player.
  expect(routeOf(38, 12, 'north-road')).toMatchObject({ onRoad: false, from: { x: 35, y: 12 } });
  // Only roads have routes; the crossroads is where roads meet, not a road.
  const routed = lookFrom(34, 22).places.filter((p) => p.route).map((p) => p.id);
  expect(routed).toEqual(expect.arrayContaining(['north-road', 'south-road']));
  expect(lookFrom(34, 22).places.map((p) => p.id)).toContain('crossroads');
  expect(routed).not.toContain('crossroads');

  // move to takes every place a route names, in sight or not; other places out of sight stay unknown.
  const moveTo = (x: number, y: number, query: string) =>
    findTarget({ me: player('p:1', x, y), players: [player('p:1', x, y)], conversations: [], places: PLACES, info, query, map });
  expect(canSeePlace({ x: 34, y: 10 }, PLACES.find((p) => p.id === 'crossroads')!)).toBe(false);
  for (const way of routeOf(34, 10, 'north-road')!.ways) {
    for (const s of [...way.past, ...(way.to ? [way.to] : [])]) {
      expect(moveTo(34, 10, s.name)).toMatchObject({ kind: 'place', id: s.id });
    }
  }
  const refused = moveTo(34, 10, 'the cave');
  expect(refused).toMatchObject({ error: expect.stringContaining("can't see") });
  // Its list of what is in view leaves out places only named on a route.
  expect('error' in refused && refused.error).not.toContain('crossroads');
});
