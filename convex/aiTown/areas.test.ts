// Rooms inside buildings (town-4rn.4): the generated map; and, in the old town, doors, beds and what is seen indoors.
import { Game } from './game';
import { SerializedPlayer } from './player';
import { defaultWorldMap } from '../map';
import { oldTown } from './oldTown.forTests';
import { ISOLATION, areaAt, areaName } from './areas';
import { isWalkable, inMainArea } from './mapRefresh';
import { HEAR_TALKING_BELOW, messageEvents } from './perception';
import { SLEEP_SPOTS } from './rest';
import { BED, DOOR, ThingDef, kindOf, thingsInView } from './things';
import { viewFrom } from './vision';
import { tellEvent } from './eventLog';

const MIN = 60_000;
const map = oldTown();
const areas = map.areas!;
const things = map.things!;
const doorIn = (things: ThingDef[]) => (id: string) => things.find((t) => t.id === id)!;
const door = doorIn(things);

const player = (id: string, x: number, y: number, extra: Partial<SerializedPlayer> = {}): SerializedPlayer => ({
  id,
  human: `key-${id}`,
  lastInput: 0,
  position: { x, y },
  facing: { dx: 1, dy: 0 },
  speed: 0,
  hunger: { value: 100 },
  social: { value: 100 },
  ...extra,
});

function town(players: SerializedPlayer[], worldMap = map) {
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const game = new Game(engine, 'world' as any, {
    world: { nextId: 100, players, conversations: [], agents: [] },
    playerDescriptions: [],
    agentDescriptions: [],
    worldMap,
  });
  let now = 1000;
  const p = (id: string) => game.world.players.get(id as any)!;
  const input = (name: any, args: any) => {
    game.beginStep(now);
    return game.handleInput(now, name, args);
  };
  const pass = (ms: number) => {
    for (let left = ms; left > 0; left -= 30_000) {
      for (const id of game.world.players.keys()) game.handleInput(now, 'touch', { playerId: id });
      game.beginStep(now);
      game.tick((now += Math.min(left, 30_000)));
    }
  };
  // What `id` sees: people, places and things.
  const sees = (id: string) => {
    const world = game.world.serialize();
    const me = world.players.find((q) => q.id === id)!;
    const view = viewFrom({
      me,
      players: world.players,
      conversations: world.conversations,
      places: map.places!,
      info: (playerId) => ({ name: playerId, description: '' }),
      agentPlayerIds: new Set(),
    });
    const seen = thingsInView({
      from: me.position,
      meId: me.id,
      things,
      states: new Map(),
      places: map.places!,
      eaterOf: () => undefined,
      nameOf: (playerId) => playerId,
      canSeePlayer: (playerId) => view.players.some((q) => q.playerId === playerId),
      inside: me.inside,
      sleeperOf: (thingId) => game.world.sleeperIn(thingId)?.id,
      areaName: (areaId) => areaName(areas, areaId),
    });
    return { people: view.players.map((q) => q.playerId), places: view.places.map((q) => q.id), things: seen };
  };
  const doorEvents = () =>
    game.events
      .filter((e) => e.data.kind === 'door')
      .map((e) => (tellEvent(0, { _id: 'e', at: 0, data: e.data } as any, e.to[0], (id: string) => ({ playerId: id, name: id }), 0, { bandsOnly: true }) as any).text + ` (${e.to[0]})`);
  return { game, p, input, pass, sees, doorEvents };
}

