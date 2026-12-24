// The draughts table (town-7lw.1): sitting down, getting up and talking across it, on the real map.
import { Game } from './game';
import { SerializedPlayer } from './player';
import { defaultWorldMap } from '../map';
import { applyMapRefresh, isWalkable } from './mapRefresh';
import { shortestWalk } from './meeting';
import { DRAUGHTS_TABLE, chairAt, sittersAt } from './seating';
import { BED, DOOR, thingsInView } from './things';

const map = defaultWorldMap();
const things = map.things!;
const table = things.find((t) => t.kind === DRAUGHTS_TABLE)!;
const [left, , right] = table.cells.map(([x, y]) => ({ x, y }));
const room = 'east-house';
const floor = (dx: number) => ({ x: left.x + dx, y: left.y - 1 });

const player = (id: string, at: { x: number; y: number }, extra: Partial<SerializedPlayer> = {}): SerializedPlayer => ({
  id,
  human: `key-${id}`,
  lastInput: 0,
  position: at,
  facing: { dx: 0, dy: 1 },
  speed: 0,
  inside: room,
  hunger: { value: 100 },
  social: { value: 100 },
  energy: { value: 100 },
  ...extra,
});

function town(players: SerializedPlayer[]) {
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const game = new Game(engine, 'world' as any, {
    world: { nextId: 100, players, conversations: [], agents: [] },
    playerDescriptions: [],
    agentDescriptions: [],
    worldMap: map,
  });
  let now = 1000;
  const p = (id: string) => game.world.players.get(id as any)!;
  const input = (name: any, args: any) => {
    game.beginStep(now);
    return game.handleInput(now, name, args);
  };
  const pass = (ms: number) => {
    for (let left = ms; left > 0; left -= 100) {
      for (const id of game.world.players.keys()) game.handleInput(now, 'touch', { playerId: id });
      game.beginStep(now);
      game.tick((now += 100));
    }
  };
  const sit = (id: string, chair = 0) => input('sit', { playerId: id, thingId: table.id, chair });
  const chairs = () => sittersAt(game.world.players.values(), table).map((s) => s?.id);
  return { game, p, input, pass, sit, chairs };
}

test('two sit across from each other; a third finds no chair; nobody else is turned out', () => {
  const t = town([player('p:1', floor(0)), player('p:2', floor(1)), player('p:3', floor(2))]);
  t.sit('p:1', 0);
  // The chair asked for has just been taken: the other one.
  t.sit('p:2', 0);
  expect(t.chairs()).toEqual(['p:1', 'p:2']);
  expect(t.p('p:1')).toMatchObject({ position: left, facing: { dx: 1 } });
  expect(t.p('p:2')).toMatchObject({ position: right, facing: { dx: -1 } });
  expect(() => t.sit('p:3')).toThrow('All chairs are taken');
  const seen = (meId: string) =>
    thingsInView({
      from: t.p(meId).position, meId, things, states: new Map(), places: [], inside: room,
      eaterOf: () => undefined, nameOf: (id) => id, canSeePlayer: () => true,
      sittersOf: (thing) => sittersAt(t.game.world.players.values(), thing).map((s) => s?.id),
    }).find((x) => x.kind === DRAUGHTS_TABLE)!;
  expect(seen('p:3')).toMatchObject({ state: 'taken', text: 'p:1 and p:2 are seated', freeChairs: 0, actions: [] });
  t.input('leave', { playerId: 'p:1' });
  expect(seen('p:3')).toMatchObject({ state: 'one chair free', text: 'p:2 is seated; one chair is free', actions: ['sit'] });
  expect(seen('p:2')).toMatchObject({ text: 'you are seated; one chair is free', actions: [] });
});

test('whatever takes a player off the chair puts them on the floor and frees it', () => {
  const ways: Array<[string, (t: ReturnType<typeof town>) => void]> = [
    ['stopping', (t) => t.input('moveTo', { playerId: 'p:1', destination: null })],
    ['walking', (t) => t.input('moveTo', { playerId: 'p:1', destination: { x: left.x + 3, y: left.y - 2 } })],
    ['falling asleep from exhaustion', (t) => { t.p('p:1').energy = { value: 0.001, level: 2 }; t.pass(1000); }],
  ];
  for (const [way, off] of ways) {
    const t = town([player('p:1', floor(0)), player('p:2', floor(2))]);
    t.sit('p:1');
    // Someone stands beside the chair.
    t.p('p:2').position = floor(0);
    off(t);
    expect([way, t.chairs()]).toEqual([way, [undefined, undefined]]);
    const { x, y } = t.p('p:1').position;
    expect([way, isWalkable(t.game.worldMap, { x: Math.round(x), y: Math.round(y) })]).toEqual([way, true]);
    expect(t.p('p:1').position).not.toEqual(floor(0));
    expect([way, Math.abs(x - left.x) <= 1]).toEqual([way, true]);
  }
});

test('what a seated player puts down lies on the floor beside the chair', () => {
  const t = town([player('p:1', floor(0), { carrying: { kind: 'wheat', count: 3 } })]);
  t.sit('p:1', 1);
  t.input('drop', { playerId: 'p:1' });
  expect([...t.game.world.stacks.values()]).toMatchObject([{ kind: 'wheat', count: 3, x: right.x + 1, y: right.y }]);
});

