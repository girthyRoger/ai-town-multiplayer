// The engine and the player API agree on every declared command (town-gko.2): the same commands, from the
// same start, leave the same world whether the engine applies them (Game.handleInput) or the player API
// replays them while they are queued (carryState in convex/town.ts).
import { TRADES } from './aiTown/practice';
import { boughtToday } from './aiTown/buyers';
import { loadChapter, storedChapter } from './aiTown/chapter';
import { COMMANDS } from './aiTown/commands';
import type { Kept } from './aiTown/kept';
import { STACK_KINDS, stackLimit } from './aiTown/stacks';
import { readyOven } from './aiTown/oven.forTests';
import { Rows } from './aiTown/asOf';
import { PlacedRow, addPlaced, unpack } from './aiTown/placed';
import { Plot, nobodys } from './aiTown/soil';
import { plotIn } from './aiTown/soil.forTests';
import { Shelf, counterRows, shelfKey } from './aiTown/shelves';
import { blocksOf } from './aiTown/soilBlocks';
import { storedRows } from './aiTown/stored';
import type { Store } from './aiTown/stores';
import { feesPaid, makeMap } from './aiTown/coinsTown.forTests';
import { Game } from './aiTown/game';
import { inputs } from './aiTown/inputs';
import { SerializedPlayer } from './aiTown/player';
import { mapNow } from './aiTown/mapNow';
import { Visit, waresFor } from './aiTown/merchant';
import { TREAT_KINDS } from './aiTown/treats';
import { isFelled } from './aiTown/trees';
import { TILE_CLASS } from '../data/tileClasses';
import { World, SerializedWorld } from './aiTown/world';
import type { Point } from './util/types';
import { v } from 'convex/values';
import { Town, command, engineInputs, townOf } from './aiTown/command';
import { LAYOUTS, roomRect } from './aiTown/rooms';
import { takeDown } from './aiTown/takeDown';
import { standing } from './aiTown/placedTown.forTests';
import { worn } from './aiTown/toolTown.forTests';
import { workOf } from './aiTown/crafting';
import { WORKS, WORK_KINDS, WorkKind, goesOnTalking } from './aiTown/works';
import type { SerializedWorldMap } from './aiTown/worldMap';
import { carryState } from './playerApi';
import { memoryDb } from './util/memoryDb.forTests';

type Input = [name: string, args: Record<string, unknown>];
/** `grove`: with trees where what is built is, west of them all. */
type Start = { grove?: true; players?: Record<string, Partial<SerializedPlayer>>; world?: Partial<SerializedWorld>; soil?: Plot[]; placed?: PlacedRow[]; stored?: Store[]; counters?: Shelf[] };

const item = (count: number, what: string) => ({ what, count, when: 'now' as const });
const owed = (count: number, what: string, by: number) => ({ what, count, when: { by } });
const RUNNING = { id: 5, firstDay: 1, days: 168 };
const MARKET = 'counter:market:1';
const THINGS = [
  { id: 'chest:1', kind: 'chest', cells: [[9, 4]] as Array<[number, number]> },
  { id: 'stand:1', kind: 'stand', cells: [[10, 4]] as Array<[number, number]> },
  { id: 'barrel:1', kind: 'barrel', cells: [[10, 6]] as Array<[number, number]> },
  { id: 'oven:1', kind: 'oven', cells: [[12, 6]] as Array<[number, number]> },
  // In reach of Rosa.
  { id: 'windmill:1', kind: 'windmill', cells: [[8, 4]] as Array<[number, number]> },
  // In reach of Cy.
  { id: 'bookshelf:1', kind: 'bookshelf', cells: [[12, 4]] as Array<[number, number]> },
  { id: 'board:1', kind: 'board', cells: [[18, 4]] as Array<[number, number]> },
  // Anyone's, by the board.
  { id: MARKET, kind: 'counter', cells: [[19, 4]] as Array<[number, number]> },
  // Where p:1 stands, by the pond.
  { id: 'fishing-spot:1', kind: 'fishing spot', cells: [[9, 5], [8, 5]] as Array<[number, number]> },
  // In reach of Bo and Cy.
  { id: 'tree:11,3', kind: 'tree', cells: [[11, 4], [11, 3]] as Array<[number, number]> },
  // In reach of p:1.
  { id: 'bush:1', kind: 'berry bush', cells: [[8, 6]] as Array<[number, number]> },
  { id: 'copper-rock:4,5', kind: 'copper rock', cells: [[4, 5]] as Array<[number, number]> },
  // In reach of all three but p:1.
  { id: 'fire-pit:1', kind: 'fire pit', cells: [[11, 6]] as Array<[number, number]> },
];
/** A cell of soil that is a player's; `at`: where, in reach of Rosa unless told otherwise. */
const soil = (state: Parameters<typeof plotIn>[2], whose = 'p:1', at: [number, number] = [9, 5]) => plotIn(...at, state, 'wheat', `human ${whose}`);
// Some of its ground is of a site at (3, 9), and some of the gap round that.
const GROVE = [[4, 12], [6, 12], [8, 12], [6, 8]].map(([x, y]) => ({ id: `tree:${x},${y}`, kind: 'tree', cells: [[x, y - 1], [x + 1, y - 1], [x, y], [x + 1, y]] as Array<[number, number]> }));
const FLOWERS_AT = [[4, 10], [5, 9], [2, 8]];
const stumps = (felledFor = 5000) => GROVE.map(({ id }) => ({ id, felledFor }));
const WORKBENCH: PlacedRow = { id: 'workbench:10,4', kind: 'workbench', x: 10, y: 4, idleFor: 0, asOf: 0 };
/** An anvil in reach of all three; `whose`: its owner. */
const anvil = (whose: string, price?: number): PlacedRow => ({ id: 'anvil:10,4', kind: 'anvil', x: 10, y: 4, owner: { character: `human ${whose}`, name: whose }, ...(price ? { price } : {}), idleFor: 0, asOf: 0 });
/** A bed or a chest in a house of theirs, in reach of all three; the house is far off. */
const inHouse = (kind: string, whose: string, more: Partial<PlacedRow> = {}): PlacedRow[] => [
  { id: 'house:30,30', kind: 'house', x: 30, y: 30, owner: { character: `human ${whose}`, name: whose }, idleFor: 0, asOf: 0 },
  { id: `${kind}:10,4`, kind, x: 10, y: 4, area: 'house:30,30', idleFor: 0, asOf: 0, ...more },
];
const sawBench = (whose: string, price?: number): PlacedRow => ({ ...anvil(whose, price), id: 'saw-bench:10,4', kind: 'saw bench' });
/** A counter in reach of all three. */
const counterOf = (whose: string): PlacedRow => ({ ...anvil(whose), id: 'counter:10,4', kind: 'counter' });
/** What someone has on it, unless told otherwise. */
const shelf = (whose: string, more: Partial<Shelf> = {}): Shelf => ({ counter: 'counter:10,4', who: { character: `human ${whose}`, name: whose }, wares: [], orders: [], waiting: [], ...more });
const forSale = (kind: string, count: number, price: number) => ({ kind, price, items: [{ kind, count }] });
const axe = (wear?: number) => ({ kind: 'wooden axe', count: 1, ...(wear ? { wear } : {}) });
const HOE = { kind: 'wooden hoe', count: 1 };
const LIT = { id: 'fire-pit:1', burnsFor: 1_000_000 };
const STOCKED_PIT = { ...LIT, water: 3, holds: [{ kind: 'potato', count: 2 }, { kind: 'cooked fish', count: 1 }] };
const BUILT_PIT: PlacedRow = { id: 'fire-pit:11,6', kind: 'fire pit', x: 11, y: 6, idleFor: 0, state: { burnsFor: 1_000_000 }, asOf: 0 };
const COOKING = { doing: 'cooking' as const, thingId: 'fire-pit:1', left: 9, done: 1, raw: { count: 2, age: 5 } };
/** Something being built, west of them all: where nothing else is. */
const site = (kind: string, brought: Record<string, number> = {}, more: Partial<PlacedRow> = {}): PlacedRow =>
  ({ id: `${kind.replaceAll(' ', '-')}:3,9`, kind, x: 3, y: 9, site: { brought: Object.entries(brought).map(([k, count]) => ({ kind: k, count })), done: 0 }, idleFor: 700, asOf: 0, ...more });
const HERS = { owner: { character: 'human p:1', name: 'Rosa' } };
/** A straw bed of Rosa's, and a lean-to with nothing in it. */
const [LAID, ROOF] = ['straw bed', 'lean-to'].map((kind) => site(kind, {}, { ...HERS, site: undefined }));
/** Rosa west of a site, with what she carries or has on her belt. */
const atSite = (more: Partial<SerializedPlayer> = {}) => ({ 'p:1': { position: { x: 2, y: 10 }, ...more } });
const wood = (count: number) => ({ carrying: { kind: 'wood', count } });
const MALLET = { belt: [{ kind: 'mallet', count: 1 }] };
const WORN_SMITHY = site('smithy', {}, { ...HERS, site: undefined, state: { wear: 60 } });
/** Nobody's bakery, with what comes with it and a chest. */
const ABANDONED: PlacedRow[] = [
  site('bakery', {}, { site: undefined, room: 0, upper: 1, idleFor: 0 }),
  { id: 'oven:121,9', kind: 'oven', x: 121, y: 9, area: 'bakery:3,9', idleFor: 0, asOf: 0, state: { flour: 3, wear: 20 } },
  { id: 'chest:120,9', kind: 'chest', x: 120, y: 9, area: 'bakery:3,9', idleFor: 0, asOf: 0 },
];
const KNIFE = { belt: [{ kind: 'copper knife', count: 1 }] };
/** Out of reach of where they stand in a row, to the west: a rock. */
const ROCK = { id: 'copper-rock:4,5', kind: 'copper rock', cells: [[4, 5]] as Array<[number, number]> };
const [BY_ROCK, IN_SMITHY, BY_GROVE] = [{ x: 4, y: 6 }, { x: 4, y: 15 }, { x: 2, y: 10 }];
const atRock = (more: Partial<SerializedPlayer> = {}): Start => ({ players: { 'p:1': { position: BY_ROCK, belt: [{ kind: 'wooden pickaxe', count: 1 }], ...more } } });
/** Rosa between a furnace and an anvil with what is made there in them; `owner`: whose smithy they are fitted into. */
const smithyThings = (owner: PlacedRow['owner']): PlacedRow[] => {
  const holds = (...kinds: string[]) => ({ state: { holds: kinds.map((kind) => ({ kind, count: 9 })) } });
  const fitted = (kind: string, x: number, more: Partial<PlacedRow>): PlacedRow => ({ id: `${kind}:${x},15`, kind, x, y: 15, idleFor: 0, asOf: 0, ...more });
  return [site('smithy', { wood: 1 }, { id: 'smithy:15,15', x: 15, y: 13, owner }), fitted('furnace', 3, { area: 'smithy:15,15', ...holds('copper ore', 'wood') }), fitted('anvil', 5, { area: 'smithy:15,15', ...holds('copper', 'wood') })];
};
const OTHERS = { character: 'human p:2', name: 'Bo' };
const atSmithy = (more: Partial<SerializedPlayer> = {}, owner: PlacedRow['owner'] = HERS.owner): Start => ({ placed: smithyThings(owner), players: { 'p:1': { position: IN_SMITHY, ...more } } });
const talk = (...ids: string[]): SerializedWorld['conversations'][number] => ({
  id: 'c:50', creator: ids[0], created: 0, numMessages: 0, participants: ids.map((playerId) => ({ playerId, invited: 0, status: { kind: 'participating', started: 0 } })),
});

const tileOf = (classId: string) => Number(Object.entries(TILE_CLASS).find(([, c]) => c === classId)![0]);
/** A chest, a stand and a barrel in reach of Rosa and Bo, a barrel and an oven in reach of Cy, a tile of the pond in reach of Rosa, and flowers further west. */
function meadow({ placed = [], grove }: Start) {
  // What somebody put up is where the map has its own.
  const map = makeMap([...THINGS.filter(({ cells: [[x, y]] }) => !placed.some((p) => p.x === x && p.y === y)), ...(grove ? GROVE : [])]);
  map.bgTiles[0][8][6] = tileOf('water.open');
  map.objectTiles[0][8][6] = 1;
  const over = map.bgTiles[0].map((column) => column.map(() => -1));
  for (const [x, y] of FLOWERS_AT) over[x][y] = tileOf('ground.flowers');
  map.bgTiles.push(over);
  return map;
}

// What is saved in tables of its own was saved this long ago, at the town's first moment: both have to pass that time.
const SINCE_SAVED = 5000;
// So much passes between the two queues of a round.
const TIME_BETWEEN = 1000;

/** Rosa (p:1), Bo (p:2) and Cy (p:3) in a row by them, and a built-in character (p:9). */
function startWorld({ players = {}, world = {}, soil: plots = [], placed = [], stored = [], counters = [] }: Start): { saved: SerializedWorld; rows: Rows } {
  const ids = ['p:1', 'p:2', 'p:3', 'p:9'];
  const row = ids.map((id, i) => ({
    id, lastInput: 0, position: { x: 9 + i, y: 5 }, facing: { dx: 1, dy: 0 }, speed: 0,
    ...(id === 'p:9' ? {} : { human: `human ${id}`, energy: { value: 90 }, hunger: { value: 90 } }),
    ...players[id],
  }));
  // Saved once by the engine, so that both start from what is stored.
  const saved = new World({ nextId: 100, conversations: [], agents: [], players: row, rents: feesPaid(['human p:3']), clock: { time: SINCE_SAVED }, ...world }).serialize();
  // It was saved without what is placed, and what is in that is somebody's too.
  if (world.putBy) saved.putBy = world.putBy;
  return { saved, rows: { placed, soil: blocksOf(plots, 0), stored: storedRows(stored, 0), counters: counterRows(new Map(counters.map((s) => [shelfKey(s.counter, s.who.character), s])), 0) } };
}

/** The goods and coins kept, by character; what they are to be told is the engine's own. */
const whatIsKept = (kept: Iterable<Kept>) => [...kept].filter((k) => k.items.length || k.coins).map(({ character, items, coins }) => ({ character, items, coins }));

/** The map as it is now: what a command that puts something up, or takes it away, changes. */
const mapSeen = ({ width, things, places = [], areas = [], bgTiles, objectTiles }: SerializedWorldMap) => ({ width, things, places, areas, bgTiles, objectTiles });

/** What the commands can change, and all else of the players: as the engine has it, and as the player API does. Who laid what on the ground is the engine's own. */
const seen = (w: Pick<SerializedWorld, 'bought' | 'rents' | 'clock' | 'chapter' | 'merchant'>, { soil, placed, counters, putBy, allowed, jobs, posts }: Pick<Town['world'], 'soil' | 'placed' | 'counters' | 'putBy' | 'allowed' | 'jobs' | 'posts'>, players: Array<{ id: string }>, stores: Iterable<unknown>, offers: unknown[], stacks: Iterable<unknown>, things: Iterable<unknown>, debts: unknown[], kept: Iterable<Kept>) =>
  // As JSON, since a field that is undefined is none in the database. The idle kick's time is the engine's own.
  JSON.parse(JSON.stringify({ putIn: [...putBy.values()].filter((p) => !p.id.startsWith('stack:')), soil: [...soil.values()], placed: [...placed.values()], counters: [...counters.values()], players: players.map((p) => ({ ...p, lastInput: 0 })), stores: [...stores], offers, stacks: [...stacks], things: [...things], debts, allowed, jobs, posts, kept: whatIsKept(kept), bought: boughtToday(w.bought, w.clock), rents: w.rents, merchant: w.merchant, chapter: loadChapter(w.chapter) }));

const both = (start: Start, queue: Input[]) => bothFrom(startWorld(start), meadow(start), queue);
/** `later`: the world as the engine saves it once so much more time has passed. */
async function bothFrom({ saved, rows }: ReturnType<typeof startWorld>, map: SerializedWorldMap, queue: Input[]) {
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const game = new Game(engine, 'world' as any, { world: structuredClone(saved), ...structuredClone(rows), playerDescriptions: [], agentDescriptions: [], worldMap: map });
  const look = () => {
    // The states and the stores of the world itself, those of what is placed among them.
    const { world } = game;
    const w = world.serialize();
    return seen(w, world, w.players, world.stores.values(), w.offers ?? [], w.stacks ?? [], world.things.values(), w.debts ?? [], w.kept ?? []);
  };
  const before = look();
  const answers = queue.map(([name, args]) => {
    try {
      game.handleInput(1000, name as any, args as any);
      return 'done';
    } catch (e) {
      return (e as Error).message;
    }
  });

  const { db } = memoryDb();
  const engineId = await db.insert('engines', { processedInputNumber: 6 });
  const worldId = await db.insert('worlds', saved);
  await db.insert('maps', { worldId, ...map });
  for (const row of rows.soil) await db.insert('soilBlocks', { worldId, ...row });
  for (const row of rows.placed) await db.insert('placed', { worldId, ...row });
  for (const row of rows.stored) await db.insert('stored', { worldId, ...row });
  for (const row of rows.counters) await db.insert('counters', { worldId, ...row });
  for (const [i, [name, args]] of queue.entries()) await db.insert('inputs', { engineId, number: 7 + i, name, args, _creationTime: 1000 });
  const world = await db.get(worldId);
  const carry = await carryState(db as any, engineId, world);
  const players = world.players.map((p: { id: string }) => carry.carrierOf(p.id));
  const replayed = seen({ bought: carry.bought, merchant: carry.town.world.merchant, rents: carry.town.world.rents, clock: world.clock, chapter: storedChapter(carry.chapterNow) }, carry.town.world, players, carry.stores.values(), carry.offers, carry.stacks.values(), carry.states.values(), carry.town.world.debts, carry.town.world.kept.values());
  const maps = { engine: mapSeen(game.worldMap), replayed: carry.town.map && mapSeen(carry.town.map) };
  const later = (ms: number) => {
    for (let now = 1000; now <= 1000 + ms; now += 100) game.tick(now);
    return { saved: game.world.serialize(), rows: structuredClone(game.world.rows()) };
  };
  return { before, answers, engine: look(), replayed, maps, towns: { engine: townOf(game, 1000), replayed: carry.town }, later };
}