describe('the map: rooms beside the town (town-4rn.4)', () => {
  const map = defaultWorldMap();
  const areas = map.areas!;
  const things = map.things!;
  const door = doorIn(things);

  test('each house has a room of its own: an area, a door in on its doorstep, a door out, three beds; the bakery (town-ryd.7) the same without beds', () => {
    expect(map.townWidth).toBe(64);
    expect(areas.map((a) => a.id).sort()).toEqual(['bakery', 'east-house', 'west-house']);
    for (const a of areas) {
      const [x0, y0, x1, y1] = a.rect;
      expect([x1 - x0 + 1, y1 - y0 + 1]).toEqual([13, 12]);
      expect(x0).toBeGreaterThanOrEqual(map.townWidth!);
      const mine = things.filter((t) => t.area === a.id);
      expect(mine.filter((t) => t.kind === BED).length).toBe(a.id === 'bakery' ? 0 : 3);
      const out = door(`door:${a.id}:out`);
      const into = door(`door:${a.id}:in`);
      // The way in stands on the doorstep, in the town; it leads to a walkable cell of the room.
      expect(into.area).toBeUndefined();
      expect(areaAt(areas, { x: into.cells[0][0], y: into.cells[0][1] })).toBeUndefined();
      expect(areaAt(areas, { x: into.to![0], y: into.to![1] })?.id).toBe(a.id);
      expect(isWalkable(map, { x: into.to![0], y: into.to![1] })).toBe(true);
      // The way out leads to the walkable cell in front of the doorstep.
      expect(out.to).toEqual([into.cells[0][0], into.cells[0][1] + 1]);
      expect(isWalkable(map, { x: out.to![0], y: out.to![1] })).toBe(true);
      expect(inMainArea(map, { x: out.to![0], y: out.to![1] })).toBe(true);
      // A bed is furniture: its cells are blocked, with a free cell beside it.
      for (const bed of mine.filter((t) => t.kind === BED)) {
        for (const [x, y] of bed.cells) expect(isWalkable(map, { x, y })).toBe(false);
        expect(bed.cells.some(([x, y]) => [[1, 0], [-1, 0], [0, 1]].some(([dx, dy]) => isWalkable(map, { x: x + dx, y: y + dy })))).toBe(true);
      }
    }
    expect(kindOf('the bed')).toBe(BED);
    expect(kindOf('door')).toBe(DOOR);
  });

  test('beyond the town only the floors of rooms are walkable; nobody is placed there; and every room is out of sight and earshot of the town and of the other rooms', () => {
    const walkable: Array<{ x: number; y: number; area: string }> = [];
    for (let x = 0; x < map.width; x++)
      for (let y = 0; y < map.height; y++) {
        if (!isWalkable(map, { x, y })) continue;
        const area = areaAt(areas, { x, y })?.id;
        if (x >= map.townWidth!) {
          expect([x, y, area !== undefined]).toEqual([x, y, true]);
          expect(inMainArea(map, { x, y })).toBe(false);
        }
        if (area || x >= map.townWidth! - ISOLATION - 1) walkable.push({ x, y, area: area ?? 'town' });
      }
    expect(ISOLATION).toBeGreaterThanOrEqual(HEAR_TALKING_BELOW);
    let nearest = Infinity;
    for (const a of walkable) for (const b of walkable) if (a.area !== b.area) nearest = Math.min(nearest, Math.hypot(a.x - b.x, a.y - b.y));
    expect(nearest).toBeGreaterThan(ISOLATION);
  });
});