test('two at the table talk without getting up; someone further off is walked over to', () => {
  const t = town([player('p:1', floor(0)), player('p:2', floor(2)), player('p:3', { x: left.x + 5, y: left.y - 3 })]);
  const talk = (from: string, to: string) => {
    t.input('startConversation', { playerId: from, invitee: to });
    const c = [...t.game.world.conversations.values()].at(-1)!;
    t.pass(3000);
    // A seated inviter waits in the chair for the answer.
    if (from === 'p:1') expect(t.p('p:1').seat).toBeDefined();
    t.input('acceptInvite', { playerId: to, conversationId: c.id });
    t.pass(15_000);
    expect(c.state()?.state).toBe('talking');
    return c;
  };
  t.sit('p:1', 0);
  t.sit('p:2', 1);
  const first = talk('p:1', 'p:2');
  expect(t.chairs()).toEqual(['p:1', 'p:2']);
  t.input('leaveConversation', { playerId: 'p:1', conversationId: first.id });
  t.pass(60_000);
  talk('p:1', 'p:3');
  expect(t.chairs()).toEqual([undefined, 'p:2']);
});

test('the table leaves the way to the door and to every bed clear, and is in no other house', () => {
  expect(things.filter((x) => x.kind === DRAUGHTS_TABLE)).toHaveLength(1);
  for (const [x, y] of table.cells) expect(isWalkable(map as any, { x, y })).toBe(false);
  const way = things.find((x) => x.kind === DOOR && x.area === room)!;
  const from = { x: way.cells[0][0], y: way.cells[0][1] };
  for (const bed of things.filter((x) => x.kind === BED && x.area === room)) {
    const [x, y] = bed.cells[1];
    expect(shortestWalk(map as any, from, { x, y })).not.toBeNull();
  }
});

test('chairs face each other whichever way the table stands; one that is taken away saves the game', () => {
  const facing = (cells: number[][]) => [0, 1].map((chair) => chairAt({ kind: DRAUGHTS_TABLE, cells }, chair)!.facing);
  expect(facing([[4, 4], [5, 4], [6, 4]])).toEqual([{ dx: 1, dy: 0 }, { dx: -1, dy: 0 }]);
  expect(facing([[4, 4], [4, 5], [4, 6]])).toEqual([{ dx: 0, dy: 1 }, { dx: 0, dy: -1 }]);
  const t = town([player('p:1', floor(0)), player('p:2', floor(1))]);
  t.input('askToPlay', { playerId: 'p:1', to: 'p:2', sit: { thingId: table.id, chair: 0 } });
  t.input('askToPlay', { playerId: 'p:2', to: 'p:1', sit: { thingId: table.id, chair: 1 } });
  applyMapRefresh(t.game, 2000, { ...map, things: things.filter((x) => x.id !== table.id) });
  expect(t.p('p:1').seat).toBeUndefined();
  expect(t.game.world.draughts.get(table.id)?.finished).toBeUndefined();
  expect(t.game.savedDraughts.at(-1)).toMatchObject({ pair: 'key-p:1|key-p:2', saved: { moves: 0 } });
});

test('a door gets a player up and ends their game; from one table to another, they leave the first', () => {
  const near = (t: ReturnType<typeof town>, extra: any) => { t.game.worldMap.things = [...things, extra]; };
  const playing = () => {
    const t = town([player('p:1', floor(0)), player('p:2', floor(1))]);
    t.input('askToPlay', { playerId: 'p:1', to: 'p:2', sit: { thingId: table.id, chair: 0 } });
    t.input('askToPlay', { playerId: 'p:2', to: 'p:1', sit: { thingId: table.id, chair: 1 } });
    return t;
  };
  const t = playing();
  const door = things.find((x) => x.kind === DOOR && x.area === room)!;
  near(t, { ...door, id: 'door:near', cells: [[left.x - 1, left.y]] });
  t.input('useDoor', { playerId: 'p:1' });
  expect([t.p('p:1').seat, t.p('p:1').inside]).toEqual([undefined, undefined]);
  expect(t.game.world.draughts.get(table.id)?.finished).toMatchObject({ how: 'left' });
  const u = playing();
  near(u, { ...table, id: 'table:near', cells: table.cells.map(([x, y]) => [x, y + 1]) });
  u.input('sit', { playerId: 'p:1', thingId: 'table:near', chair: 0 });
  expect(u.p('p:1')).toMatchObject({ seat: { thingId: 'table:near' }, position: { x: left.x, y: left.y + 1 } });
  expect(u.chairs()).toEqual([undefined, 'p:2']);
  expect(u.game.world.draughts.get(table.id)?.finished).toMatchObject({ how: 'left' });
});

test('walking from a chair to the spot one gets up onto arrives there, and the town goes on', () => {
  const t = town([player('p:1', floor(0))]);
  t.sit('p:1', 1);
  const { beside } = t.p('p:1').seat!;
  t.game.events.length = 0;
  t.input('moveTo', { playerId: 'p:1', destination: beside });
  expect(() => t.pass(1000)).not.toThrow();
  expect(t.p('p:1').position).toEqual(beside);
  expect(t.p('p:1').seat ?? t.p('p:1').pathfinding ?? t.p('p:1').commitment).toBeUndefined();
  const told = t.game.events.map(({ data }) => data as { kind: string }).filter(({ kind }) => kind === 'arrived' || kind === 'stopped');
  expect(told).toMatchObject([{ kind: 'arrived', playerId: 'p:1', position: beside, destination: beside }]);
});