const bread = (count: number, age = 60_000) => ({ kind: 'bread', count, age });
const lies = (kind: string, count: number, x: number, y: number, age?: number) => ({ id: `stack:${x},${y}`, kind, count, x, y, ...(age ? { age } : {}) });
const GIVE = [item(3, 'bread')];
const WANT = [item(10, 'coins')];
const offerFrom = (from: string, to: string, more: object = {}) => ({ id: `from ${from}`, from, to, give: GIVE, want: WANT, at: 5, left: 50_000, ...more });
const sending = (playerId: string, to: string, more: object = {}): Input => ['offerTrade', { playerId, to, offer: 'new', give: GIVE, want: WANT, at: 9, ...more }];
const answering = (playerId: string, offer: string, what: string): Input => ['answerTrade', { playerId, offer, what, ...(what === 'accept' ? { done: true } : {}) }];
const ROSA_BO = { 'p:1': { carrying: bread(5), coins: 1 }, 'p:2': { coins: 12 } };
/** Bo owes Rosa 5 flour. */
const debt = (more: object = {}) => ({
  number: 1, owes: { character: 'human p:2', name: 'Bo' }, owed: { character: 'human p:1', name: 'Rosa' }, what: 'flour', count: 5, left: 5, by: 3, made: 1, offer: 'an offer', state: 'outstanding' as const, ...more,
});
const BO = { character: 'human p:2', name: 'Bo' };
const GONE = { character: 'gone', name: 'Dee' };
const ROSA_LETS_BO = { owner: { character: 'human p:1', name: 'Rosa' }, who: BO, what: 'fields' as const };
const jobOf = (more: object = {}) => ({ number: 1, hirer: { character: 'human p:1', name: 'Rosa' }, worker: BO, work: { doing: 'own' as const, words: 'mend the fence' }, by: 3, access: false, after: { what: 'coins', count: 6 }, made: 1, offer: 'an offer', done: 0, state: 'taken' as const, ...more });
const doing = (playerId: string, what: string): Input => ['doJob', { playerId, chapter: 5, job: 1, what }];
const postOf = (more: object = {}) => ({ number: 7, hirer: { character: 'human p:1', name: 'Rosa' }, work: { doing: 'own' as const, words: 'mend the fence' }, by: 3, access: false, now: { what: 'coins', count: 4 }, made: 1, state: 'up' as const, ...more });
const posting = (playerId: string, more: object = {}): Input => ['postJob', { playerId, chapter: 5, job: { work: { doing: 'own', words: 'sweep' }, by: 3, access: false }, ...more }];
const taking = (playerId: string, more: object = {}): Input => ['takePost', { playerId, chapter: 5, job: 7, ...more }];
const OVEN = readyOven({ flour: 2, water: 1 });
/** Four of the flour in the oven are Cy's. */
const FLOUR_OF_CY = { things: [{ id: 'oven:1', flour: 9 }], putBy: [{ id: 'oven:1', what: 'flour', shares: [{ character: 'human p:2', count: 5 }, { character: 'human p:3', count: 4 }] }] };
const withPlanks = (count: number, who: object = {}): Start => ({ placed: [WORKBENCH], players: { 'p:1': { belt: [{ kind: 'mallet', count: 1 }], ...who } }, world: { things: [{ id: WORKBENCH.id, holds: [{ kind: 'plank', count }] }] } });
const CHAIR = { carrying: { kind: 'chair', count: 1 } };
/** Rosa and Bo in her house, by the first place for a chair, where one stands or not. */
function rosasHouse(who: object, chair: boolean | 'of Bo' = false): Start {
  const placed = standing({ kind: 'house', x: 2, y: 9, owner: { character: 'human p:1', name: 'Rosa' } });
  const [x0, y0] = roomRect(0, LAYOUTS.houseRoom);
  const [dx, dy] = LAYOUTS.houseRoom.spots.find((s) => s.kind === 'chair')!.at;
  if (chair) addPlaced({ placed }, { kind: 'chair', x: x0 + dx, y: y0 + dy, area: 'house:2,9', ...(chair === 'of Bo' ? { owner: { character: 'human p:2', name: 'Bo' } } : {}) });
  const inIt = { inside: 'house:2,9', position: { x: x0 + dx, y: y0 + dy - 1 } };
  return { placed: [...placed.values()].map((p) => ({ ...p, asOf: 0 })), players: { 'p:1': { ...inIt, ...who }, 'p:2': { ...inIt, position: { x: x0 + dx - 1, y: y0 + dy }, ...CHAIR } } };
}
const AT_BOARD = { position: { x: 18, y: 5 } };
const MISERABLE = { feelings: [{ kind: 'sleptOnGround', left: 9e6 }, { kind: 'malnourished' }], level: 0 };
const ASLEEP = { sleep: { on: 'ground' as const, since: 0 } };
const owes = (bo: object = {}, rosa: object = {}) => ({ 'p:1': rosa, 'p:2': { carrying: { kind: 'flour', count: 9 }, ...bo } });
/** Bo pays: all of it, in the first debt, unless told otherwise. */
const paying = (more: object = {}): Input => ['pay', { playerId: 'p:2', character: 'human p:2', chapter: 5, debt: 1, count: 5, told: { to: 'Rosa', what: 'flour', left: 0, state: 'paid' }, ...more }];

/** The merchant sells south of the board: Rosa has had her chocolate, and there is no more rock candy. */
const visitOf = (more: Partial<Visit> = {}): Visit => ({
  state: 'selling', way: [[20, 6], [19, 6], [18, 6], [17, 6]], walked: 3, walkedFor: 9, at: { x: 17, y: 6 }, flute: { left: 9e5, seed: 7 },
  wares: waresFor(3, []).map((w) => ({ ...w, ...(w.kind === 'rock candy' ? { left: 0 } : {}), buyers: w.kind === 'chocolate' ? ['human p:1'] : [] })), ...more,
});
const AT_MERCHANT = (who: Partial<SerializedPlayer> = {}, more: Partial<Visit> = {}): Start => ({ players: { 'p:1': { ...AT_BOARD, coins: 25, ...who } }, world: { chapter: RUNNING, merchant: { chapter: 5, been: [], prices: [], visit: visitOf(more) } } });
const TEA = { carrying: { kind: 'pot of tea', count: 1 } };
const DOWN = { collapsed: { since: 0 }, energy: { value: 1, level: 2 }, body: { conditions: [] } };
const GIFT = { carrying: { kind: 'wrapped gift', count: 2 } };