describe('doors, rooms and beds (town-4rn.4)', () => {
  const inWest = door('door:west-house:in');
  const outWest = door('door:west-house:out');
  const [dx, dy] = inWest.cells[0];
  const bed1 = things.find((t) => t.id === 'bed:west-house:1')!;

  test('a door takes a player next to it into the room and back out; those who see them go or arrive are told; a walk between the town and a room does not exist', () => {
    // Ada in front of the west house's door, Ben beside her, Cy already indoors, Dee far away.
    const t = town([
      player('p:1', dx, dy + 1),
      player('p:2', dx - 2, dy + 2),
      player('p:3', outWest.cells[0][0] - 2, outWest.cells[0][1] - 3, { inside: 'west-house' }),
      player('p:4', 30, 30),
    ]);
    expect(() => t.input('useDoor', { playerId: 'p:4' })).toThrow('No door within reach');
    t.input('useDoor', { playerId: 'p:1' });
    expect(t.p('p:1').inside).toBe('west-house');
    expect(t.p('p:1').position).toEqual({ x: inWest.to![0], y: inWest.to![1] });
    expect(t.doorEvents()).toEqual(['p:1 goes into the west house. (p:2)', 'p:1 comes in. (p:3)']);
    // And out again: to the cell in front of the doorstep.
    t.game.events.length = 0;
    t.input('useDoor', { playerId: 'p:1' });
    expect(t.p('p:1').inside).toBeUndefined();
    expect(t.p('p:1').position).toEqual({ x: dx, y: dy + 1 });
    expect(t.doorEvents()).toEqual(['p:1 goes out. (p:3)', 'p:1 comes out of the west house. (p:2)']);
    // Someone standing where a door leads: the next arrival takes the free cell beside it.
    t.input('useDoor', { playerId: 'p:1' });
    t.p('p:2').position = { x: dx, y: dy + 1 };
    t.input('useDoor', { playerId: 'p:2' });
    expect(t.p('p:2').inside).toBe('west-house');
    expect(t.p('p:2').position).not.toEqual(t.p('p:1').position);
    expect(isWalkable(map, t.p('p:2').position)).toBe(true);
  });

  test('going through a door closes a pending invite, or a way to meet, as left by who went; only leaving the town says they left the town', () => {
    const at = (x: number, y: number) => player('p:1', x, y, { inside: 'west-house' });
    const [ox, oy] = outWest.cells[0];
    // Who does what, how far it had got, and how it ends, with whom it is told to.
    for (const [who, input, accepted, reason] of [
      ['p:1', 'useDoor', false, 'left'],
      ['p:2', 'useDoor', false, 'left'],
      ['p:2', 'useDoor', true, 'left'],
      ['p:2', 'leave', false, 'removed'],
    ] as const) {
      const t = town([at(ox, oy - 1), { ...at(ox - 1, oy - 1), id: 'p:2', human: 'key-p:2' }]);
      t.input('startConversation', { playerId: 'p:1', invitee: 'p:2' });
      const [{ id }] = t.game.world.conversations.values();
      if (accepted) t.input('acceptInvite', { playerId: 'p:2', conversationId: id });
      t.game.events.length = 0;
      t.input(input, { playerId: who });
      expect(t.game.world.conversations.size).toBe(0);
      expect(t.game.endedConversations).toMatchObject([{ endReason: reason, endedBy: who, reached: accepted ? 'accepted' : 'invited' }]);
      expect(t.game.events.filter((e) => e.data.kind === 'ended').map((e) => [(e.data as any).reason, e.to])).toEqual([[reason, [who === 'p:1' ? 'p:2' : 'p:1']]]);
    }
  });

  test('a map refresh keeps those in a room in it: one where a chest now stands steps aside and can still go out; one asleep in a bed sleeps on, and wakes on the floor (town-3fb.9)', () => {
    const bed2 = things.find((t) => t.id === 'bed:west-house:2')!;
    const lying = { x: bed2.cells[0][0], y: bed2.cells[0][1] };
    // The room with a chest put at the foot of the bed.
    const [cx, cy] = [lying.x, lying.y + 2];
    const objectTiles = structuredClone(map.objectTiles);
    objectTiles[0][cx][cy] = 0;
    const furnished = { ...map, objectTiles, things: [...things, { id: 'chest:west-house:1', kind: 'chest', cells: [[cx, cy]], area: 'west-house' }] };
    const t = town([
      player('p:1', cx, cy, { inside: 'west-house' }),
      player('p:2', lying.x, lying.y, { inside: 'west-house', energy: { value: 40 }, sleep: { on: 'bed', thingId: bed2.id, since: 0, from: { x: cx, y: cy } } }),
    ]);
    expect(t.input('refreshMap', { map: furnished })).toMatchObject({ changed: true, relocated: [{ playerId: 'p:1', from: { x: cx, y: cy } }] });
    const onTheFloor = (id: string) => {
      const { position, inside } = t.p(id);
      expect([id, inside, isWalkable(furnished, position), areaAt(areas, position)?.id]).toEqual([id, 'west-house', true, 'west-house']);
    };
    onTheFloor('p:1');
    expect(Math.hypot(t.p('p:1').position.x - cx, t.p('p:1').position.y - cy)).toBe(1);
    expect(t.sees('p:1').things.map((x) => x.kind)).toContain(DOOR);
    expect(t.p('p:2')).toMatchObject({ position: lying, sleep: { thingId: bed2.id } });
    t.p('p:2').wakeUp(t.game);
    onTheFloor('p:2');
    expect(t.p('p:2').position).not.toEqual(t.p('p:1').position);
  });

  test('indoors is private: from a room only that room is seen, people, beds and its door; from the town nothing of a room; words are not heard through the wall', () => {
    const t = town([
      player('p:1', inWest.to![0], inWest.to![1], { inside: 'west-house' }),
      player('p:2', inWest.to![0] - 2, inWest.to![1] - 2, { inside: 'west-house' }),
      player('p:3', dx, dy + 1),
      // As near a room as the town gets: its east edge, level with the east house's room.
      player('p:4', 63, 6),
      player('p:5', 79, 6, { inside: 'east-house' }),
    ]);
    const indoors = t.sees('p:1');
    expect(indoors.people).toEqual(['p:2']);
    expect(indoors.places).toEqual([]);
    expect(indoors.things.map((x) => [x.kind, x.state]).sort()).toEqual([['bed', 'free'], ['bed', 'free'], ['bed', 'free'], ['door', 'out']]);
    expect(indoors.things.find((x) => x.kind === DOOR)).toMatchObject({ actions: ['door'], leadsTo: 'the town', near: null });
    const outdoors = t.sees('p:3');
    expect(outdoors.people).toEqual([]);
    expect(outdoors.places).toContain('west-house');
    expect(outdoors.things.filter((x) => x.kind === BED)).toEqual([]);
    expect(outdoors.things.find((x) => x.kind === DOOR)).toMatchObject({ state: 'in', leadsTo: 'the west house', actions: ['door'] });
    expect(t.sees('p:4').people).toEqual([]);
    expect(t.sees('p:5').people).toEqual([]);
    // Overhearing: Ben, two cells from Ada in the room, hears her; nobody outside does.
    const world = t.game.world.serialize();
    const heard = messageEvents({ id: 'c:1', participants: ['p:1'] }, 'p:1', 'hello', world.players).filter((e) => e.data.kind === 'overheard');
    expect(heard.map((e) => e.to)).toEqual([['p:2']]);
  });

  test('sleeping next to a free bed is sleeping in it: rest comes twice as fast as on the ground, one sleeper to a bed, and the bed is free again on waking', () => {
    const beside = { x: bed1.cells[1][0] + 1, y: bed1.cells[1][1] };
    const t = town([
      player('p:1', beside.x, beside.y, { inside: 'west-house', energy: { value: 40 } }),
      player('p:2', beside.x, beside.y + 1, { inside: 'west-house', energy: { value: 20 } }),
      player('p:3', dx, dy + 1, { energy: { value: 20 } }),
    ]);
    t.pass(100);
    t.input('sleep', { playerId: 'p:1' });
    // She lies on the bed's own cell; the floor beside it is free for others.
    expect(t.p('p:1').sleep).toMatchObject({ on: 'bed', thingId: bed1.id, from: beside });
    expect(t.p('p:1').position).toEqual({ x: bed1.cells[0][0], y: bed1.cells[0][1] });
    expect(t.sees('p:2').things.find((x) => x.id === bed1.id)).toMatchObject({ state: 'taken', sleeper: 'p:1', actions: [] });
    // The bed is taken: the next one to sleep beside it is on the floor. Outdoors it is the ground.
    t.input('sleep', { playerId: 'p:2' });
    expect(t.p('p:2').sleep).toMatchObject({ on: 'ground' });
    t.input('sleep', { playerId: 'p:3' });
    expect(t.p('p:3').sleep).toMatchObject({ on: 'ground' });
    // 60 points take 20.4 minutes in a bed; on the ground they would take 40.8, and the ground only
    // rests a sleeper to 60 (town-4rn.13): from 20 that is 27.2 minutes.
    expect(SLEEP_SPOTS.bed.fillMs * 2).toBe(SLEEP_SPOTS.ground.fillMs);
    t.pass(21 * MIN);
    // Awake, she stands where she got in from.
    expect(t.p('p:1').sleep).toBeUndefined();
    expect(t.p('p:1').position).toEqual(beside);
    // With someone standing there, on the free cell nearest it.
    t.p('p:1').energy!.value = 40;
    t.p('p:1').energy!.level = 1;
    t.input('sleep', { playerId: 'p:1' });
    t.p('p:3').position = { ...beside };
    t.p('p:3').inside = 'west-house';
    t.input('moveTo', { playerId: 'p:1', destination: null });
    expect(t.p('p:1').sleep).toBeUndefined();
    expect(t.p('p:1').position).not.toEqual(beside);
    expect(isWalkable(map, t.p('p:1').position)).toBe(true);
    expect(Math.hypot(t.p('p:1').position.x - beside.x, t.p('p:1').position.y - beside.y)).toBeLessThan(1.5);
    expect(t.p('p:2').sleep).toBeDefined();
    expect(t.p('p:2').energy!.value).toBeLessThan(75);
    expect(t.sees('p:1').things.find((x) => x.id === bed1.id)).toMatchObject({ state: 'free', actions: ['sleep'] });
    // Asleep, nobody goes through a door.
    expect(() => t.input('useDoor', { playerId: 'p:2' })).toThrow("Can't use a door while asleep");
  });

  test('a night in a bed lasts until morning, and a half rested player may go to one at once (town-4rn.15, town-4rn.17)', () => {
    const beside = { x: bed1.cells[1][0] + 1, y: bed1.cells[1][1] };
    const t = town([
      player('p:1', beside.x, beside.y, { inside: 'west-house', energy: { value: 60 } }),
      player('p:2', dx, dy + 1, { energy: { value: 60 } }),
    ]);
    t.pass(100); // the first tick only starts the clock
    t.input('setClock', { phase: 'night' });
    // Half rested: a bed, but not the ground again; well rested, neither.
    expect(() => t.input('sleep', { playerId: 'p:2' })).toThrow('Not tired');
    t.p('p:1').energy!.value = 61;
    expect(() => t.input('sleep', { playerId: 'p:1' })).toThrow('Not tired');
    t.p('p:1').energy!.value = 60;
    t.input('sleep', { playerId: 'p:1' });
    expect(t.p('p:1').sleep).toMatchObject({ on: 'bed' });
    // Rested after 13.6 minutes, with the night 20 long: she sleeps on, still full, until morning.
    t.pass(19 * MIN);
    expect(t.p('p:1').energy!.value).toBe(100);
    expect(t.p('p:1').sleep).toBeDefined();
    t.pass(MIN + 1000);
    expect(t.p('p:1').sleep).toBeUndefined();
    expect(t.p('p:1').energy!.value).toBeGreaterThan(98);
    const woke = t.game.events.filter((e) => e.data.kind === 'wokeUp').map((e) => e.data);
    expect(woke).toMatchObject([{ playerId: 'p:1', reason: 'rested', phase: 'morning' }]);
  });
});