// For every declared command (the type checker asks for a new one here): from a start, what the engine answers.
type Case = [what: string, start: Start, input: Input, answer: string];
const CASES: Record<keyof typeof COMMANDS, Case[]> = {
  equip: [
    ['out of the arms', { players: { 'p:1': { carrying: axe(40), belt: [axe(10)] } } }, ['equip', { playerId: 'p:1', tool: 'wooden axe' }], 'done'],
    ['two others hang there', { players: { 'p:1': { carrying: axe(40), belt: [HOE, HOE] } } }, ['equip', { playerId: 'p:1', tool: 'wooden axe' }], "Can't equip: beltFull"],
    ['in place of one that is named', { players: { 'p:1': { carrying: axe(40), belt: [HOE, HOE] } } }, ['equip', { playerId: 'p:1', tool: 'wooden axe', swap: 'wooden hoe' }], 'done'],
    ['in place of one that does not hang there', { players: { 'p:1': { carrying: axe(40), belt: [HOE] } } }, ['equip', { playerId: 'p:1', tool: 'wooden axe', swap: 'mallet' }], "Can't equip: notWorn"],
    ['not carried', { players: { 'p:1': { carrying: bread(2) } } }, ['equip', { playerId: 'p:1', tool: 'wooden axe' }], "Can't equip: notHeld"],
  ],
  unequip: [
    ['the more worn of two', { players: { 'p:1': { belt: [axe(40), axe(10)] } } }, ['unequip', { playerId: 'p:1', tool: 'wooden axe' }], 'done'],
    ['the arms are full', { players: { 'p:1': { carrying: bread(2), belt: [axe(10)] } } }, ['unequip', { playerId: 'p:1', tool: 'wooden axe' }], "Can't unequip: armsFull"],
    ['none there', {}, ['unequip', { playerId: 'p:1', tool: 'wooden axe' }], "Can't unequip: notWorn"],
  ],
  make: [
    ['one, of some of the wood', { placed: [WORKBENCH], players: { 'p:1': { carrying: { kind: 'wood', count: 5 } } } }, ['make', { playerId: 'p:1', food: 'wooden axe', count: 1, because: 'to fell' }], 'done'],
    ['several, in a mood', { placed: [WORKBENCH], players: { 'p:1': { carrying: { kind: 'wood', count: 5 } } } }, ['make', { playerId: 'p:1', food: 'mallet', count: 9, spirits: 'happy' }], 'done'],
    ['too little wood', { placed: [WORKBENCH], players: { 'p:1': { carrying: { kind: 'wood', count: 1 } } } }, ['make', { playerId: 'p:1', food: 'wooden axe' }], "Can't make: notCarried"],
    ['no workbench', { players: { 'p:1': { carrying: { kind: 'wood', count: 5 } } } }, ['make', { playerId: 'p:1', food: 'wooden axe' }], "Can't make: none"],
  ],
  saw: [
    ['all the logs, at their own bench', { placed: [sawBench('p:1')], players: { 'p:1': wood(5) } }, ['saw', { playerId: 'p:1', food: 'plank', because: 'for a mill' }], 'done'],
    ['some, in a mood', { placed: [sawBench('p:1')], players: { 'p:1': wood(5) } }, ['saw', { playerId: 'p:1', food: 'plank', count: 2, spirits: 'happy' }], 'done'],
    ["at another's, paid for today", { placed: [sawBench('p:2', 3)], players: { 'p:1': wood(5) }, world: { rents: { day: 1, paid: [{ character: 'human p:1', thing: 'saw-bench:10,4' }] } } }, ['saw', { playerId: 'p:1', food: 'plank' }], 'done'],
    ["at another's, not paid for", { placed: [sawBench('p:2', 3)], players: { 'p:1': wood(5) } }, ['saw', { playerId: 'p:1', food: 'plank' }], "Can't saw: unpaid"],
    ["at another's, who lets nobody in", { placed: [sawBench('p:2')], players: { 'p:1': wood(5) } }, ['saw', { playerId: 'p:1', food: 'plank' }], "Can't saw: notLet"],
    ['no logs', { placed: [sawBench('p:1')] }, ['saw', { playerId: 'p:1', food: 'plank' }], "Can't saw: notCarried"],
    ['what is not sawn', { placed: [sawBench('p:1')], players: { 'p:1': wood(5) } }, ['saw', { playerId: 'p:1', food: 'bread' }], "Can't saw: noRecipe"],
    ['no bench', { players: { 'p:1': wood(5) } }, ['saw', { playerId: 'p:1', food: 'plank' }], "Can't saw: none"],
  ],
  stock: [
    ['some of it, on their own counter', { placed: [counterOf('p:1')], players: { 'p:1': wood(5) } }, ['stock', { playerId: 'p:1', kind: 'wood', count: 3, price: 2 }], 'done'],
    ['all, with what is there, at a new price', { placed: [counterOf('p:1')], counters: [shelf('p:1', { wares: [forSale('bread', 2, 1)] })], players: { 'p:1': { carrying: bread(5) } } }, ['stock', { playerId: 'p:1', kind: 'bread', count: 5, price: 4 }], 'done'],
    ['a worn tool, at the market', { players: { 'p:1': { ...AT_BOARD, carrying: axe(40) } } }, ['stock', { playerId: 'p:1', kind: 'wooden axe', count: 1, price: 4 }], 'done'],
    ['a second kind at the market', { counters: [shelf('p:1', { counter: MARKET, wares: [forSale('bread', 2, 1)] })], players: { 'p:1': { ...AT_BOARD, ...wood(2) } } }, ['stock', { playerId: 'p:1', kind: 'wood', count: 1, price: 4 }], "Can't stock: places"],
    ["another's counter", { placed: [counterOf('p:2')], players: { 'p:1': wood(5) } }, ['stock', { playerId: 'p:1', kind: 'wood', count: 3, price: 2 }], "Can't stock: notYours"],
    ['more than they carry', { placed: [counterOf('p:1')], players: { 'p:1': wood(2) } }, ['stock', { playerId: 'p:1', kind: 'wood', count: 3, price: 2 }], "Can't stock: tooMany"],
    ['another kind is carried now', { placed: [counterOf('p:1')], players: { 'p:1': wood(3) } }, ['stock', { playerId: 'p:1', kind: 'plank', count: 3, price: 2 }], "Can't stock: tooMany"],
    ['water', { placed: [counterOf('p:1')], players: { 'p:1': { carrying: { kind: 'water', count: 1 } } } }, ['stock', { playerId: 'p:1', kind: 'water', count: 1, price: 2 }], "Can't stock: spills"],
    ['for nothing', { placed: [counterOf('p:1')], players: { 'p:1': wood(2) } }, ['stock', { playerId: 'p:1', kind: 'wood', count: 1, price: 0 }], "Can't stock: badPrice"],
    ['no room for so many', { placed: [counterOf('p:1')], counters: [shelf('p:1', { waiting: [{ kind: 'wood', count: 10 * stackLimit('wood') }] })], players: { 'p:1': wood(2) } }, ['stock', { playerId: 'p:1', kind: 'wood', count: 1, price: 1 }], "Can't stock: full"],
    ['nothing carried', { placed: [counterOf('p:1')] }, ['stock', { playerId: 'p:1', kind: 'wood', count: 1, price: 1 }], "Can't stock: empty"],
    ['no counter', { players: { 'p:1': wood(2) } }, ['stock', { playerId: 'p:1', kind: 'wood', count: 1, price: 1 }], "Can't stock: noCounter"],
  ],
  unstock: [
    ['all of it, to wait there', { placed: [counterOf('p:1')], counters: [shelf('p:1', { wares: [forSale('bread', 2, 1), forSale('wood', 3, 1)], waiting: [{ kind: 'wood', count: 1 }] })] }, ['unstock', { playerId: 'p:1' }], 'done'],
    ['nothing for sale', { placed: [counterOf('p:1')] }, ['unstock', { playerId: 'p:1' }], "Can't unstock: nothing"],
  ],
  want: [
    ['the coins are set aside', { placed: [counterOf('p:1')], players: { 'p:1': { coins: 9 } } }, ['want', { playerId: 'p:1', kind: 'wood', count: 4, price: 2 }], 'done'],
    ['in place of the order before', { placed: [counterOf('p:1')], counters: [shelf('p:1', { orders: [{ kind: 'wood', price: 3, left: 4 }] })], players: { 'p:1': { coins: 0 } } }, ['want', { playerId: 'p:1', kind: 'wood', count: 2, price: 5 }], 'done'],
    ['too few coins', { placed: [counterOf('p:1')], players: { 'p:1': { coins: 7 } } }, ['want', { playerId: 'p:1', kind: 'wood', count: 4, price: 2 }], "Can't want: coins"],
    ['none', { placed: [counterOf('p:1')], players: { 'p:1': { coins: 7 } } }, ['want', { playerId: 'p:1', kind: 'wood', count: 0, price: 2 }], "Can't want: badCount"],
    ['a second kind at the market', { counters: [shelf('p:1', { counter: MARKET, orders: [{ kind: 'bread', price: 1, left: 1 }] })], players: { 'p:1': { ...AT_BOARD, coins: 9 } } }, ['want', { playerId: 'p:1', kind: 'wood', count: 1, price: 1 }], "Can't want: places"],
  ],
  unwant: [
    ['the coins not spent come back', { placed: [counterOf('p:1')], counters: [shelf('p:1', { orders: [{ kind: 'wood', price: 3, left: 4 }, { kind: 'bread', price: 1, left: 2 }] })] }, ['unwant', { playerId: 'p:1' }], 'done'],
    ['nothing asked for', { placed: [counterOf('p:1')] }, ['unwant', { playerId: 'p:1' }], "Can't unwant: nothing"],
  ],
  buyWare: [
    ['some of it', { placed: [counterOf('p:2')], counters: [shelf('p:2', { wares: [forSale('wood', 5, 2)] })], players: { 'p:1': { coins: 9 } } }, ['buyWare', { playerId: 'p:1', kind: 'wood', count: 3, price: 2 }], 'done'],
    ['of one who is away', { counters: [shelf('p:55', { counter: MARKET, wares: [forSale('wood', 5, 2)] })], players: { 'p:1': { ...AT_BOARD, coins: 10 } }, world: { chapter: RUNNING } }, ['buyWare', { playerId: 'p:1', kind: 'wood', count: 5, price: 2 }], 'done'],
    ['the cheapest', { counters: [shelf('p:2', { counter: MARKET, wares: [forSale('wood', 5, 3)] }), shelf('p:3', { counter: MARKET, wares: [forSale('wood', 5, 2)] })], players: { 'p:1': { ...AT_BOARD, coins: 10 } } }, ['buyWare', { playerId: 'p:1', kind: 'wood', count: 1, price: 2 }], 'done'],
    ['the least worn of two', { placed: [counterOf('p:2')], counters: [shelf('p:2', { wares: [{ kind: 'wooden axe', price: 2, items: [axe(40), axe(10)] }] })], players: { 'p:1': { coins: 9, carrying: bread(1) } } }, ['buyWare', { playerId: 'p:1', kind: 'wooden axe', count: 1, price: 2 }], 'done'],
    ['it is dearer now', { placed: [counterOf('p:2')], counters: [shelf('p:2', { wares: [forSale('wood', 5, 3)] })], players: { 'p:1': { coins: 9 } } }, ['buyWare', { playerId: 'p:1', kind: 'wood', count: 1, price: 2 }], "Can't buyWare: dearer"],
    ['more than there is', { placed: [counterOf('p:2')], counters: [shelf('p:2', { wares: [forSale('wood', 2, 3)] })], players: { 'p:1': { coins: 9 } } }, ['buyWare', { playerId: 'p:1', kind: 'wood', count: 3, price: 3 }], "Can't buyWare: tooMany"],
    ['too few coins', { placed: [counterOf('p:2')], counters: [shelf('p:2', { wares: [forSale('wood', 2, 3)] })], players: { 'p:1': { coins: 5 } } }, ['buyWare', { playerId: 'p:1', kind: 'wood', count: 2, price: 3 }], "Can't buyWare: coins"],
    ['their own', { placed: [counterOf('p:1')], counters: [shelf('p:1', { wares: [forSale('wood', 2, 3)] })], players: { 'p:1': { coins: 5 } } }, ['buyWare', { playerId: 'p:1', kind: 'wood', count: 1, price: 3 }], "Can't buyWare: notSold"],
    ['another kind in the arms', { placed: [counterOf('p:2')], counters: [shelf('p:2', { wares: [forSale('wood', 2, 1)] })], players: { 'p:1': { coins: 5, carrying: bread(1) } } }, ['buyWare', { playerId: 'p:1', kind: 'wood', count: 1, price: 1 }], "Can't buyWare: otherKind"],
  ],
  fill: [
    ['part of an order', { placed: [counterOf('p:2')], counters: [shelf('p:2', { orders: [{ kind: 'wood', price: 3, left: 4 }] })], players: { 'p:1': wood(3) } }, ['fill', { playerId: 'p:1', kind: 'wood', count: 2, price: 3 }], 'done'],
    ['the rest of the one that pays the most', { counters: [shelf('p:2', { counter: MARKET, orders: [{ kind: 'bread', price: 1, left: 4 }] }), shelf('p:3', { counter: MARKET, orders: [{ kind: 'bread', price: 3, left: 2 }] })], players: { 'p:1': { ...AT_BOARD, carrying: bread(2) } } }, ['fill', { playerId: 'p:1', kind: 'bread', count: 2, price: 3 }], 'done'],
    ['less is paid now', { placed: [counterOf('p:2')], counters: [shelf('p:2', { orders: [{ kind: 'wood', price: 2, left: 4 }] })], players: { 'p:1': wood(3) } }, ['fill', { playerId: 'p:1', kind: 'wood', count: 2, price: 3 }], "Can't fill: cheaper"],
    ['fewer are wanted now', { placed: [counterOf('p:2')], counters: [shelf('p:2', { orders: [{ kind: 'wood', price: 3, left: 1 }] })], players: { 'p:1': wood(3) } }, ['fill', { playerId: 'p:1', kind: 'wood', count: 2, price: 3 }], "Can't fill: fewer"],
    ['nobody wants it', { placed: [counterOf('p:2')], players: { 'p:1': wood(3) } }, ['fill', { playerId: 'p:1', kind: 'wood', count: 2, price: 3 }], "Can't fill: notWanted"],
  ],
  fetch: [
    ['all of the only kind', { placed: [counterOf('p:1')], counters: [shelf('p:1', { waiting: [{ kind: 'wood', count: 3 }] })] }, ['fetch', { playerId: 'p:1' }], 'done'],
    ['some of one of two', { placed: [counterOf('p:1')], counters: [shelf('p:1', { waiting: [{ kind: 'wood', count: 3 }, bread(2)] })] }, ['fetch', { playerId: 'p:1', kind: 'wood', count: 2 }], 'done'],
    ['which of two', { placed: [counterOf('p:1')], counters: [shelf('p:1', { waiting: [{ kind: 'wood', count: 3 }, bread(2)] })] }, ['fetch', { playerId: 'p:1' }], "Can't fetch: which"],
    ["what waits for another", { counters: [shelf('p:2', { counter: MARKET, waiting: [bread(2)] })], players: { 'p:1': AT_BOARD } }, ['fetch', { playerId: 'p:1' }], "Can't fetch: nothing"],
  ],
  woodwork: [
    ['a chair, of what is in it', withPlanks(5), ['woodwork', { playerId: 'p:1', food: 'chair', because: 'to sit' }], 'done'],
    ['no hammer', withPlanks(5, { belt: [] }), ['woodwork', { playerId: 'p:1', food: 'chair' }], "Can't woodwork: noTool"],
    ['too few planks', withPlanks(1), ['woodwork', { playerId: 'p:1', food: 'chair' }], "Can't woodwork: lacks"],
    ['the arms are full', withPlanks(5, { carrying: bread(1) }), ['woodwork', { playerId: 'p:1', food: 'chair' }], "Can't woodwork: otherKind"],
  ],
  place: [
    ['in their own house', rosasHouse(CHAIR), ['place', { playerId: 'p:1', piece: 'chair' }], 'done'],
    ['out in the town', { players: { 'p:1': { carrying: { kind: 'chair', count: 1 } } } }, ['place', { playerId: 'p:1', piece: 'chair' }], "Can't place: notInHouse"],
    ['another thing by now', { players: { 'p:1': wood(2) } }, ['place', { playerId: 'p:1', piece: 'chair' }], "Can't place: notFurniture"],
    ['nothing', {}, ['place', { playerId: 'p:1', piece: 'chair' }], "Can't place: empty"],
  ],
  takeUp: [
    ['a chair of theirs', rosasHouse({}, true), ['takeUp', { playerId: 'p:1', piece: 'chair' }], 'done'],
    ['the arms are full', rosasHouse(wood(1), true), ['takeUp', { playerId: 'p:1', piece: 'chair' }], "Can't takeUp: otherKind"],
    ['a chair of another\'s, let there no longer, with full arms', rosasHouse(wood(1), 'of Bo'), ['takeUp', { playerId: 'p:1', piece: 'chair' }], 'done'],
    ['none there', {}, ['takeUp', { playerId: 'p:1', piece: 'chair' }], "Can't takeUp: none"],
  ],
  mine: [
    ['a rock, with a reason', atRock(), ['mine', { playerId: 'p:1', because: 'for a pan' }], 'done'],
    ['more than there are, in a mood, in place of tilling', atRock({ tilling: { x: 2, y: 9, left: 9 } }), ['mine', { playerId: 'p:1', count: 9, spirits: 'happy' }], 'done'],
    ['no pickaxe', atRock({ belt: [axe()] }), ['mine', { playerId: 'p:1' }], "Can't mine: noPickaxe"],
    ['it is rubble', { ...atRock(), world: { things: [{ id: ROCK.id, minedFor: 9 }] } }, ['mine', { playerId: 'p:1' }], "Can't mine: rubble"],
    ['no rock by them', {}, ['mine', { playerId: 'p:2' }], "Can't mine: none"],
    ['asleep', atRock(ASLEEP), ['mine', { playerId: 'p:1' }], "Can't carry while asleep"],
  ],
  smelt: [
    ['as much as there is', atSmithy(), ['smelt', { playerId: 'p:1', food: 'copper' }], 'done'],
    ['a count, with some carried, in a mood', atSmithy({ carrying: { kind: 'copper', count: 2 } }), ['smelt', { playerId: 'p:1', food: 'copper', count: 2, spirits: 'low', because: 'for an axe' }], 'done'],
    ["another's furnace", atSmithy({}, OTHERS), ['smelt', { playerId: 'p:1', food: 'copper' }], "Can't smelt: notLet"],
    ['none of it in there', atSmithy(), ['smelt', { playerId: 'p:1', food: 'iron' }], "Can't smelt: lacks"],
    ['what is not smelted', atSmithy(), ['smelt', { playerId: 'p:1', food: 'nails' }], "Can't smelt: noRecipe"],
    ['talking', { ...atSmithy(), world: { conversations: [talk('p:1', 'p:2')] } }, ['smelt', { playerId: 'p:1', food: 'copper' }], "Can't work while in a conversation"],
  ],
  forge: [
    ['nails, with a mallet', atSmithy(MALLET), ['forge', { playerId: 'p:1', food: 'nails', count: 10 }], 'done'],
    ['a tool, with the arms full, in a mood', atSmithy({ ...MALLET, carrying: bread(1) }), ['forge', { playerId: 'p:1', food: 'copper axe', spirits: 'happy' }], 'done'],
    ['no hammer', atSmithy(), ['forge', { playerId: 'p:1', food: 'nails' }], "Can't forge: noTool"],
    ["another's anvil", atSmithy(MALLET, OTHERS), ['forge', { playerId: 'p:1', food: 'nails' }], "Can't forge: notLet"],
    ['no anvil', { players: { 'p:1': MALLET } }, ['forge', { playerId: 'p:1', food: 'nails' }], "Can't forge: none"],
  ],
  gut: [
    ['all they carry', { players: { 'p:1': { ...KNIFE, carrying: { kind: 'raw fish', count: 3, age: 9 } } } }, ['gut', { playerId: 'p:1', because: 'to keep them' }], 'done'],
    ['some of them', { players: { 'p:1': { ...KNIFE, carrying: { kind: 'raw fish', count: 3 } } } }, ['gut', { playerId: 'p:1', count: 2 }], 'done'],
    ['no knife', { players: { 'p:1': { carrying: { kind: 'raw fish', count: 3 } } } }, ['gut', { playerId: 'p:1' }], "Can't gut: noTool"],
    ['no fish', { players: { 'p:1': KNIFE } }, ['gut', { playerId: 'p:1' }], "Can't gut: notCarried"],
  ],
  sell: [
    ['all of it', { players: { 'p:1': { carrying: bread(5) } } }, ['sell', { playerId: 'p:1', kind: 'bread', count: 5 }], 'done'],
    ['some, as the limit is near', { players: { 'p:1': { carrying: bread(5), coins: 2 } }, world: { bought: { day: 1, purchases: [{ buyer: 'stand', kind: 'bread', count: 8 }] } } }, ['sell', { playerId: 'p:1', kind: 'bread', count: 3, unsold: 1 }], 'done'],
    ['what was bought another day is forgotten', { players: { 'p:1': { carrying: bread(5) } }, world: { bought: { day: 7, purchases: [{ buyer: 'stand', kind: 'bread', count: 10 }] } } }, ['sell', { playerId: 'p:1', kind: 'bread', count: 1 }], 'done'],
    ['the limit is reached', { players: { 'p:1': { carrying: bread(5) } }, world: { bought: { day: 1, purchases: [{ buyer: 'stand', kind: 'bread', count: 10 }] } } }, ['sell', { playerId: 'p:1', kind: 'bread', count: 5 }], "Can't sell: enough"],
    ['another kind is carried now', { players: { 'p:1': { carrying: bread(5) } } }, ['sell', { playerId: 'p:1', kind: 'wheat', count: 5 }], "Can't sell: otherKind"],
    ['asleep', { players: { 'p:1': { carrying: bread(5), ...ASLEEP } } }, ['sell', { playerId: 'p:1', kind: 'bread', count: 5 }], "Can't carry while asleep"],
    ['no CLI player', { players: { 'p:9': { position: { x: 9, y: 5 }, carrying: bread(5) } } }, ['sell', { playerId: 'p:9', kind: 'bread', count: 5 }], 'No CLI player p:9'],
    ['not in the town', {}, ['sell', { playerId: 'p:77', kind: 'bread', count: 5 }], 'No CLI player p:77'],
  ],
  deposit: [
    ['a tool, to one there', { players: { 'p:1': { carrying: axe(40) } }, world: { stores: [{ store: 'chest', character: 'human p:1', items: [axe(10)] }] } }, ['deposit', { playerId: 'p:1', store: 'chest' }], 'done'],
    ['all of it', { players: { 'p:1': { carrying: bread(5) } } }, ['deposit', { playerId: 'p:1', store: 'chest' }], 'done'],
    ['some, onto older ones', { players: { 'p:1': { carrying: bread(5) } }, world: { stores: [{ store: 'chest', character: 'human p:1', items: [bread(1, 90_000)] }] } }, ['deposit', { playerId: 'p:1', store: 'chest', count: 2 }], 'done'],
    ['nothing carried', {}, ['deposit', { playerId: 'p:1', store: 'chest' }], "Can't deposit: empty"],
    ['in a chest of their own, beside what is there', { placed: inHouse('chest', 'p:1'), stored: [{ store: 'chest:10,4', character: 'human p:1', items: [axe(10), bread(900, 90_000)] }], players: { 'p:1': { carrying: bread(5) } } }, ['deposit', { playerId: 'p:1', store: 'chest:10,4' }], 'done'],
    ["in another's chest", { placed: inHouse('chest', 'p:2'), players: { 'p:1': { carrying: bread(5) } } }, ['deposit', { playerId: 'p:1', store: 'chest:10,4' }], "Can't deposit: noStore"],
    ['another kind of store is in reach', { players: { 'p:1': { carrying: bread(5) } } }, ['deposit', { playerId: 'p:1', store: 'shed' }], "Can't deposit: noStore"],
    ['fainted', { players: { 'p:1': { carrying: bread(5), hunger: { value: 0, faintedFor: 1 } } } }, ['deposit', { playerId: 'p:1', store: 'chest' }], "Can't carry while fainted"],
  ],
  withdraw: [
    ['a tool, the least worn', { players: { 'p:1': { belt: [axe(20)] } }, world: { stores: [{ store: 'chest', character: 'human p:1', items: [axe(40), axe(10)] }] } }, ['withdraw', { playerId: 'p:1', store: 'chest', kind: 'wooden axe' }], 'done'],
    ['a tool, with no place for it', { players: { 'p:1': { carrying: bread(2), belt: [axe(20), axe(30)] } }, world: { stores: [{ store: 'chest', character: 'human p:1', items: [axe(10)] }] } }, ['withdraw', { playerId: 'p:1', store: 'chest', kind: 'wooden axe' }], "Can't withdraw: beltFull"],
    ['all of it', { world: { stores: [{ store: 'chest', character: 'human p:1', items: [bread(3)] }] } }, ['withdraw', { playerId: 'p:1', store: 'chest', kind: 'bread' }], 'done'],
    ['some, to what is carried', { players: { 'p:1': { carrying: bread(1, 90_000) } }, world: { stores: [{ store: 'chest', character: 'human p:1', items: [bread(3)] }] } }, ['withdraw', { playerId: 'p:1', store: 'chest', kind: 'bread', count: 2 }], 'done'],
    ['out of a chest of their own, the least worn', { placed: inHouse('chest', 'p:1'), stored: [{ store: 'chest:10,4', character: 'human p:1', items: [axe(40), axe(10), bread(3)] }] }, ['withdraw', { playerId: 'p:1', store: 'chest:10,4', kind: 'wooden axe' }], 'done'],
    ["out of another's chest", { placed: inHouse('chest', 'p:2'), stored: [{ store: 'chest:10,4', character: 'human p:2', items: [bread(3)] }] }, ['withdraw', { playerId: 'p:1', store: 'chest:10,4', kind: 'bread' }], "Can't withdraw: noStore"],
    ["another's is not theirs", { world: { stores: [{ store: 'chest', character: 'human p:2', items: [bread(3)] }] } }, ['withdraw', { playerId: 'p:1', store: 'chest', kind: 'bread' }], "Can't withdraw: none"],
  ],
  grab: [
    ['a tool, onto the belt', { players: { 'p:1': { carrying: bread(2) } }, world: { stacks: [lies('wooden axe', 1, 9, 6)] } }, ['grab', { playerId: 'p:1' }], 'done'],
    ['all of the nearest', { world: { stacks: [lies('wheat', 7, 9, 6), lies('bread', 2, 10, 5)] } }, ['grab', { playerId: 'p:1' }], 'done'],
    ['some, onto older ones', { players: { 'p:1': { carrying: bread(1, 90_000) } }, world: { stacks: [lies('bread', 4, 9, 5)] } }, ['grab', { playerId: 'p:1', kind: 'bread', count: 2 }], 'done'],
    ['none of that kind', { world: { stacks: [lies('wheat', 7, 9, 5)] } }, ['grab', { playerId: 'p:1', kind: 'bread' }], "Can't grab: none"],
    ['the arms are full', { players: { 'p:1': { carrying: bread(5) } }, world: { stacks: [lies('bread', 4, 9, 5)] } }, ['grab', { playerId: 'p:1' }], "Can't grab: full"],
    ['asleep', { players: { 'p:1': ASLEEP }, world: { stacks: [lies('wheat', 7, 9, 5)] } }, ['grab', { playerId: 'p:1' }], "Can't carry while asleep"],
    ['a built-in character', { world: { stacks: [lies('wheat', 7, 12, 5)] } }, ['grab', { playerId: 'p:9' }], 'No CLI player p:9'],
    ['water from the pond, though a barrel is in reach', { world: { things: [{ id: 'barrel:1', water: 9 }] } }, ['grab', { playerId: 'p:1', kind: 'water' }], 'done'],
    ['water from a barrel', { world: { things: [{ id: 'barrel:1', water: 9 }] } }, ['grab', { playerId: 'p:2', kind: 'water', count: 1 }], 'done'],
    ['water, and the barrel is empty', {}, ['grab', { playerId: 'p:2', kind: 'water' }], "Can't grab water: none"],
    ['water, with bread in the arms', { players: { 'p:1': { carrying: bread(1) } } }, ['grab', { playerId: 'p:1', kind: 'water' }], "Can't grab water: otherKind"],
    ['water, fainted', { players: { 'p:1': { hunger: { value: 0, faintedFor: 1 } } } }, ['grab', { playerId: 'p:1', kind: 'water' }], "Can't carry while fainted"],
    ['what they put into an oven, back out of it', { world: FLOUR_OF_CY }, ['grab', { playerId: 'p:3', kind: 'flour', from: 'oven:1' }], 'done'],
    ['some of it, to what is carried', { players: { 'p:3': { carrying: { kind: 'flour', count: 1 } } }, world: FLOUR_OF_CY }, ['grab', { playerId: 'p:3', kind: 'flour', count: 2, from: 'oven:1' }], 'done'],
    ['more than they put in, though there is more', { world: FLOUR_OF_CY }, ['grab', { playerId: 'p:3', kind: 'flour', count: 5, from: 'oven:1' }], "Can't grab: fewer"],
    ['what another put into an oven', { world: { ...FLOUR_OF_CY, putBy: [{ ...FLOUR_OF_CY.putBy[0], shares: [{ character: 'human p:2', count: 9 }] }] } }, ['grab', { playerId: 'p:3', kind: 'flour', from: 'oven:1' }], "Can't grab: notYours"],
    ['of what is not in there', { world: FLOUR_OF_CY }, ['grab', { playerId: 'p:3', kind: 'pumpkin', from: 'oven:1' }], "Can't grab: none"],
    ['with something else in the arms', { players: { 'p:3': { carrying: bread(1) } }, world: FLOUR_OF_CY }, ['grab', { playerId: 'p:3', kind: 'flour', from: 'oven:1' }], "Can't grab: otherKind"],
    ['ore out of their own furnace, which is a use of their smithy', atSmithy(), ['grab', { playerId: 'p:1', kind: 'copper ore', from: 'furnace:3,15' }], 'done'],
    ['out of an anvil that its owner lets nobody use', { placed: [{ ...anvil('p:2'), state: { holds: [{ kind: 'copper', count: 3 }] } }], world: { putBy: [{ id: 'anvil:10,4', what: 'copper', shares: [{ character: 'human p:1', count: 3 }] }] } }, ['grab', { playerId: 'p:1', kind: 'copper', from: 'anvil:10,4' }], 'done'],
  ],
  drop: [
    ['a tool off the belt', { players: { 'p:1': { carrying: bread(5), belt: [axe(10), axe(40)] } } }, ['drop', { playerId: 'p:1', tool: 'wooden axe' }], 'done'],
    ['all of it', { players: { 'p:1': { carrying: bread(5) } } }, ['drop', { playerId: 'p:1' }], 'done'],
    ['some, onto older ones', { players: { 'p:1': { carrying: bread(5) } }, world: { stacks: [lies('bread', 1, 9, 5, 90_000)] } }, ['drop', { playerId: 'p:1', count: 2 }], 'done'],
    ['water is gone', { players: { 'p:1': { carrying: { kind: 'water', count: 2 } } } }, ['drop', { playerId: 'p:1' }], 'done'],
    ['from a chair', { players: { 'p:1': { carrying: bread(5), seat: { thingId: 'table:1', kind: 'draughts table', chair: 0, beside: { x: 9, y: 6 } } } } }, ['drop', { playerId: 'p:1' }], 'done'],
    ['onto another kind', { players: { 'p:1': { carrying: bread(5) } }, world: { stacks: [lies('wheat', 1, 9, 5)] } }, ['drop', { playerId: 'p:1' }], "Can't drop: otherKind"],
    ['nothing carried', {}, ['drop', { playerId: 'p:1' }], "Can't drop: empty"],
  ],
  mill: [
    ['all the wheat, the fee being paid', { players: { 'p:1': { carrying: { kind: 'wheat', count: 5 } } }, world: { rents: feesPaid(['human p:1']) } }, ['mill', { playerId: 'p:1', because: 'supper' }], 'done'],
    ['in a happy mood', { players: { 'p:1': { carrying: { kind: 'wheat', count: 5 } } }, world: { rents: feesPaid(['human p:1']) } }, ['mill', { playerId: 'p:1', spirits: 'happy' }], 'done'],
    ['the fee was paid another day', { players: { 'p:1': { carrying: { kind: 'wheat', count: 5 } } }, world: { rents: feesPaid(['human p:1'], 7) } }, ['mill', { playerId: 'p:1' }], "Can't mill: unpaid"],
    ['no wheat', { world: { rents: feesPaid(['human p:1']) } }, ['mill', { playerId: 'p:1' }], "Can't mill: noWheat"],
    ['milling already', { players: { 'p:1': { carrying: { kind: 'wheat', count: 5 }, crafting: { doing: 'milling', worked: 9 } } } }, ['mill', { playerId: 'p:1' }], 'Already milling'],
  ],
  rent: [
    ['the oven, beside what others have paid', { players: { 'p:2': { coins: 5, position: { x: 12, y: 5 } } } }, ['rent', { playerId: 'p:2', thing: 'oven' }], 'done'],
    ['of a day that has passed, nothing is kept', { players: { 'p:1': { coins: 2 } }, world: { rents: feesPaid(['human p:1'], 7) } }, ['rent', { playerId: 'p:1', thing: 'windmill' }], 'done'],
    ['too few coins', { players: { 'p:1': { coins: 1 } } }, ['rent', { playerId: 'p:1', thing: 'windmill' }], "Can't rent: coins"],
    ['paid already', { players: { 'p:3': { coins: 9 } } }, ['rent', { playerId: 'p:3', thing: 'oven' }], "Can't rent: paid"],
    ["another's, who is paid", { placed: [anvil('p:2', 3)], players: { 'p:1': { coins: 5 }, 'p:2': { coins: 1 } } }, ['rent', { playerId: 'p:1', thing: 'anvil:10,4' }], 'done'],
    ['of someone who is away: the coins are kept for them', { placed: [anvil('p:77', 3)], players: { 'p:1': { coins: 5 } }, world: { chapter: RUNNING } }, ['rent', { playerId: 'p:1', thing: 'anvil:10,4' }], 'done'],
    ['so too before the first chapter', { placed: [anvil('p:77', 3)], players: { 'p:1': { coins: 5 } } }, ['rent', { playerId: 'p:1', thing: 'anvil:10,4' }], 'done'],
    ['it is cheaper than they were told', { placed: [anvil('p:2', 3)], players: { 'p:1': { coins: 5 } } }, ['rent', { playerId: 'p:1', thing: 'anvil:10,4', price: 4 }], 'done'],
    ['it is dearer now', { placed: [anvil('p:2', 3)], players: { 'p:1': { coins: 5 } } }, ['rent', { playerId: 'p:1', thing: 'anvil:10,4', price: 2 }], "Can't rent: dearer"],
    ["another's, who lets nobody in", { placed: [anvil('p:2')], players: { 'p:1': { coins: 5 } } }, ['rent', { playerId: 'p:1', thing: 'anvil:10,4' }], "Can't rent: notLet"],
    ['a night in a bed', { placed: inHouse('bed', 'p:2', { price: 3 }), players: { 'p:1': { coins: 5 } } }, ['rent', { playerId: 'p:1', thing: 'bed:10,4' }], 'done'],
    ['a bed that another has for the night', { placed: inHouse('bed', 'p:2', { price: 3, guest: { character: 'human p:3', until: 9e9 } }), players: { 'p:1': { coins: 5 } } }, ['rent', { playerId: 'p:1', thing: 'bed:10,4' }], "Can't rent: taken"],
    ['their own', { placed: [anvil('p:1', 3)], players: { 'p:1': { coins: 5 } } }, ['rent', { playerId: 'p:1', thing: 'anvil:10,4' }], "Can't rent: none"],
  ],
  price: [
    ['of their own', { placed: [anvil('p:1')] }, ['price', { playerId: 'p:1', thing: 'anvil:10,4', price: 3 }], 'done'],
    ['another one than before', { placed: [anvil('p:1', 9)] }, ['price', { playerId: 'p:1', thing: 'anvil:10,4', price: 3 }], 'done'],
    ['none', { placed: [anvil('p:1', 9)] }, ['price', { playerId: 'p:1', thing: 'anvil:10,4' }], 'done'],
    ["another's", { placed: [anvil('p:2')] }, ['price', { playerId: 'p:1', thing: 'anvil:10,4', price: 3 }], "Can't price: notYours"],
    ["the town's", {}, ['price', { playerId: 'p:1', thing: 'windmill:1', price: 3 }], "Can't price: nobodys"],
    ['no price', { placed: [anvil('p:1')] }, ['price', { playerId: 'p:1', thing: 'anvil:10,4', price: 0.5 }], "Can't price: badPrice"],
    ['nothing there', {}, ['price', { playerId: 'p:1', thing: 'anvil:10,4', price: 3 }], "Can't price: none"],
  ],
  buy: [
    ['a book, beside the one they have', { players: { 'p:3': { coins: 12, books: ['cooking'] } } }, ['buy', { playerId: 'p:3', book: 'farming' }], 'done'],
    ['one they have', { players: { 'p:3': { coins: 12, books: ['cooking'] } } }, ['buy', { playerId: 'p:3', book: 'cooking' }], "Can't buy: bought"],
    ['too few coins', { players: { 'p:3': { coins: 9 } } }, ['buy', { playerId: 'p:3', book: 'cooking' }], "Can't buy: coins"],
    ['no bookshelf by them', { players: { 'p:1': { coins: 12 } } }, ['buy', { playerId: 'p:1', book: 'cooking' }], "Can't buy: noShelf"],
  ],
  put: [
    ['a building site, as much as it wants', { players: { 'p:1': { position: { x: 2, y: 10 }, carrying: { kind: 'wood', count: 9 } } }, placed: [site('workbench', { wood: 4 })] }, ['put', { playerId: 'p:1', into: 'building site' }], 'done'],
    ['a building site has no use for it', { players: { 'p:1': { position: { x: 2, y: 10 }, carrying: { kind: 'wheat', count: 9 } } }, placed: [site('workbench')] }, ['put', { playerId: 'p:1', into: 'building site' }], "Can't put: wrongKind"],
    ['water into a barrel, as much as it has room for', { players: { 'p:1': { carrying: { kind: 'water', count: 2 } } }, world: { things: [{ id: 'barrel:1', water: 24 }] } }, ['put', { playerId: 'p:1', into: 'barrel' }], 'done'],
    ['wood into an oven, as much as there is room for', { players: { 'p:3': { carrying: { kind: 'wood', count: 5 } } }, world: { things: [{ ...OVEN, burnsFor: 1 }] } }, ['put', { playerId: 'p:3', into: 'oven' }], 'done'],
    ['flour into an oven', { players: { 'p:3': { carrying: { kind: 'flour', count: 5 } } }, world: { things: [{ id: 'oven:1', flour: 2, water: 1 }] } }, ['put', { playerId: 'p:3', into: 'oven', count: 3 }], 'done'],
    ['more than is carried', { players: { 'p:3': { carrying: { kind: 'flour', count: 5 } } } }, ['put', { playerId: 'p:3', into: 'oven', count: 6 }], "Can't put: tooMany"],
    ['flour into a barrel', { players: { 'p:3': { carrying: { kind: 'flour', count: 5 } } } }, ['put', { playerId: 'p:3', into: 'barrel' }], "Can't put: wrongKind"],
    ['wood into the fire pit, as much as it has room for', { players: { 'p:2': { carrying: { kind: 'wood', count: 5 } } }, world: { things: [{ id: 'fire-pit:1', burnsFor: 1_000_000 }] } }, ['put', { playerId: 'p:2', into: 'fire pit' }], 'done'],
    // The fire is of the thing's own row, and burnt down since that was saved.
    ['wood into a fire pit that someone built', { players: { 'p:2': { carrying: { kind: 'wood', count: 5 } } }, placed: [BUILT_PIT] }, ['put', { playerId: 'p:2', into: 'fire pit', count: 1 }], 'done'],
    ['ore into their own furnace, which is a use of their smithy', atSmithy({ carrying: { kind: 'copper ore', count: 5 } }), ['put', { playerId: 'p:1', into: 'furnace' }], 'done'],
    ['fish that has aged to what has aged there', { players: { 'p:3': { carrying: { kind: 'cooked fish', count: 2, age: 7000 } } }, world: { things: [{ id: 'oven:1', holds: [{ kind: 'cooked fish', count: 3, age: 9000 }] }] } }, ['put', { playerId: 'p:3', into: 'oven' }], 'done'],
    ['no oven in reach', { players: { 'p:1': { carrying: { kind: 'flour', count: 5 } } } }, ['put', { playerId: 'p:1', into: 'oven' }], "Can't put: none"],
  ],
  pick: [
    ['all a full bush gives', {}, ['pick', { playerId: 'p:1' }], 'done'],
    ['some, onto older ones', { players: { 'p:1': { carrying: { kind: 'berries', count: 9, age: 7 } } } }, ['pick', { playerId: 'p:1', count: 1 }], 'done'],
    ['what a bush part eaten has', { world: { things: [{ id: 'bush:1', berries: 30 }] } }, ['pick', { playerId: 'p:1' }], 'done'],
    ['more than it has', { world: { things: [{ id: 'bush:1', berries: 30 }] } }, ['pick', { playerId: 'p:1', count: 2 }], "Can't pick: tooMany"],
    ['too little on it', { world: { things: [{ id: 'bush:1', berries: 20 }] } }, ['pick', { playerId: 'p:1' }], "Can't pick: tooFew"],
    ['a bare bush', { world: { things: [{ id: 'bush:1', berries: 0, bareFor: 9 }] } }, ['pick', { playerId: 'p:1' }], "Can't pick: bare"],
    ['someone eats at it', { players: { 'p:2': { eating: { thingId: 'bush:1' } } } }, ['pick', { playerId: 'p:1' }], "Can't pick: taken"],
    ['no bush by them', {}, ['pick', { playerId: 'p:2' }], "Can't pick: none"],
    ['another kind is carried', { players: { 'p:1': { carrying: bread(5) } } }, ['pick', { playerId: 'p:1' }], "Can't pick: otherKind"],
    ['the arms are full', { players: { 'p:1': { carrying: { kind: 'berries', count: 10 } } } }, ['pick', { playerId: 'p:1' }], "Can't pick: full"],
    ['asleep', { players: { 'p:1': ASLEEP } }, ['pick', { playerId: 'p:1' }], "Can't carry while asleep"],
  ],
  eat: [
    ['a bread carried, and a reason', { players: { 'p:1': { carrying: bread(2) } } }, ['eat', { playerId: 'p:1', label: 'bread', because: 'supper' }], 'done'],
    ['another food, off the ground', { world: { stacks: [lies('fish stew', 1, 9, 5)] } }, ['eat', { playerId: 'p:1', food: 'fish stew', label: 'fish stew' }], 'done'],
    ['at a bush, in place of work', { players: { 'p:1': { crafting: { doing: 'milling', worked: 9 }, commitment: { kind: 'mill', since: 0 } } } }, ['eat', { playerId: 'p:1', thingId: 'bush:1', label: 'the bush' }], 'done'],
    ['in place of eating something else', { players: { 'p:1': { carrying: bread(1), eating: { thingId: 'bush:1' }, commitment: { kind: 'eat', since: 0 } } } }, ['eat', { playerId: 'p:1', food: 'bread' }], 'done'],
    ['none of it', {}, ['eat', { playerId: 'p:1' }], 'No bread to eat'],
    ['no food', { players: { 'p:1': { carrying: { kind: 'wood', count: 1 } } } }, ['eat', { playerId: 'p:1', food: 'wood' }], 'wood is no food'],
    ['away from the bush', {}, ['eat', { playerId: 'p:3', thingId: 'bush:1' }], 'Not next to bush:1'],
    ['a bare bush', { world: { things: [{ id: 'bush:1', berries: 0, bareFor: 9 }] } }, ['eat', { playerId: 'p:1', thingId: 'bush:1' }], 'bush:1 is bare'],
    ['someone eats there', { players: { 'p:2': { eating: { thingId: 'bush:1' } } } }, ['eat', { playerId: 'p:1', thingId: 'bush:1' }], 'Someone else is eating at bush:1'],
    ['full', { players: { 'p:1': { hunger: { value: 100 }, carrying: bread(1) } } }, ['eat', { playerId: 'p:1' }], 'Already full'],
    ['in a conversation', { players: { 'p:1': { carrying: bread(1) } }, world: { conversations: [talk('p:1', 'p:2')] } }, ['eat', { playerId: 'p:1' }], 'done'],
    ['asleep', { players: { 'p:1': { ...ASLEEP, carrying: bread(1) } } }, ['eat', { playerId: 'p:1' }], "Can't eat while asleep"],
    ['a built-in character', {}, ['eat', { playerId: 'p:9' }], 'No player with hunger: p:9'],
  ],
  fish: [
    ['with empty arms', {}, ['fish', { playerId: 'p:1', seed: 7 }], 'done'],
    ['with some raw fish, and a reason', { players: { 'p:1': { carrying: { kind: 'raw fish', count: 4, age: 5 } } } }, ['fish', { playerId: 'p:1', seed: 7, because: 'supper' }], 'done'],
    ['in a low mood when it was sent, and another since', { players: { 'p:1': { mood: MISERABLE } } }, ['fish', { playerId: 'p:1', seed: 7, spirits: 'low' }], 'done'],
    ['walking up to it', { players: { 'p:1': { speed: 1, pathfinding: { destination: { x: 3, y: 3 }, started: 0, state: { kind: 'needsPath' } }, commitment: { kind: 'walk', since: 0 } } } }, ['fish', { playerId: 'p:1', seed: 7 }], 'done'],
    ['in place of eating a bread', { players: { 'p:1': { eating: { breadLeft: 10 }, commitment: { kind: 'eat', since: 0 } } } }, ['fish', { playerId: 'p:1', seed: 7 }], 'done'],
    ['in place of tilling', { players: { 'p:1': { tilling: { x: 9, y: 5, left: 10 }, commitment: { kind: 'till', since: 0 } } } }, ['fish', { playerId: 'p:1', seed: 7 }], 'done'],
    ['no spot where they stand', {}, ['fish', { playerId: 'p:2', seed: 7 }], "Can't fish: none"],
    ['someone fishes there', { players: { 'p:2': { position: { x: 8, y: 5 }, crafting: { doing: 'fishing', thingId: 'fishing-spot:1', left: 9, done: 0, seed: 1 } } } }, ['fish', { playerId: 'p:1', seed: 7 }], "Can't fish: taken"],
    ['fishing already', { players: { 'p:1': { crafting: { doing: 'fishing', thingId: 'fishing-spot:1', left: 9, done: 0, seed: 1 } } } }, ['fish', { playerId: 'p:1', seed: 7 }], "Can't fish: already"],
    ['another kind is carried', { players: { 'p:1': { carrying: bread(5) } } }, ['fish', { playerId: 'p:1', seed: 7 }], "Can't fish: otherKind"],
    ['the arms are full', { players: { 'p:1': { carrying: { kind: 'raw fish', count: 5 } } } }, ['fish', { playerId: 'p:1', seed: 7 }], "Can't fish: full"],
    ['in a conversation', { world: { conversations: [talk('p:1', 'p:2')] } }, ['fish', { playerId: 'p:1', seed: 7 }], "Can't fish: talking"],
    ['asleep', { players: { 'p:1': ASLEEP } }, ['fish', { playerId: 'p:1', seed: 7 }], "Can't fish while asleep"],
  ],
  chop: [
    ['with empty arms', {}, ['chop', { playerId: 'p:2', seed: 7 }], 'done'],
    ['with goods in the arms, and a reason', { players: { 'p:2': { carrying: bread(5) } } }, ['chop', { playerId: 'p:2', seed: 7, because: 'for a fire' }], 'done'],
    ['in a miserable mood', { players: { 'p:2': { mood: MISERABLE } } }, ['chop', { playerId: 'p:2', seed: 7, spirits: 'miserable' }], 'done'],
    ['in place of fishing', { players: { 'p:1': { position: { x: 10, y: 5 }, crafting: { doing: 'fishing', thingId: 'fishing-spot:1', left: 9, done: 0, seed: 1 }, commitment: { kind: 'fish', since: 0 } } } }, ['chop', { playerId: 'p:1', seed: 7 }], 'done'],
    ['in place of eating a bread', { players: { 'p:2': { eating: { breadLeft: 10 }, commitment: { kind: 'eat', since: 0 } } } }, ['chop', { playerId: 'p:2', seed: 7 }], 'done'],
    ['no tree by them', {}, ['chop', { playerId: 'p:1', seed: 7 }], "Can't chop: none"],
    ['it is a stump', { world: { things: [{ id: 'tree:11,3', felledFor: 9 }] } }, ['chop', { playerId: 'p:2', seed: 7 }], "Can't chop: none"],
    ['someone cuts it', { players: { 'p:3': { crafting: { doing: 'chopping', thingId: 'tree:11,3', left: 9, done: 0, seed: 1 } } } }, ['chop', { playerId: 'p:2', seed: 7 }], "Can't chop: taken"],
    ['cutting it already', { players: { 'p:2': { crafting: { doing: 'chopping', thingId: 'tree:11,3', left: 9, done: 0, seed: 1 } } } }, ['chop', { playerId: 'p:2', seed: 7 }], "Can't chop: already"],
    ['in a conversation', { world: { conversations: [talk('p:1', 'p:2')] } }, ['chop', { playerId: 'p:2', seed: 7 }], "Can't chop: talking"],
    ['asleep', { players: { 'p:2': ASLEEP } }, ['chop', { playerId: 'p:2', seed: 7 }], "Can't chop while asleep"],
    // The raw fish still on the fire lies where they stand, as the arms hold what is cooked.
    ['in place of cooking', { players: { 'p:3': { carrying: { kind: 'cooked fish', count: 1 }, crafting: COOKING, commitment: { kind: 'cook', since: 0 } } }, world: { things: [LIT] } }, ['chop', { playerId: 'p:3', seed: 1 }], 'done'],
  ],
  cook: [
    ['all they carry', { players: { 'p:3': { carrying: { kind: 'raw fish', count: 3, age: 9 } } }, world: { things: [LIT] } }, ['cook', { playerId: 'p:3', because: 'supper' }], 'done'],
    ['in a content mood', { players: { 'p:3': { carrying: { kind: 'raw fish', count: 3 } } }, world: { things: [LIT] } }, ['cook', { playerId: 'p:3', spirits: 'content' }], 'done'],
    ['where someone cooks', { players: { 'p:3': { carrying: { kind: 'raw fish', count: 1 } }, 'p:2': { crafting: COOKING, commitment: { kind: 'cook', since: 0 } } }, world: { things: [LIT] } }, ['cook', { playerId: 'p:3' }], 'done'],
    ['a pit that is out', { players: { 'p:3': { carrying: { kind: 'raw fish', count: 3 } } } }, ['cook', { playerId: 'p:3' }], "Can't cook: fireOut"],
    ['no raw fish carried', { players: { 'p:3': { carrying: bread(2) } }, world: { things: [LIT] } }, ['cook', { playerId: 'p:3' }], "Can't cook: notCarried"],
    ['no pit by them', { players: { 'p:1': { carrying: { kind: 'raw fish', count: 3 } } }, world: { things: [LIT] } }, ['cook', { playerId: 'p:1' }], "Can't cook: none"],
    ['cooking already', { players: { 'p:2': { crafting: COOKING } }, world: { things: [LIT] } }, ['cook', { playerId: 'p:2' }], 'Already cooking'],
    ['a food by name, some of it', { world: { things: [STOCKED_PIT] } }, ['cook', { playerId: 'p:3', food: 'baked potato', count: 1 }], 'done'],
    ['what the pit has nothing for', { world: { things: [LIT] } }, ['cook', { playerId: 'p:3', food: 'baked potato' }], "Can't cook: lacks"],
    ['what is made at a stove', { world: { things: [STOCKED_PIT] } }, ['cook', { playerId: 'p:3', food: 'fish stew' }], "Can't cook: none"],
    ['where someone makes something of what is in the pit', { players: { 'p:2': { crafting: { doing: 'cooking', makes: 'baked potato', thingId: 'fire-pit:1', left: 9, done: 0 } } }, world: { things: [STOCKED_PIT] } }, ['cook', { playerId: 'p:3', food: 'baked potato' }], "Can't cook: taken"],
    ['asleep', { players: { 'p:3': ASLEEP }, world: { things: [LIT] } }, ['cook', { playerId: 'p:3' }], "Can't work while asleep"],
  ],
  bake: [
    ['as many as can be, with empty arms', { world: { things: [OVEN] } }, ['bake', { playerId: 'p:3' }], 'done'],
    ['a count, with some bread, and a reason', { players: { 'p:3': { carrying: bread(2) } }, world: { things: [OVEN] } }, ['bake', { playerId: 'p:3', count: 2, because: 'supper' }], 'done'],
    ['in place of eating a bread', { players: { 'p:3': { eating: { breadLeft: 10 }, commitment: { kind: 'eat', since: 0 } } }, world: { things: [OVEN] } }, ['bake', { playerId: 'p:3' }], 'done'],
    ['in a happy mood', { world: { things: [OVEN] } }, ['bake', { playerId: 'p:3', count: 2, spirits: 'happy' }], 'done'],
    ['in place of cutting a tree', { players: { 'p:3': { crafting: { doing: 'chopping', thingId: 'tree:11,3', left: 9, done: 0, seed: 1 }, commitment: { kind: 'chop', since: 0 } } }, world: { things: [OVEN] } }, ['bake', { playerId: 'p:3' }], 'done'],
    ['no oven by them', { world: { things: [OVEN] } }, ['bake', { playerId: 'p:1' }], "Can't bake: none"],
    ['someone bakes there', { players: { 'p:2': { position: { x: 13, y: 6 }, crafting: { doing: 'baking', thingId: 'oven:1', left: 9, done: 0 } } }, world: { things: [OVEN] } }, ['bake', { playerId: 'p:3' }], "Can't bake: taken"],
    ['an oven that is out', { world: { things: [{ ...OVEN, burnsFor: undefined }] } }, ['bake', { playerId: 'p:3' }], "Can't bake: fireOut"],
    ['no flour in it', { world: { things: [{ ...OVEN, flour: undefined }] } }, ['bake', { playerId: 'p:3' }], "Can't bake: lacks"],
    ['another kind is carried', { players: { 'p:3': { carrying: { kind: 'wheat', count: 1 } } }, world: { things: [OVEN] } }, ['bake', { playerId: 'p:3' }], "Can't bake: otherKind"],
    ['the arms are full', { players: { 'p:3': { carrying: bread(5) } }, world: { things: [OVEN] } }, ['bake', { playerId: 'p:3' }], "Can't bake: full"],
    ['in a conversation', { world: { things: [OVEN], conversations: [talk('p:3', 'p:2')] } }, ['bake', { playerId: 'p:3' }], "Can't work while in a conversation"],
    ['another food, in place of bread', { players: { 'p:3': { crafting: { doing: 'baking', thingId: 'oven:1', left: 9, done: 0 } } }, world: { things: [{ ...OVEN, holds: [{ kind: 'pumpkin', count: 2 }] }] } }, ['bake', { playerId: 'p:3', food: 'pumpkin pie' }], 'done'],
    ['what is not baked', { world: { things: [OVEN] } }, ['bake', { playerId: 'p:3', food: 'fish stew' }], "Can't bake: noRecipe"],
    ['asleep', { players: { 'p:3': ASLEEP }, world: { things: [OVEN] } }, ['bake', { playerId: 'p:3' }], "Can't work while asleep"],
  ],
  allow: [
    ['someone who may not yet', {}, ['allow', { playerId: 'p:1', who: BO, permits: 'fields' }], 'done'],
    ['someone who may already', { world: { allowed: [ROSA_LETS_BO] } }, ['allow', { playerId: 'p:1', who: BO, permits: 'fields' }], "Can't allow: already"],
  ],
  disallow: [
    ['someone who may, who has left', { world: { allowed: [ROSA_LETS_BO, { ...ROSA_LETS_BO, who: GONE }] } }, ['disallow', { playerId: 'p:1', who: GONE, permits: 'fields' }], 'done'],
    ['someone who may not', { world: { allowed: [ROSA_LETS_BO] } }, ['disallow', { playerId: 'p:2', who: BO, permits: 'fields' }], "Can't disallow: notAllowed"],
  ],
  doJob: [
    ['the worker starts, and says it is done', { world: { chapter: RUNNING, jobs: [jobOf({ started: true })] } }, doing('p:2', 'done'), 'done'],
    ['the hirer accepts, and owes what is to be paid after', { world: { chapter: RUNNING, jobs: [jobOf()], debts: [debt({ number: 2 })] } }, doing('p:1', 'accept'), 'done'],
    ['called off before it is started', { world: { chapter: RUNNING, jobs: [jobOf()] } }, doing('p:2', 'callOff'), 'done'],
    ["another's", { world: { chapter: RUNNING, jobs: [jobOf()] } }, doing('p:3', 'accept'), "Can't doJob: noJob"],
    ['only the hirer accepts', { world: { chapter: RUNNING, jobs: [jobOf()] } }, doing('p:2', 'accept'), "Can't doJob: role"],
    ['the chapter has ended', { world: { chapter: { ...RUNNING, ended: true }, jobs: [jobOf({ state: 'unfinished' })] } }, doing('p:1', 'accept'), "Can't doJob: closed"],
  ],
  changeTerms: [
    ['more of a job, by a later day', { world: { chapter: RUNNING, jobs: [jobOf()] } }, ['changeTerms', { playerId: 'p:2', chapter: 5, number: 1, asked: { words: 'mend the gate', by: 4 } }], 'done'],
    ['in place of what the other asks', { world: { chapter: RUNNING, debts: [debt({ change: { from: 'owes', left: 5, by: 9 } })] } }, ['changeTerms', { playerId: 'p:1', chapter: 5, number: 1, asked: { by: 6 } }], 'done'],
    ['a debt that is let go', { world: { chapter: RUNNING, debts: [debt()] } }, ['changeTerms', { playerId: 'p:1', chapter: 5, number: 1, asked: { count: 0 } }], 'done'],
    ["another's", { world: { chapter: RUNNING, jobs: [jobOf()] } }, ['changeTerms', { playerId: 'p:3', chapter: 5, number: 1, asked: { by: 4 } }], "Can't changeTerms: none"],
  ],
  answerTerms: [
    ['a job is changed', { world: { chapter: RUNNING, jobs: [jobOf({ change: { from: 'worker', terms: { work: { doing: 'own', words: 'sweep' }, by: 4, access: true } } })] } }, ['answerTerms', { playerId: 'p:1', chapter: 5, number: 1, answer: 'agree' }], 'done'],
    ['an overdue debt gets a later day', { world: { chapter: { ...RUNNING, firstDay: -8 }, debts: [debt({ state: 'overdue', change: { from: 'owes', left: 3, by: 12 } })] } }, ['answerTerms', { playerId: 'p:1', chapter: 5, number: 1, answer: 'agree' }], 'done'],
    ['left as it is', { world: { chapter: RUNNING, debts: [debt({ change: { from: 'owes', left: 3, by: 9 } })] } }, ['answerTerms', { playerId: 'p:1', chapter: 5, number: 1, answer: 'keep' }], 'done'],
    ['they asked themselves', { world: { chapter: RUNNING, debts: [debt({ change: { from: 'owed', left: 3, by: 9 } })] } }, ['answerTerms', { playerId: 'p:1', chapter: 5, number: 1, answer: 'agree' }], "Can't answerTerms: yours"],
  ],
  postJob: [
    ['one for anyone, next to the board', { players: { 'p:1': { ...AT_BOARD, coins: 4 } }, world: { chapter: RUNNING, posts: [postOf()] } }, posting('p:1', { now: { what: 'coins', count: 4 } }), 'done'],
    ['away from the board', { world: { chapter: RUNNING } }, posting('p:1'), "Can't postJob: noBoard"],
    ['three are up', { players: { 'p:1': AT_BOARD }, world: { chapter: RUNNING, posts: [6, 7, 8].map((number) => postOf({ number })) } }, posting('p:1'), "Can't postJob: tooMany"],
  ],
  cancelPost: [
    ['from anywhere', { world: { chapter: RUNNING, posts: [postOf()] } }, ['cancelPost', { playerId: 'p:1', chapter: 5, job: 7 }], 'done'],
    ["another's", { world: { chapter: RUNNING, posts: [postOf()] } }, ['cancelPost', { playerId: 'p:2', chapter: 5, job: 7 }], "Can't cancelPost: noPost"],
  ],
  takePost: [
    ['the hirer is in the town, and pays', { players: { 'p:1': { coins: 5 }, 'p:2': AT_BOARD }, world: { chapter: RUNNING, posts: [postOf()] } }, taking('p:2'), 'done'],
    ['the hirer is away, and pays', { players: { 'p:2': AT_BOARD }, world: { chapter: RUNNING, posts: [postOf({ hirer: { character: 'gone', name: 'Dee' }, purse: 5 })] } }, taking('p:2'), 'done'],
    ['the hirer is short', { players: { 'p:2': AT_BOARD }, world: { chapter: RUNNING, posts: [postOf()] } }, taking('p:2'), 'done'],
    ['their own', { players: { 'p:1': AT_BOARD }, world: { chapter: RUNNING, posts: [postOf()] } }, taking('p:1'), "Can't takePost: own"],
    ['it was taken before', { players: { 'p:2': AT_BOARD }, world: { chapter: RUNNING, posts: [postOf({ state: 'taken' })] } }, taking('p:2'), "Can't takePost: over"],
  ],
  offerTrade: [
    ['one more offer', { players: ROSA_BO, world: { offers: [offerFrom('p:3', 'p:2')] } }, sending('p:1', 'p:2'), 'done'],
    ['in a conversation', { players: ROSA_BO, world: { conversations: [talk('p:1', 'p:2')] } }, sending('p:1', 'p:2'), 'done'],
    ['in place of their own', { players: ROSA_BO, world: { offers: [offerFrom('p:1', 'p:3')] } }, sending('p:1', 'p:2'), 'done'],
    ['an offer back', { players: ROSA_BO, world: { offers: [offerFrom('p:2', 'p:1')] } }, sending('p:1', 'p:2'), 'done'],
    ['the other is asleep: it takes the place of the one before, and does not stand', { players: { ...ROSA_BO, 'p:2': ASLEEP }, world: { offers: [offerFrom('p:1', 'p:3')] } }, sending('p:1', 'p:2'), 'done'],
    ['what is given is not carried', { world: { offers: [offerFrom('p:1', 'p:3')] } }, sending('p:1', 'p:2'), 'done'],
    ['owed by a day', { players: ROSA_BO, world: { chapter: RUNNING } }, sending('p:1', 'p:2', { want: [owed(9, 'flour', 1)] }), 'done'],
    ['owed by a day that has passed: it does not stand', { players: ROSA_BO, world: { chapter: { ...RUNNING, firstDay: -5 }, offers: [offerFrom('p:1', 'p:3')] } }, sending('p:1', 'p:2', { want: [owed(9, 'flour', 6)] }), 'done'],
    ['to a built-in character', { players: ROSA_BO, world: { offers: [offerFrom('p:1', 'p:3')] } }, sending('p:1', 'p:9'), 'Only CLI players trade'],
  ],
  answerTrade: [
    ['a job is taken', { players: ROSA_BO, world: { chapter: RUNNING, debts: [debt()], offers: [offerFrom('p:1', 'p:2', { want: [], job: { work: { doing: 'harvesting', crop: 'wheat', count: 9 }, by: 3, access: true, after: { what: 'coins', count: 2 } } })] } }, answering('p:2', 'from p:1', 'accept'), 'done'],
    ['accepted, tools of the arms, the belt and the store', { players: { 'p:1': { carrying: axe(40), belt: [axe(10)] }, 'p:2': { belt: [axe(20)], coins: 12 } }, world: { stores: [{ store: 'chest', character: 'human p:1', items: [axe(5), axe(6)] }], offers: [offerFrom('p:1', 'p:2', { give: [item(3, 'wooden axe')] })] } }, answering('p:2', 'from p:1', 'accept'), 'done'],
    ['accepted', { players: ROSA_BO, world: { offers: [offerFrom('p:1', 'p:2'), offerFrom('p:3', 'p:2')] } }, answering('p:2', 'from p:1', 'accept'), 'done'],
    ['accepted, and it fails', { players: { 'p:1': { carrying: bread(5) } }, world: { offers: [offerFrom('p:1', 'p:2')] } }, answering('p:2', 'from p:1', 'accept'), 'done'],
    ['accepted, and the maker is asleep', { players: { ...ROSA_BO, 'p:1': { carrying: bread(5), ...ASLEEP } }, world: { offers: [offerFrom('p:1', 'p:2')] } }, answering('p:2', 'from p:1', 'accept'), 'done'],
    ['accepted, both sides owed', { players: ROSA_BO, world: { chapter: RUNNING, offers: [offerFrom('p:1', 'p:2', { give: [owed(9, 'bread', 3)], want: [owed(9, 'flour', 1)] })] } }, answering('p:2', 'from p:1', 'accept'), 'done'],
    ['accepted, and the chapter it names a day of has ended', { players: ROSA_BO, world: { chapter: { ...RUNNING, ended: true }, offers: [offerFrom('p:1', 'p:2', { want: [owed(9, 'flour', 1)] })] } }, answering('p:2', 'from p:1', 'accept'), 'done'],
    ['declined', { players: ROSA_BO, world: { offers: [offerFrom('p:1', 'p:2')] } }, answering('p:2', 'from p:1', 'decline'), 'done'],
    ['cancelled', { players: ROSA_BO, world: { offers: [offerFrom('p:1', 'p:2')] } }, answering('p:1', 'from p:1', 'cancel'), 'done'],
    ["another's to answer", { players: ROSA_BO, world: { offers: [offerFrom('p:1', 'p:2')] } }, answering('p:3', 'from p:1', 'accept'), 'No offer from p:1 to accept'],
    ['it has ended', { players: ROSA_BO }, answering('p:2', 'from p:1', 'accept'), 'No offer from p:1 to accept'],
  ],
  pay: [
    ['a tool off the belt', { players: { 'p:1': { belt: [axe(5)] }, 'p:2': { belt: [axe(10)], carrying: axe(40) } }, world: { chapter: RUNNING, debts: [debt({ what: 'wooden axe', count: 2, left: 2 })] } }, paying({ count: 2 }), 'done'],
    ['some of it, in goods', { players: owes(), world: { chapter: RUNNING, debts: [debt()] } }, paying({ count: 2 }), 'done'],
    ['all of it, onto what the other carries', { players: owes({ carrying: { kind: 'flour', count: 5 } }, { carrying: { kind: 'flour', count: 1 } }), world: { chapter: RUNNING, debts: [debt()] } }, paying(), 'done'],
    ['bread onto bread of another age', { players: owes({ carrying: bread(5) }, { carrying: bread(1, 90_000) }), world: { chapter: RUNNING, debts: [debt({ what: 'bread', count: 2, left: 2 })] } }, paying({ count: 2 }), 'done'],
    ['in coins, to someone with their arms full, of the second debt', { players: owes({ coins: 9 }, { carrying: { kind: 'wheat', count: 25 } }), world: { chapter: RUNNING, debts: [debt(), debt({ number: 2, what: 'coins' })] } }, paying({ debt: 2 }), 'done'],
    ['more than is owed', { players: owes(), world: { chapter: RUNNING, debts: [debt({ left: 4 })] } }, paying(), "Can't pay: tooMany"],
    ['too little carried', { players: owes({ carrying: { kind: 'flour', count: 4 } }), world: { chapter: RUNNING, debts: [debt()] } }, paying(), "Can't pay: lacks"],
    ['too few coins', { players: owes({ coins: 4 }), world: { chapter: RUNNING, debts: [debt({ what: 'coins' })] } }, paying(), "Can't pay: lacks"],
    ['stale bread', { players: owes({ carrying: bread(5, 0.8 * STACK_KINDS.bread.keepsMs!) }), world: { chapter: RUNNING, debts: [debt({ what: 'bread' })] } }, paying(), "Can't pay: stale"],
    ["the other's arms are full", { players: owes({}, { carrying: { kind: 'wheat', count: 1 } }), world: { chapter: RUNNING, debts: [debt()] } }, paying(), "Can't pay: cantTake"],
    ['the other has walked off', { players: owes({}, { position: { x: 15, y: 5 } }), world: { chapter: RUNNING, debts: [debt()] } }, paying(), "Can't pay: apart"],
    ['the other is asleep', { players: owes({}, ASLEEP), world: { chapter: RUNNING, debts: [debt()] } }, paying(), "Can't pay: otherAsleep"],
    ['asleep', { players: owes(ASLEEP), world: { chapter: RUNNING, debts: [debt()] } }, paying(), "Can't carry while asleep"],
    ['it is paid', { players: owes(), world: { chapter: RUNNING, debts: [debt({ left: 0, state: 'paid', paidOn: 1 })] } }, paying(), "Can't pay: settled"],
    ['overdue: paid late', { players: owes(), world: { chapter: { ...RUNNING, firstDay: -8 }, debts: [debt({ state: 'overdue' })] } }, paying(), 'done'],
    ['the chapter has ended', { players: owes(), world: { chapter: { ...RUNNING, ended: true }, debts: [debt({ state: 'unpaid' })] } }, paying(), "Can't pay: unpaid"],
    ['a debt of the chapter before', { players: owes(), world: { chapter: { ...RUNNING, id: 6 }, debts: [debt()] } }, paying(), "Can't pay: noDebt"],
    ['what the other owes', { players: { 'p:1': { carrying: { kind: 'flour', count: 5 } } }, world: { chapter: RUNNING, debts: [debt()] } }, ['pay', { ...paying()[1], playerId: 'p:1' }], "Can't pay: owedToYou"],
    ['through the town, onto what it keeps', { players: owes(AT_BOARD), world: { chapter: RUNNING, debts: [debt()], kept: [{ character: 'human p:1', items: [{ kind: 'flour', count: 40 }, bread(1)] }] } }, paying({ count: 2 }), 'done'],
    ['through the town, as the other is asleep beside them', { players: owes(AT_BOARD, { position: { x: 19, y: 5 }, ...ASLEEP }), world: { chapter: RUNNING, debts: [debt()] } }, paying(), 'done'],
    ["through the town, as the other's arms are full", { players: owes(AT_BOARD, { position: { x: 19, y: 5 }, carrying: { kind: 'wheat', count: 1 } }), world: { chapter: RUNNING, debts: [debt()] } }, paying(), 'done'],
    ['into their hands, though next to the board', { players: owes(AT_BOARD, { position: { x: 19, y: 5 } }), world: { chapter: RUNNING, debts: [debt()] } }, paying(), 'done'],
    ['coins through the town to one elsewhere in it', { players: owes({ ...AT_BOARD, coins: 9 }), world: { chapter: RUNNING, debts: [debt({ what: 'coins' })] } }, paying(), 'done'],
    ['coins through the town to one who is away', { players: owes({ ...AT_BOARD, coins: 9 }), world: { chapter: RUNNING, debts: [debt({ what: 'coins', owed: { character: 'human away', name: 'Ann' } })], kept: [{ character: 'human away', items: [], coins: { chapter: 5, count: 3 } }] } }, paying(), 'done'],
  ],
  collect: [
    ['a tool, beside what is carried', { players: { 'p:1': { ...AT_BOARD, carrying: bread(1) } }, world: { kept: [{ character: 'human p:1', items: [axe(40), axe(10)] }] } }, ['collect', { playerId: 'p:1' }], 'done'],
    ['all of the only kind', { players: { 'p:1': AT_BOARD }, world: { kept: [{ character: 'human p:1', items: [bread(5)] }] } }, ['collect', { playerId: 'p:1' }], 'done'],
    ['some of one, to what is carried', { players: { 'p:1': { ...AT_BOARD, carrying: bread(1, 90_000) } }, world: { kept: [{ character: 'human p:1', items: [bread(5), { kind: 'flour', count: 1 }] }] } }, ['collect', { playerId: 'p:1', kind: 'bread', count: 2 }], 'done'],
    ['what does not fit stays', { players: { 'p:1': { ...AT_BOARD, carrying: { kind: 'flour', count: 24 } } }, world: { kept: [{ character: 'human p:1', items: [{ kind: 'flour', count: 9 }] }] } }, ['collect', { playerId: 'p:1' }], 'done'],
    ['of several kinds, none named', { players: { 'p:1': AT_BOARD }, world: { kept: [{ character: 'human p:1', items: [bread(5), { kind: 'flour', count: 1 }] }] } }, ['collect', { playerId: 'p:1' }], "Can't collect: which"],
    ["another's is not theirs", { players: { 'p:1': AT_BOARD }, world: { kept: [{ character: 'human p:2', items: [bread(5)] }] } }, ['collect', { playerId: 'p:1' }], "Can't collect: nothing"],
    ['no board in reach', { world: { kept: [{ character: 'human p:1', items: [bread(5)] }] } }, ['collect', { playerId: 'p:1' }], "Can't collect: noBoard"],
  ],
  till: [
    ['a cell beside them, as the release before queued it', {}, ['till', { playerId: 'p:1', x: 10, y: 5 }], 'done'],
    ['in the mood it was sent in, for a reason', {}, ['till', { playerId: 'p:1', x: 10, y: 5, because: 'for wheat', spirits: 'low' }], 'done'],
    ['several, the nearest first', { soil: [soil('bare')] }, ['till', { playerId: 'p:1', count: 3 }], 'done'],
    ['a box, with things and another in it', { soil: [soil('bare', 'p:2', [12, 8])] }, ['till', { playerId: 'p:1', box: '6-14 3-9' }], 'done'],
    ['a box partly outside the town', {}, ['till', { playerId: 'p:1', box: '0-999 4-999' }], 'done'],
    ['a box of soil', { soil: [soil('bare')] }, ['till', { playerId: 'p:1', box: '9 5' }], "Can't till: noneInBox"],
    ["next to another's field", { soil: [soil('bare', 'p:2', [11, 5])] }, ['till', { playerId: 'p:1', x: 10, y: 5 }], "Can't till: beside"],
    ['another is tilling it', { players: { 'p:2': { tilling: { x: 10, y: 5, left: 9 } } } }, ['till', { playerId: 'p:1', x: 10, y: 5 }], "Can't till: taken"],
    ['it is soil', { soil: [soil('bare')] }, ['till', { playerId: 'p:1', x: 9, y: 5 }], "Can't till: soil"],
    ['out of reach', {}, ['till', { playerId: 'p:1', x: 12, y: 7 }], "Can't till: reach"],
    ['with something in the arms', { players: { 'p:1': { carrying: bread(1) } } }, ['till', { playerId: 'p:1', x: 10, y: 5 }], "Can't till: armsFull"],
    ['talking', { world: { conversations: [talk('p:1', 'p:2')] } }, ['till', { playerId: 'p:1', x: 10, y: 5 }], "Can't work while in a conversation"],
  ],
  plant: [
    ['their own soil, as the release before queued it', { soil: [soil('bare')] }, ['plant', { playerId: 'p:1', crop: 'wheat' }], 'done'],
    ["another's", { soil: [soil('bare', 'p:2')] }, ['plant', { playerId: 'p:1', crop: 'wheat' }], "Can't plant wheat: notYours"],
    ["nobody's", { soil: [nobodys(9, 5)] }, ['plant', { playerId: 'p:1', crop: 'wheat' }], "Can't plant wheat: none"],
    ['no such crop', { soil: [soil('bare')] }, ['plant', { playerId: 'p:1', crop: 'rocks' }], "Can't plant rocks: noCrop"],
    ['asleep', { players: { 'p:1': ASLEEP }, soil: [soil('bare')] }, ['plant', { playerId: 'p:1', crop: 'wheat' }], "Can't work while asleep"],
  ],
  water: [
    ["another's field, that waits", { players: { 'p:1': { carrying: { kind: 'water', count: 2 } } }, soil: [soil('sown', 'p:2')] }, ['water', { playerId: 'p:1' }], 'done'],
    ['of two in reach, the one they stand on', { players: { 'p:1': { carrying: { kind: 'water', count: 2 } } }, soil: [soil('sown', 'p:2', [8, 4]), soil('sown')] }, ['water', { playerId: 'p:1' }], 'done'],
    ['nothing in it needs any', { players: { 'p:1': { carrying: { kind: 'water', count: 2 } } }, soil: [soil('growing')] }, ['water', { playerId: 'p:1' }], "Can't water: none"],
    ['no field in reach', { players: { 'p:1': { carrying: { kind: 'water', count: 2 } } } }, ['water', { playerId: 'p:1' }], "Can't water: noField"],
    ['no water', { soil: [soil('sown')] }, ['water', { playerId: 'p:1' }], "Can't water: noWater"],
  ],
  harvest: [
    ['their own', { soil: [soil('ripe')] }, ['harvest', { playerId: 'p:1' }], 'done'],
    ['they were tilling, in the mood it was sent in', { players: { 'p:1': { tilling: { x: 10, y: 5, left: 9 } } }, soil: [soil('ripe')] }, ['harvest', { playerId: 'p:1', spirits: 'happy' }], 'done'],
    ["another's", { soil: [soil('ripe', 'p:2')] }, ['harvest', { playerId: 'p:1' }], "Can't harvest: notYours"],
    ['nothing ripe', { soil: [soil('growing')] }, ['harvest', { playerId: 'p:1' }], "Can't harvest: none"],
    ['at it already', { players: { 'p:1': { farming: { doing: 'harvesting', crop: 'wheat', left: 9, done: 0 } } }, soil: [soil('ripe')] }, ['harvest', { playerId: 'p:1' }], "Can't harvest: already"],
  ],
  placeSite: [
    ['a building, from as far as they see', { players: atSite() }, ['placeSite', { playerId: 'p:1', kind: 'smithy', x: 3, y: 9 }], 'done'],
    ["nobody's", { players: atSite() }, ['placeSite', { playerId: 'p:1', kind: 'fire pit', x: 3, y: 10 }], 'done'],
    ['another holds the ground', { players: atSite(), placed: [site('smithy')] }, ['placeSite', { playerId: 'p:1', kind: 'house', x: 5, y: 12 }], "Can't placeSite: misfit"],
    ['over stumps, with others in the gap round it, and over flowers', { players: atSite(), grove: true, world: { things: stumps() } }, ['placeSite', { playerId: 'p:1', kind: 'smithy', x: 3, y: 9 }], 'done'],
    ['another holds the ground, over the same stump', { players: atSite({ position: { x: 3, y: 11 } }), grove: true, world: { things: stumps() }, placed: [site('smithy')] }, ['placeSite', { playerId: 'p:1', kind: 'workbench', x: 4, y: 12 }], "Can't placeSite: misfit"],
    ['of the trees one still stands', { players: atSite(), grove: true, world: { things: stumps().slice(1) } }, ['placeSite', { playerId: 'p:1', kind: 'smithy', x: 3, y: 9 }], "Can't placeSite: misfit"],
    ['too far to see', { players: atSite() }, ['placeSite', { playerId: 'p:1', kind: 'smithy', x: 14, y: 14 }], "Can't placeSite: outOfSight"],
    ['nothing one can build', { players: atSite() }, ['placeSite', { playerId: 'p:1', kind: 'castle', x: 3, y: 9 }], "Can't placeSite: noKind"],
    ['a lean-to over a straw bed of theirs', { players: atSite(), placed: [LAID] }, ['placeSite', { playerId: 'p:1', kind: 'lean-to', x: 3, y: 9 }], 'done'],
    ['a lean-to over nothing', { players: atSite() }, ['placeSite', { playerId: 'p:1', kind: 'lean-to', x: 3, y: 9 }], "Can't placeSite: noStraw"],
    ['asleep', { players: atSite(ASLEEP) }, ['placeSite', { playerId: 'p:1', kind: 'smithy', x: 3, y: 9 }], "Can't carry while asleep"],
  ],
  work: [
    ['a site, with a hammer, in the mood it was sent in', { players: atSite(MALLET), placed: [site('smithy', { wood: 2 }, HERS)] }, ['work', { playerId: 'p:1', thingId: 'smithy:3,9', spirits: 'happy', because: 'I need a forge' }], 'done'],
    ['they were tilling', { players: atSite({ tilling: { x: 2, y: 9, left: 9 } }), placed: [site('workbench', { wood: 2 })] }, ['work', { playerId: 'p:1', thingId: 'workbench:3,9' }], 'done'],
    ['a campfire, begun with the logs they carry', { players: atSite(wood(5)) }, ['work', { playerId: 'p:1', site: { kind: 'fire pit', x: 3, y: 10 } }], 'done'],
    ['a campfire on a stump', { players: atSite({ position: { x: 3, y: 11 }, ...wood(5) }), grove: true, world: { things: stumps() } }, ['work', { playerId: 'p:1', site: { kind: 'fire pit', x: 4, y: 12 } }], 'done'],
    ['a workbench, with too few', { players: atSite(wood(5)) }, ['work', { playerId: 'p:1', site: { kind: 'workbench', x: 3, y: 10 } }], 'done'],
    ['straw, laid in a lean-to of theirs that has none', { players: atSite({ carrying: { kind: 'wheat', count: 6 } }), placed: [ROOF] }, ['work', { playerId: 'p:1', site: { kind: 'straw bed', x: 3, y: 9 } }], 'done'],
    ['no hammer', { players: atSite(), placed: [site('smithy', { wood: 2 })] }, ['work', { playerId: 'p:1', thingId: 'smithy:3,9' }], "Can't work: noHammer"],
    ['nothing brought', { players: atSite(MALLET), placed: [site('smithy')] }, ['work', { playerId: 'p:1', thingId: 'smithy:3,9' }], "Can't work: noMaterials"],
    ['no site in reach', { placed: [site('workbench', { wood: 2 })] }, ['work', { playerId: 'p:1', thingId: 'workbench:3,9' }], "Can't work: none"],
    ['at it already', { players: atSite({ crafting: { doing: 'building', thingId: 'workbench:3,9', what: 'workbench', left: 9, done: 0 } }), placed: [site('workbench', { wood: 2 })] }, ['work', { playerId: 'p:1', thingId: 'workbench:3,9' }], "Can't work: already"],
    ['talking', { players: atSite(), placed: [site('workbench', { wood: 2 })], world: { conversations: [talk('p:1', 'p:2')] } }, ['work', { playerId: 'p:1', thingId: 'workbench:3,9' }], "Can't work: talking"],
  ],
  takeDown: [
    ['their site: what was brought lies there', { players: atSite(), placed: [site('smithy', { wood: 33 }, HERS)] }, ['takeDown', { playerId: 'p:1' }], 'done'],
    ['a site over stumps and flowers, which are there again', { players: atSite(), grove: true, world: { things: stumps() }, placed: [site('smithy', { wood: 33 }, HERS)] }, ['takeDown', { playerId: 'p:1' }], 'done'],
    ["nobody's", { players: atSite(), placed: [site('fire pit', { wood: 1 }, { id: 'fire-pit:3,10', y: 10 })] }, ['takeDown', { playerId: 'p:1' }], 'done'],
    ["another's", { players: { 'p:2': { position: { x: 2, y: 10 } } }, placed: [site('smithy', {}, HERS)] }, ['takeDown', { playerId: 'p:2' }], "Can't takeDown: notYours"],
    ['what stands and is theirs: half of what it was built of lies there', { players: atSite(), placed: [site('smithy', {}, { ...HERS, site: undefined })] }, ['takeDown', { playerId: 'p:1' }], 'done'],
    ['what stands and was given up, and what is stored in it is lost', { players: atSite(), placed: ABANDONED, stored: [{ store: 'chest:120,9', character: 'human p:2', items: [{ kind: 'flour', count: 7 }, { kind: 'mallet', count: 1, wear: 40 }] }] }, ['takeDown', { playerId: 'p:1' }], 'done'],
    ["what stands and is another's", { players: { 'p:2': { position: { x: 2, y: 10 } } }, placed: [site('smithy', {}, { ...HERS, site: undefined })] }, ['takeDown', { playerId: 'p:2' }], "Can't takeDown: notYours"],
    ['what stands and is theirs, with goods in its chest', { players: atSite(), placed: ABANDONED.map((p) => (p.area ? p : { ...p, ...HERS, id: p.id })), stored: [{ store: 'chest:120,9', character: 'human p:2', items: [{ kind: 'flour', count: 7 }] }] }, ['takeDown', { playerId: 'p:1' }], "Can't takeDown: notEmpty"],
    ['another repairs it', { players: { ...atSite(), 'p:2': { position: { x: 2, y: 11 }, ...wood(1), crafting: { doing: 'repairing', thingId: 'smithy:3,9', what: 'smithy', left: 9, done: 0 } } }, placed: [site('smithy', {}, { ...HERS, site: undefined, state: { wear: 60 } })] }, ['takeDown', { playerId: 'p:1' }], "Can't takeDown: inUse"],
    ['a lean-to, with the straw in it', { players: atSite(), placed: [ROOF, { ...LAID, owner: undefined, area: 'lean-to:3,9' }] }, ['takeDown', { playerId: 'p:1' }], 'done'],
    ['a campfire that stands', { players: atSite(), placed: [site('fire pit', {}, { id: 'fire-pit:3,10', y: 10, site: undefined })] }, ['takeDown', { playerId: 'p:1' }], "Can't takeDown: none"],
  ],
  repair: [
    ['a building, from outside, with a hammer, in the mood it was sent in', { players: atSite({ ...MALLET, ...wood(9) }), placed: [WORN_SMITHY] }, ['repair', { playerId: 'p:1', count: 3, spirits: 'happy', because: 'It leaks' }], 'done'],
    ["another's workbench, with bare hands; they were tilling", { players: atSite({ ...wood(2), tilling: { x: 2, y: 9, left: 9 } }), placed: [site('workbench', {}, { site: undefined, state: { wear: 80 }, owner: { character: 'human p:2', name: 'Bo' } })] }, ['repair', { playerId: 'p:1' }], 'done'],
    ['no hammer', { players: atSite(wood(9)), placed: [WORN_SMITHY] }, ['repair', { playerId: 'p:1' }], "Can't repair: noHammer"],
    ['nothing to repair it with', { players: atSite(MALLET), placed: [WORN_SMITHY] }, ['repair', { playerId: 'p:1' }], "Can't repair: noMaterials"],
    ['as good as new', { players: atSite({ ...MALLET, ...wood(9) }), placed: [site('smithy', {}, { ...HERS, site: undefined })] }, ['repair', { playerId: 'p:1' }], "Can't repair: notWorn"],
    ['nothing in reach that wears', { players: atSite(wood(9)), placed: [site('smithy', {}, HERS)] }, ['repair', { playerId: 'p:1' }], "Can't repair: none"],
    ['at it already', { players: atSite({ ...MALLET, ...wood(9), crafting: { doing: 'repairing', thingId: 'smithy:3,9', what: 'smithy', left: 9, done: 0 } }), placed: [WORN_SMITHY] }, ['repair', { playerId: 'p:1' }], "Can't repair: already"],
    ['talking', { players: atSite({ ...MALLET, ...wood(9) }), placed: [WORN_SMITHY], world: { conversations: [talk('p:1', 'p:2')] } }, ['repair', { playerId: 'p:1' }], "Can't repair: talking"],
    ['asleep', { players: atSite(ASLEEP), placed: [WORN_SMITHY] }, ['repair', { playerId: 'p:1' }], "Can't carry while asleep"],
  ],
  startChapter: [
    ['the first', { players: ROSA_BO }, ['startChapter', {}], 'done'],
    ['another, on what an earlier one left', { players: ROSA_BO, world: { chapter: { id: 5000, firstDay: -200, days: 168, ended: true } } }, ['startChapter', {}], 'done'],
    ['another: what was owed in the one before is over', { world: { chapter: { ...RUNNING, ended: true }, debts: [debt()] } }, ['startChapter', {}], 'done'],
    ['one is running: coins stay', { players: ROSA_BO, world: { chapter: { id: 5, firstDay: 1, days: 168 } } }, ['startChapter', {}], 'A chapter is running'],
  ],
  buyTreat: [
    ['a candy', AT_MERCHANT(), ['buyTreat', { playerId: 'p:1', kind: 'lollipop', price: 10 }], 'done'],
    ['the last one', AT_MERCHANT(), ['buyTreat', { playerId: 'p:1', kind: 'pot of tea', price: 20 }], 'done'],
    ['one of each a visit', AT_MERCHANT(), ['buyTreat', { playerId: 'p:1', kind: 'chocolate', price: 10 }], "Can't buyTreat: had"],
    ['none left', AT_MERCHANT(), ['buyTreat', { playerId: 'p:1', kind: 'rock candy', price: 10 }], "Can't buyTreat: soldOut"],
    ['too few coins', AT_MERCHANT(), ['buyTreat', { playerId: 'p:1', kind: 'wrapped gift', price: 30 }], "Can't buyTreat: coins"],
    ['dearer than they were told', AT_MERCHANT(), ['buyTreat', { playerId: 'p:1', kind: 'lollipop', price: 9 }], "Can't buyTreat: dearer"],
    ['another kind in the arms', AT_MERCHANT({ carrying: bread(1) }), ['buyTreat', { playerId: 'p:1', kind: 'lollipop', price: 10 }], "Can't buyTreat: otherKind"],
    ['out of reach', AT_MERCHANT(), ['buyTreat', { playerId: 'p:2', kind: 'lollipop', price: 10 }], "Can't buyTreat: notNear"],
    ['they are on their way', AT_MERCHANT({}, { state: 'leaving' }), ['buyTreat', { playerId: 'p:1', kind: 'lollipop', price: 10 }], "Can't buyTreat: walking"],
    ['they are not in the town', {}, ['buyTreat', { playerId: 'p:1', kind: 'lollipop', price: 10 }], "Can't buyTreat: notHere"],
    ['asleep', AT_MERCHANT(ASLEEP), ['buyTreat', { playerId: 'p:1', kind: 'lollipop', price: 10 }], "Can't carry while asleep"],
  ],
  pourTea: [
    ['for those in the conversation', { players: { 'p:1': TEA }, world: { conversations: [talk('p:1', 'p:2')] } }, ['pourTea', { playerId: 'p:1' }], 'done'],
    ['alone', { players: { 'p:1': TEA } }, ['pourTea', { playerId: 'p:1' }], "Can't pourTea: alone"],
    ['no tea', { world: { conversations: [talk('p:1', 'p:2')] } }, ['pourTea', { playerId: 'p:1' }], "Can't pourTea: noTea"],
  ],
  lift: [
    ['one who has collapsed', { players: { 'p:1': {}, 'p:2': DOWN } }, ['lift', { playerId: 'p:1', other: 'p:2' }], 'done'],
    ['one on their feet', {}, ['lift', { playerId: 'p:1', other: 'p:2' }], "Can't lift: standing"],
    ['with something in their arms', { players: { 'p:1': { carrying: bread(1) }, 'p:2': DOWN } }, ['lift', { playerId: 'p:1', other: 'p:2' }], "Can't lift: armsFull"],
    ['one far off', { players: { 'p:2': { ...DOWN, position: { x: 18, y: 15 } } } }, ['lift', { playerId: 'p:1', other: 'p:2' }], "Can't lift: apart"],
  ],
  layDown: [
    ['whom they carry', { players: { 'p:1': { lifting: 'p:2' }, 'p:2': { ...DOWN, liftedBy: 'p:1' } } }, ['layDown', { playerId: 'p:1' }], 'done'],
    ['in a bed, with none there', { players: { 'p:1': { lifting: 'p:2' }, 'p:2': { ...DOWN, liftedBy: 'p:1' } } }, ['layDown', { playerId: 'p:1', bed: 'any' }], "Can't layDown: noBed"],
    ['nobody', {}, ['layDown', { playerId: 'p:1' }], "Can't layDown: nobody"],
  ],
  feed: [
    ['of what they hold', { players: { 'p:1': { carrying: bread(2) }, 'p:2': DOWN } }, ['feed', { playerId: 'p:1', other: 'p:2' }], 'done'],
    ['of what the other carries', { players: { 'p:1': { carrying: bread(2) }, 'p:2': { ...DOWN, carrying: bread(1) } } }, ['feed', { playerId: 'p:1', other: 'p:2', own: true }], 'done'],
    ['one on their feet', { players: { 'p:1': { carrying: bread(2) } } }, ['feed', { playerId: 'p:1', other: 'p:2' }], "Can't feed: standing"],
    ['with no food', { players: { 'p:1': {}, 'p:2': DOWN } }, ['feed', { playerId: 'p:1', other: 'p:2' }], "Can't feed: noFood"],
    ['one far off', { players: { 'p:1': { carrying: bread(2) }, 'p:2': { ...DOWN, position: { x: 18, y: 15 } } } }, ['feed', { playerId: 'p:1', other: 'p:2' }], "Can't feed: apart"],
  ],
  giveGift: [
    ['to one beside them', { players: { 'p:1': GIFT } }, ['giveGift', { playerId: 'p:1', to: 'p:2' }], 'done'],
    ['no gift', { players: { 'p:1': { carrying: bread(1) } } }, ['giveGift', { playerId: 'p:1', to: 'p:2' }], "Can't giveGift: noGift"],
    ['to themselves', { players: { 'p:1': GIFT } }, ['giveGift', { playerId: 'p:1', to: 'p:1' }], "Can't giveGift: cannot"],
    ['to one asleep', { players: { 'p:1': GIFT, 'p:2': ASLEEP } }, ['giveGift', { playerId: 'p:1', to: 'p:2' }], "Can't giveGift: theyAreOut"],
    ['to one far off', { players: { 'p:1': GIFT, 'p:2': { position: { x: 18, y: 15 } } } }, ['giveGift', { playerId: 'p:1', to: 'p:2' }], "Can't giveGift: apart"],
  ],
  endChapter: [
    ['now: coins stay', { players: ROSA_BO, world: { chapter: { id: 5, firstDay: 1, days: 168 } } }, ['endChapter', {}], 'done'],
    ['now: an offer with a day is over, and another is not', { players: ROSA_BO, world: { chapter: RUNNING, offers: [offerFrom('p:1', 'p:2', { want: [owed(9, 'flour', 1)] }), offerFrom('p:3', 'p:2')] } }, ['endChapter', {}], 'done'],
    ['now: what is still owed is unpaid, and nothing else changes', { world: { chapter: RUNNING, debts: [debt({ left: 2 }), debt({ number: 2, state: 'overdue' }), debt({ number: 3, left: 0, state: 'paid', paidOn: 1 })] } }, ['endChapter', {}], 'done'],
    ['none yet', { players: ROSA_BO }, ['endChapter', {}], 'No chapter is running'],
    ['it has ended', { players: ROSA_BO, world: { chapter: { id: 5, firstDay: 1, days: 168, ended: true } } }, ['endChapter', {}], 'No chapter is running'],
  ],
};

describe('the engine and the replay leave the same world (town-gko.2 criterion 4)', () => {
  test('every declared command is an input of the engine, and has a case that is applied here', () => {
    expect(Object.keys(CASES).sort()).toEqual(Object.keys(COMMANDS).sort());
    for (const name of Object.keys(COMMANDS) as Array<keyof typeof COMMANDS>) {
      expect(inputs[name].args).toBe(COMMANDS[name].args);
      expect(CASES[name].some(([, , , answer]) => answer === 'done')).toBe(true);
    }
  });

  test.each(Object.values(CASES).flat().map((c) => [c[2][0], ...c] as const))('%s: %s', async (_name, _what, start, input, answer) => {
    const { before, answers, engine, replayed, maps } = await both(start, [input]);
    expect(answers).toEqual([answer]);
    // One applied changes something, so that a replay that leaves it out can't pass.
    if (answer === 'done') expect(engine).not.toEqual(before);
    else expect(engine).toEqual(before);
    expect(replayed).toEqual(engine);
    if (maps.replayed) expect(maps.replayed).toEqual(maps.engine);
  });

  test('no command of building closes any ground as it is applied: that takes work, in the engine (town-beo.4)', async () => {
    for (const [, start, input, answer] of [...CASES.placeSite, ...CASES.work, ...CASES.takeDown]) {
      if (answer !== 'done') continue;
      const { maps } = await both(start, [input]);
      const before = input[0] === 'takeDown' ? [] : start.placed ?? [];
      expect(maps.engine.objectTiles).toEqual(mapNow(meadow(start), unpack(before).placed, new Map(start.world?.things?.map((t) => [t.id, t]))).objectTiles);
      expect(maps.replayed).toEqual(maps.engine);
    }
  });

  test('two hold ground that overlaps before the engine has taken in the first: both leave the first alone (town-beo.3)', async () => {
    const at = (playerId: string, x: number): Input => ['placeSite', { playerId, kind: 'smithy', x, y: 9 }];
    const { answers, engine, replayed } = await both({ players: { ...atSite(), 'p:2': { position: { x: 2, y: 11 } } } }, [at('p:1', 3), at('p:2', 5), ['takeDown', { playerId: 'p:1' }], at('p:2', 5)]);
    expect(answers).toEqual(['done', "Can't placeSite: misfit", 'done', 'done']);
    expect(replayed).toEqual(engine);
  });

  test('what is put up is on the same map for both, and taken down leaves the same world: by the rule that a command for it is made of (town-beo)', async () => {
    const bakery = [...standing({ kind: 'bakery', x: 2, y: 9 }, { kind: 'fire pit', x: 11, y: 6 }).values()].map((p) => ({ ...p, asOf: 0 }));
    const [{ id }] = bakery;
    const stacks = [{ ...lies('wheat', 3, 128, 6), area: id }];
    const start = { placed: bakery, world: { stacks }, players: { 'p:1': { inside: id, position: { x: 125, y: 8 }, carrying: bread(5) } } };
    const { answers, engine, replayed, maps, towns } = await both(start, [['drop', { playerId: 'p:1', count: 2 }]]);
    expect(answers).toEqual(['done']);
    expect(replayed).toEqual(engine);
    expect(maps.replayed).toEqual(maps.engine);
    expect(maps.engine.areas).toMatchObject([{ id }, { id: `${id}:upstairs` }]);
    const down = (town: Town) => {
      const happened = takeDown(town, id);
      const { placed, stacks: lying } = town.world;
      return JSON.parse(JSON.stringify({ happened, placed: [...placed.values()], stacks: [...lying.values()], who: [...town.players()].map((p) => [p.id, p.position, p.inside, p.carrying]), map: mapSeen(town.map!) }));
    };
    const after = down(towns.engine);
    expect(down(towns.replayed)).toEqual(after);
    expect(after.placed).toHaveLength(1);
    expect(after.happened).toMatchObject([{ what: 'putOut', playerId: 'p:1' }]);
  });

  test('furniture is brought into another\'s building by leave, and taken out for them after, in one queue (town-eno.31)', async () => {
    const p = { piece: 'chair' };
    const bo = { playerId: 'p:1', who: { character: 'human p:2', name: 'Bo' }, permits: 'furniture' };
    const { answers, engine, replayed, maps } = await both(rosasHouse({}), [['allow', bo], ['place', { playerId: 'p:2', ...p }], ['takeUp', { playerId: 'p:1', ...p }], ['disallow', bo], ['takeUp', { playerId: 'p:1', ...p }]]);
    expect(answers).toEqual(['done', 'done', "Can't takeUp: notYours", 'done', 'done']);
    expect(replayed).toEqual(engine);
    expect(maps.replayed).toEqual(maps.engine);
    expect(engine.placed.filter((t: { kind: string }) => t.kind === 'chair')).toEqual([]);
  });

  test('furniture is placed and taken up in one queue, by its owner alone (town-eno.24)', async () => {
    const p = { piece: 'chair' };
    const { answers, engine, replayed, maps } = await both(rosasHouse(CHAIR), [['place', { playerId: 'p:2', ...p }], ['place', { playerId: 'p:1', ...p }], ['takeUp', { playerId: 'p:2', ...p }], ['takeUp', { playerId: 'p:1', ...p }], ['place', { playerId: 'p:1', ...p }]]);
    expect(answers).toEqual(["Can't place: notYours", 'done', "Can't takeUp: notYours", 'done', 'done']);
    expect(replayed).toEqual(engine);
    expect(maps.replayed).toEqual(maps.engine);
    expect(engine.placed.at(-1)).toMatchObject({ kind: 'chair', area: 'house:2,9' });
  });

  test('one that takes down an abandoned building, in the middle of a queue: what comes after it finds its people, its goods and the map as the engine has them', async () => {
    const [building, another] = ['bakery:2,9', 'bakery:8,9'];
    const placed = standing({ kind: 'bakery', x: 2, y: 9, owner: undefined }, { kind: 'bakery', x: 8, y: 9 });
    const [x0, y0] = roomRect(0, LAYOUTS.bakeryRoom);
    // On a cell of its floor that is free.
    const [dx, dy] = [4, 4];
    const chest = addPlaced({ placed }, { kind: 'chest', x: x0 + dx, y: y0 + dy, area: building });
    const stored = [{ store: chest.id, character: 'human p:1', items: [axe(40), { kind: 'flour', count: 9 }, axe(10), bread(400), axe(70)] }, { store: chest.id, character: 'human p:2', items: [{ kind: 'flour', count: 2000 }] }];
    const [ex, ey] = LAYOUTS.bakeryRoom.entry!;
    const start = { placed: [...placed.values()].map((p) => ({ ...p, asOf: 0 })), stored, players: { 'p:1': { inside: building, position: { x: x0 + ex, y: y0 + ey }, carrying: bread(5) } } };
    const takesDown = command({
      args: { playerId: v.string() },
      stores: () => [chest.id, another, 'no such store'],
      plan: (): { ok: true } | { ok: false; reason: string } => ({ ok: true }),
      apply: (town) => takeDown(town, building),
    });
    const [declared, queued] = [COMMANDS, inputs] as Array<Record<string, unknown>>;
    Object.assign(declared, { takesDown });
    Object.assign(queued, engineInputs({ takesDown }));
    try {
      const p = { playerId: 'p:1' };
      const { answers, engine, replayed, maps } = await both(start, [['drop', { ...p, count: 1 }], ['takesDown', p], ['drop', p], ['grab', { ...p, count: 1 }], ['drop', p]]);
      expect(answers.slice(0, 2)).toEqual(['done', 'done']);
      expect(answers.slice(2)).toContain('done');
      expect(replayed).toEqual(engine);
      expect(maps.replayed).toEqual(maps.engine);
      expect(engine.stores).toEqual([]);
      const count = (kind: string) => [...engine.stacks, ...engine.kept.flatMap((k: Kept) => k.items), engine.players[0].carrying].reduce((sum: number, g) => sum + (g?.kind === kind ? g.count : 0), 0);
      // What was in the chest and on the floor is lost.
      expect([count('flour'), count('bread')]).toEqual([0, 4]);
      expect(worn(engine.stacks)).toEqual([]);
    } finally {
      delete declared.takesDown;
      delete queued.takesDown;
    }
  });

  test('a second start in the queue is refused, and takes nothing of what is earned after the first (town-gko.3 criterion 4)', async () => {
    const sell: Input = ['sell', { playerId: 'p:1', kind: 'bread', count: 2 }];
    const { answers, engine, replayed } = await both({ players: ROSA_BO }, [sell, ['startChapter', {}], sell, ['startChapter', {}]]);
    expect(answers).toEqual(['done', 'done', 'done', 'A chapter is running']);
    expect(replayed).toEqual(engine);
    const coins = replayed.players.map((p: { coins?: number }) => p.coins ?? 0);
    expect(coins).toEqual([expect.any(Number), 0, 0, 0]);
    expect(coins[0]).toBeGreaterThan(0);
  });

  test('queues of them, made up at random, each applied on what the ones before it leave; and of some, one more once time has passed, in which trees have grown back or were held back', async () => {
    let seed = 11;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const pick = <T,>(list: readonly T[]): T => list[random(list.length)];
    const TOOLS = ['wooden axe', 'wooden hoe'];
    const KINDS = ['bread', 'wheat', 'flour', 'raw fish', 'cooked fish', 'wood', ...TOOLS];
    // What lies in things that they may take their own back out of.
    const PUT_IN = [{ kind: 'flour', from: 'oven:1' }, { kind: 'potato', from: 'fire-pit:1' }, { kind: 'copper ore', from: 'furnace:3,15' }, { kind: 'copper', from: 'anvil:5,15' }];
    // No two tools are as worn as each other, but by chance.
    const BELT = [...TOOLS, 'mallet', 'wooden pickaxe', 'copper knife'];
    const some = (kind: string, count: number) => (BELT.includes(kind) ? { kind, count: 1, wear: 1 + random(90) } : { kind, count });
    // More wheat, for the windmill.
    const ARMS = [...KINDS, 'wheat', 'wheat', 'potato', 'water'];
    const armful = (kind: string, count: number) => some(kind, Math.min(count, stackLimit(kind)));
    const CLI = ['p:1', 'p:2', 'p:3'];
    const applied = new Set<string>();
    // Of the felled trees whose time ran out between two queues, how many are trees again and how many were in the way.
    const trees = { grown: 0, held: 0 };
    for (let round = 0; round < 900; round++) {
      const side = () => (random(3) ? [{ ...item(1 + random(3), pick([...KINDS, 'coins', 'coins'])), ...(random(3) ? {} : { when: { by: 1 + random(2) } }) }] : []);
      const players = Object.fromEntries(
        CLI.map((id) => [id, { coins: random(8) ? random(6) : 12, ...(random(4) ? { carrying: armful(pick(ARMS), 1 + random(5)) } : {}), ...(random(2) ? { belt: Array.from({ length: 1 + random(2) }, () => some(pick(BELT), 1)) } : {}), ...(random(3) ? { practice: { day: 1, trade: pick(TRADES), days: [{}] } } : {}), ...(random(12) ? {} : ASLEEP), ...(random(8) ? {} : { position: { x: pick([15, 18, 18]), y: 5 } }), ...(random(10) ? {} : pick([{ position: BY_ROCK }, { position: IN_SMITHY, carrying: pick([undefined, { kind: 'copper ore', count: 2 }, { kind: 'wood', count: 2 }]) }])) }]),
      );
      // A round that goes on once time has passed is for the trees too: often one of them is where these can be built over.
      const goesOn = round % 6 === 0;
      if (goesOn && random(2)) Object.assign(players['p:1'], { position: BY_GROVE });
      // Now and then one has collapsed, beside one with empty arms.
      const down = random(15) ? undefined : 'p:3';
      if (down) {
        players[down] = { ...players[down], ...DOWN, ...(random(2) ? { carrying: some('bread', 2) } : {}) } as (typeof players)[string];
        delete (players[down] as { position?: object }).position;
        players['p:1'] = { coins: 1 };
        // Of those, some are being carried by them.
        if (random(2)) {
          Object.assign(players['p:1'], { lifting: down });
          Object.assign(players[down], { liftedBy: 'p:1' });
        }
      }
      const stores = CLI.map((id) => ({ store: 'chest', character: `human ${id}`, items: [some(pick(KINDS), 1 + random(15))] }));
      const debts = [1, 2, 3].map((number) => {
        const [a, b] = random(2) ? [pick(CLI), 'p:1'] : ['p:2', 'p:3'];
        const count = 1 + random(4);
        return debt({ number, owes: { character: `human ${a}`, name: a }, owed: { character: `human ${a === b ? 'p:2' : b}`, name: b }, what: pick([...KINDS, 'coins']), count, left: count, ...(random(2) ? { change: { from: pick(['owes', 'owed'] as const), left: count, by: 4 } } : {}) });
      });
      const jobs = [4, 5].map((number) => {
        const [hirer, worker] = pick([['p:1', 'p:2'], ['p:2', 'p:3'], ['p:3', 'p:1']]).map((id) => ({ character: `human ${id}`, name: id }));
        return jobOf({ number, hirer, worker, ...(number === 5 ? { work: { doing: 'harvesting', crop: 'wheat', count: 1 + random(2) }, access: true } : {}) });
      });
      const posts = CLI.map((id, i) => postOf({ number: 6 + i, hirer: { character: `human ${id}`, name: id }, now: { what: pick([...KINDS, 'coins', 'coins']), count: 1 + random(3) } }));
      const putBy = PUT_IN.map(({ kind: what, from: id }) => ({ id, what, shares: CLI.map((c) => ({ character: `human ${c}`, count: 1 + random(3) })) }));
      // Now and then the merchant is there, and what they sell is in some arms.
      const visited = round % 5 === 0;
      const holder = visited && random(2) ? 'p:1' : undefined;
      if (visited) Object.assign(players['p:1'], holder ? pick([TEA, GIFT]) : { ...AT_BOARD, coins: 60 });
      // Now and then one has what a repair takes.
      if (round % 5 === 1) Object.assign(players['p:2'], { carrying: { kind: 'wood', count: 5 }, belt: [{ kind: 'mallet', count: 1, wear: 1 }] });
      // The last offer made, for its answers.
      let last = { offer: '', to: 'p:1' };
      const queueOf = (length: number) => Array.from({ length }, (_, n): Input => {
        const playerId = pick(CLI);
        const count = random(2) ? { count: 1 + random(4) } : {};
        const mood = random(2) ? { spirits: pick(['happy', 'content', 'low', 'miserable']) } : {};
        // Mostly what they had in their arms at first.
        const carried = () => (random(4) && (players[playerId] as Partial<SerializedPlayer>).carrying?.kind) || pick(KINDS);
        const make: Record<keyof typeof COMMANDS, () => object> = {
          sell: () => ({ kind: carried(), count: 1 + random(5) }),
          deposit: () => ({ store: 'chest', ...count }),
          withdraw: () => ({ store: 'chest', kind: pick(KINDS), ...count }),
          grab: () => ({ ...(random(4) ? (random(3) ? { kind: pick([...KINDS, 'water']) } : {}) : pick(PUT_IN)), ...count }),
          drop: () => (random(4) ? count : { tool: pick(TOOLS) }),
          equip: () => ({ tool: pick(TOOLS), ...(random(2) ? { swap: pick(TOOLS) } : {}), ...pick([{}, { store: 'chest' }, { stack: 'stack:10,5' }]) }),
          unequip: () => ({ tool: pick(TOOLS) }),
          make: () => ({ food: pick([...TOOLS, 'mallet']), ...count, ...mood }),
          saw: () => ({ food: 'plank', ...count, ...mood }),
          stock: () => ({ kind: carried(), count: 1 + random(3), price: random(4) }),
          unstock: () => ({}),
          want: () => ({ kind: pick(KINDS), count: 1 + random(3), price: 1 + random(3) }),
          unwant: () => ({}),
          buyWare: () => ({ kind: carried(), count: 1 + random(2), price: 1 + random(3) }),
          fill: () => ({ kind: carried(), count: 1 + random(3), price: 1 + random(3) }),
          fetch: () => ({ ...(random(2) ? { kind: pick(KINDS) } : {}), ...count }),
          mine: () => ({ ...count, ...mood }),
          smelt: () => ({ food: pick(['copper', 'copper', 'iron']), ...count, ...mood }),
          forge: () => ({ food: pick(['nails', 'copper axe', 'copper blade']), ...count, ...mood }),
          woodwork: () => ({ food: pick(['chair', 'table', 'bed']), ...mood }),
          place: () => ({ piece: 'chair' }),
          takeUp: () => ({ piece: 'chair' }),
          gut: () => ({ ...count, ...mood }),
          pick: () => count,
          eat: () => (random(3) ? { food: pick(['bread', 'cooked fish']) } : { thingId: 'bush:1' }),
          put: () => ({ into: pick(['barrel', 'oven', 'fire pit', 'building site', 'furnace', 'anvil']), ...count }),
          fish: () => ({ seed: random(1000), ...mood }),
          chop: () => ({ seed: random(1000), ...mood }),
          bake: () => ({ ...(random(2) ? { food: pick(['bread', 'fish tacos', 'pumpkin pie']) } : {}), ...count, ...mood }),
          mill: () => mood,
          placeSite: () => ({ kind: pick(['smithy', 'house', 'workbench']), x: 2 + random(6), y: 8 + random(5) }),
          work: () => ({ ...(random(2) ? { thingId: 'workbench:9,6' } : { site: { kind: pick(['fire pit', 'workbench']), x: 14, y: 5 } }), ...mood }),
          takeDown: () => ({}),
          repair: () => ({ ...count, ...mood }),
          buy: () => ({ book: pick(['farming', 'cooking']) }),
          rent: () => ({ thing: pick(['oven', 'windmill', 'anvil:10,4']) }),
          price: () => ({ thing: 'anvil:10,4', ...(random(4) ? { price: 1 + random(3) } : {}) }),
          cook: () => ({ ...(random(2) ? { food: pick(['cooked fish', 'baked potato', 'fish stew']) } : {}), ...mood }),
          till: () => ({ ...pick([{ x: 8 + random(5), y: 5 + random(2) }, { count: 1 + random(4) }, { box: `${6 + random(3)}-${9 + random(4)} ${3 + random(3)}-${6 + random(4)}` }]), ...mood }),
          plant: () => ({ crop: pick(['wheat', 'potato', 'pumpkin']), ...mood }),
          harvest: () => mood,
          water: () => mood,
          offerTrade: () => ({ ...(last = { to: pick(CLI.filter((id) => id !== playerId)), offer: `offer ${n}` }), give: side(), want: side(), ...(random(4) ? {} : { job: { work: { doing: 'own', words: 'sweep' }, by: 2, access: !!random(2) } }), at: n }),
          answerTrade: () => ({ playerId: last.to, offer: last.offer, what: pick(['accept', 'accept', 'decline', 'cancel']) }),
          pay: () => ({ character: `human ${playerId}`, chapter: 5, debt: 1 + random(3), count: 1 + random(3), told: { to: 'someone', what: 'flour', left: 0, state: 'paid' } }),
          doJob: () => ({ chapter: 5, job: pick([4, 4, 5]), what: pick(['started', 'done', 'accept', 'callOff', 'keep']) }),
          changeTerms: () => ({ chapter: 5, number: 1 + random(5), asked: pick([{ by: 2 + random(3) }, { count: random(4) }, { words: 'dig', after: { what: 'coins', count: random(3) } }]) }),
          answerTerms: () => ({ chapter: 5, number: 1 + random(5), answer: pick(['agree', 'agree', 'keep']) }),
          postJob: () => ({ chapter: 5, job: { work: { doing: 'own', words: 'sweep' }, by: 2, access: false }, ...(random(2) ? { now: { what: 'coins', count: 1 + random(4) } } : {}) }),
          cancelPost: () => ({ chapter: 5, job: 6 + random(3) }),
          takePost: () => ({ chapter: 5, job: 6 + random(4) }),
          allow: () => ({ who: { character: `human ${pick(CLI)}`, name: 'someone' }, permits: 'fields' }),
          disallow: () => ({ who: { character: `human ${pick(CLI)}`, name: 'someone' }, permits: 'fields' }),
          collect: () => ({ ...(random(2) ? { kind: pick(KINDS) } : {}), ...count }),
          buyTreat: () => ({ kind: pick(TREAT_KINDS), price: 30 }),
          pourTea: () => ({}),
          giveGift: () => ({ to: pick(CLI) }),
          lift: () => ({ other: down ?? pick(CLI) }),
          layDown: () => ({}),
          feed: () => ({ other: down ?? pick(CLI) }),
          startChapter: () => ({}),
          endChapter: () => ({}),
        };
        // A host's now and then, so that coins are there to trade with.
        const hosts = ['startChapter', 'endChapter'] as const;
        const { position } = players[playerId] as { position?: Point };
        // One by a rock, in a smithy, by the grove, or with a treat to share, does mostly what is done there.
        const there = down && playerId === 'p:1' ? ['lift' as const, 'layDown' as const, 'feed' as const] : position === BY_ROCK ? ['mine' as const] : position === IN_SMITHY ? ['smelt' as const, 'forge' as const, 'put' as const] : position === BY_GROVE ? ['placeSite' as const] : playerId === holder ? ['giveGift' as const, 'pourTea' as const] : [];
        if (there.length && random(2)) {
          const name = pick(there);
          return [name, { playerId, ...make[name]() }];
        }
        const names = (Object.keys(make) as Array<keyof typeof make>).filter((k) => !hosts.some((h) => h === k));
        // Those that were not done yet, as so much has to be as it has to be for them, are tried the more often.
        const undone = names.filter((k) => !applied.has(k));
        const name = random(10) ? pick(undone.length && !random(3) ? undone : names) : pick(hosts);
        return [name, { playerId, ...make[name]() }];
      });
      const queue = queueOf(12);
      const lying = (x: number, y: number) => ({ ...lies('', 1, x, y), ...some(pick(KINDS), 1 + random(9)) });
      // On open ground, as goods always are: as ground is held, the engine sees to it.
      const stacks = [lying(10, 5), lying(12, 5)];
      const things = [{ id: 'barrel:1', water: 1 + random(25) }, { ...readyOven({ flour: 1 + random(25), water: random(3) }), holds: [{ kind: 'pumpkin', count: 1 }] }, { id: 'fire-pit:1', burnsFor: 1 + random(4_000_000), water: 1, holds: [{ kind: 'potato', count: 2 }] }];
      const field = CLI.flatMap((id, i) => (random(2) ? [soil(pick(['bare', 'ripe', 'sown']), id, [9 + i, 5])] : []));
      const shelves = CLI.flatMap((id) => ['counter:10,4', MARKET].map((counter) => {
        const [sold, waits] = [pick(KINDS), pick(KINDS)];
        return shelf(id, { counter, wares: [{ kind: sold, price: 1 + random(3), items: [some(sold, 1 + random(4))] }], orders: [{ kind: pick(KINDS), price: 1 + random(3), left: 1 + random(4) }], waiting: [some(waits, 1 + random(4))] });
      }));
      // It stands, or is being built.
      const bench = random(2) ? site('workbench', { wood: 1 + random(9) }, { id: 'workbench:9,6', x: 9, y: 6, owner: { character: `human ${pick(CLI)}`, name: 'Rosa' } }) : { ...WORKBENCH, id: 'workbench:9,6', x: 9, y: 6, state: { wear: 1 + random(90), holds: [{ kind: 'plank', count: 1 + random(9) }] } };
      // In the place of the stand: with it there, nothing is sold.
      const theirs = random(2) ? [pick([anvil, sawBench, sawBench, counterOf])(pick(CLI))] : [];
      // Those that grow back do so before the second queue.
      const cut = stumps(TIME_BETWEEN / 2).filter(() => random(8));
      things.push(...(cut as typeof things));
      const start: Start = { grove: true, players, placed: [bench, ...smithyThings(random(3) ? undefined : { character: `human ${pick(CLI)}`, name: 'Rosa' }), ...theirs], soil: field, counters: shelves, world: { putBy, rents: feesPaid(CLI.filter(() => random(2)).map((id) => `human ${id}`)), stores, stacks, things, ...(round % 2 ? { chapter: RUNNING, debts, jobs, posts } : {}), kept: CLI.map((id) => ({ character: `human ${id}`, items: [some(pick(KINDS), 1 + random(9))] })) } };
      if (visited) Object.assign(start.world!, { merchant: { chapter: 5, been: [], prices: [], visit: visitOf() } }, random(2) ? { conversations: [talk('p:1', 'p:2')] } : {});
      const { answers, engine, replayed, maps, later } = await both(start, queue);
      expect({ queue, ...replayed }).toEqual({ queue, ...engine });
      queue.forEach(([name], i) => answers[i] === 'done' && applied.add(name));
      if (!goesOn) continue;
      if (maps.replayed) expect(maps.replayed).toEqual(maps.engine);
      const then = later(TIME_BETWEEN);
      const states = new Map(then.saved.things?.map((t) => [t.id, t]));
      for (const { id } of cut) trees[isFelled(states, id) ? 'held' : 'grown']++;
      const after = queueOf(6);
      const second = await bothFrom(then, meadow(start), after);
      expect({ after, ...second.replayed }).toEqual({ after, ...second.engine });
      after.forEach(([name], i) => second.answers[i] === 'done' && applied.add(name));
    }
    for (const often of [trees.grown, trees.held]) expect(often).toBeGreaterThan(10);
    // Nobody is in a house of theirs here: those two have a queue of their own, above.
    expect([...applied].sort()).toEqual(Object.keys(COMMANDS).filter((name) => !['place', 'takeUp'].includes(name)).sort());
  });
});

// Work goes on through a conversation, but for that which takes them from cell to cell (works.ts, `walks`): one rule, gone through
// for every kind there is, from a start of its command's own cases, so that a new kind is asked about too.
describe('who is at work talks from there', () => {
  const FAR = { x: 17, y: 17 };
  /** One at some work, all others out of the way, and p:4 far off, or `near`; who fishes too, if `busy`. */
  const atWork = ({ kind, near, busy }: { kind: WorkKind; near?: boolean; busy?: boolean }) => {
    const [, start, [name, args]] = CASES[WORKS[kind].input].find(([, , , answer]) => answer === 'done')!;
    const worker = args.playerId as string;
    const { saved, rows } = startWorld(start);
    const at = saved.players.find((p) => p.id === worker)!.position;
    // Nobody is removed for being idle.
    for (const [i, p] of saved.players.entries()) Object.assign(p, { lastInput: 1e12 }, p.id === worker ? {} : { position: { x: 2 * i, y: 0 } });
    const map = meadow(start);
    const free = (x: number, y: number) => map.objectTiles.every((layer) => layer[x]?.[y] === -1) && !map.things!.some((t) => t.cells.some(([cx, cy]) => cx === x && cy === y));
    const beside = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => ({ x: at.x + dx, y: at.y + dy }))).find(({ x, y }) => (x !== at.x || y !== at.y) && free(x, y))!;
    const position = near ? beside : FAR;
    saved.players.push({ ...structuredClone(saved.players.find((p) => p.id === 'p:3')!), id: 'p:4', human: 'human p:4', position });
    if (busy) map.things!.push({ id: 'fishing-spot:4', kind: 'fishing spot', cells: [[position.x, position.y]] });
    const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
    const game = new Game(engine, 'world' as any, { world: saved, ...rows, playerDescriptions: [], agentDescriptions: [], worldMap: map });
    let now = 1000;
    const input = (what: string, more: object) => game.handleInput(now, what as any, more as any);
    const pass = (seconds: number) => { for (let i = 0; i < seconds; i++) game.tick((now += 1000)); };
    input(name, { ...args, because: 'for a reason' });
    const player = (id: string) => game.world.players.get(id as any)!;
    if (busy) { delete player('p:4').carrying; input('fish', { playerId: 'p:4', seed: 7 }); }
    const talk = () => [...game.world.conversations.values()][0];
    const accept = (by: string, to: string) => {
      input('startConversation', { playerId: by, invitee: to });
      try {
        input('acceptInvite', { playerId: to, conversationId: talk().id });
        return 'done';
      } catch (e) {
        return (e as Error).message;
      }
    };
    /** Why the worker's work ended, of what was told since. */
    const over = () => game.events.map(({ data }) => data as any).filter((d) => d.kind === WORKS[kind].ended && d.playerId === worker).map((d) => d.reason);
    expect(workOf(player(worker))).toBe(kind);
    return { game, worker, at, player, talk, accept, pass, over, input };
  };
  const THROUGH = WORK_KINDS.filter(goesOnTalking);

  test('all of it but the work on the soil', () => {
    expect(WORK_KINDS.filter((kind) => !goesOnTalking(kind))).toEqual(['tilling', 'planting', 'harvesting', 'watering']);
  });

  test.each(THROUGH.flatMap((kind) => [[kind, 'accepts'] as const, [kind, 'is accepted'] as const]))('%s: who %s stays at it, and the other comes', (kind, how) => {
    const t = atWork({ kind });
    const before = { ...t.player(t.worker).facing };
    expect(how === 'accepts' ? t.accept('p:4', t.worker) : t.accept(t.worker, 'p:4')).toBe('done');
    t.pass(1);
    const { doing, left } = t.player(t.worker).crafting as { doing: string; left: number };
    expect([doing, t.talk().state()?.state, !!t.player('p:4').pathfinding, t.over()]).toEqual([kind, 'accepted', true, []]);
    // What it takes goes on being done: it is over by itself in its time, or the time left has gone down.
    t.pass(1);
    const later = t.player(t.worker).crafting as { left: number; done: number } | undefined;
    if (later && later.left !== undefined && left !== undefined) expect(later.left).not.toBe(left);
    for (let i = 0; i < 60 && t.talk()?.state()?.state === 'accepted'; i++) t.pass(1);
    expect(t.talk().state()?.state).toBe('talking');
    expect(t.over()).not.toContain('talking');
    const [me, them] = [t.player(t.worker), t.player('p:4')];
    if (workOf(me)) expect([me.position, me.facing]).toEqual([t.at, before]);
    expect(Math.hypot(me.position.x - them.position.x, me.position.y - them.position.y)).toBeLessThan(1.5);
  });

  test.each(THROUGH)('%s: its end is told during the talk, which goes on', (kind) => {
    const t = atWork({ kind, near: true });
    expect(t.accept('p:4', t.worker)).toBe('done');
    t.pass(1);
    expect(t.talk().state()?.state).toBe('talking');
    for (let i = 0; i < 3000 && workOf(t.player(t.worker)); i++) {
      if (i % 30 === 0) t.input('finishSendingMessage', { playerId: 'p:4', conversationId: t.talk().id, timestamp: 1000 + i * 1000 });
      for (const p of t.game.world.players.values()) if (p.hunger && p.energy) [p.hunger.value, p.energy.value] = [90, 90];
      t.pass(1);
    }
    expect([workOf(t.player(t.worker)), t.over().length, t.talk()?.state()?.state]).toEqual([undefined, 1, 'talking']);
    expect(t.over()).not.toContain('talking');
  });

  test.each(THROUGH)('%s: both at work talk if they are next to each other, and else the yes is refused and the invite stays', (kind) => {
    const near = atWork({ kind, near: true, busy: true });
    expect(near.accept('p:4', near.worker)).toBe('done');
    near.pass(1);
    expect([near.talk().state()?.state, workOf(near.player('p:4')), workOf(near.player(near.worker))]).toEqual(['talking', 'fishing', kind]);
    const far = atWork({ kind, busy: true });
    expect(far.accept('p:4', far.worker)).toMatch(/bothStay/);
    far.pass(1);
    expect([far.talk().state()?.state, workOf(far.player('p:4')), workOf(far.player(far.worker))]).toEqual(['invited', 'fishing', kind]);
  });

  // The conversation is the first thing that the engine makes here, so its id is known before it is there.
  test.each(WORK_KINDS)('%s, an invite and a yes in one queue: the replay has them at work, or not, as the engine does', async (kind) => {
    const [, start, work] = CASES[WORKS[kind].input].find(([, , , answer]) => answer === 'done')!;
    const worker = work[1].playerId as string;
    for (const [from, to] of [[worker, 'p:4'], ['p:4', worker]]) {
      const world = startWorld(start);
      for (const [i, p] of world.saved.players.entries()) if (p.id !== worker) p.position = { x: 2 * i, y: 0 };
      world.saved.players.push({ ...structuredClone(world.saved.players.find((p) => p.id === 'p:3')!), id: 'p:4', human: 'human p:4', position: FAR });
      const invite: Input = ['startConversation', { playerId: from, invitee: to }];
      const accept: Input = ['acceptInvite', { playerId: to, conversationId: `c:${world.saved.nextId}` }];
      const r = await bothFrom(world, meadow(start), [work, invite, accept]);
      expect(r.answers).toEqual(['done', 'done', 'done']);
      const at = (players: any[]) => workOf(players.find((p) => p.id === worker));
      // Work on the soil is ended by the engine's next tick, which the replay does not wait for.
      const engine = goesOnTalking(kind) ? r.engine.players : r.later(100).saved.players;
      expect([at(engine), at(r.replayed.players)]).toEqual(goesOnTalking(kind) ? [kind, kind] : [undefined, undefined]);
    }
  });

  test.each(WORK_KINDS.filter((kind) => !goesOnTalking(kind)))('%s ends as they accept, as before', (kind) => {
    const t = atWork({ kind });
    t.accept('p:4', t.worker);
    t.pass(1);
    expect([workOf(t.player(t.worker)), t.over()]).toEqual([undefined, ['talking']]);
  });
});
