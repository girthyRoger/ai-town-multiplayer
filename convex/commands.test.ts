// The engine and the player API agree on every declared command (town-gko.2): the same commands, from the
// same start, leave the same world whether the engine applies them (Game.handleInput) or the player API
// replays them while they are queued (carryState in convex/town.ts).
import { boughtToday } from './aiTown/buyers';
import { loadChapter, storedChapter } from './aiTown/chapter';
import { COMMANDS } from './aiTown/commands';
import { makeMap } from './aiTown/coinsTown.forTests';
import { Game } from './aiTown/game';
import { inputs } from './aiTown/inputs';
import { SerializedPlayer } from './aiTown/player';
import { World, SerializedWorld } from './aiTown/world';
import { carryState } from './town';
import { memoryDb } from './util/memoryDb.forTests';

type Input = [name: string, args: Record<string, unknown>];
type Start = { players?: Record<string, Partial<SerializedPlayer>>; world?: Partial<SerializedWorld> };

const item = (count: number, what: string) => ({ what, count, when: 'now' as const });
const THINGS = [
  { id: 'chest:1', kind: 'chest', cells: [[9, 4]] as Array<[number, number]> },
  { id: 'stand:1', kind: 'stand', cells: [[10, 4]] as Array<[number, number]> },
];
const talk = (...ids: string[]): SerializedWorld['conversations'][number] => ({
  id: 'c:50', creator: ids[0], created: 0, numMessages: 0, participants: ids.map((playerId) => ({ playerId, invited: 0, status: { kind: 'participating', started: 0 } })),
});

/** Rosa (p:1), Bo (p:2) and Cy (p:3) in a row by a chest and a stand, and a built-in character (p:9). */
function startWorld({ players = {}, world = {} }: Start): SerializedWorld {
  const ids = ['p:1', 'p:2', 'p:3', 'p:9'];
  const row = ids.map((id, i) => ({
    id, lastInput: 0, position: { x: 9 + i, y: 5 }, facing: { dx: 1, dy: 0 }, speed: 0,
    ...(id === 'p:9' ? {} : { human: `human ${id}`, energy: { value: 90 }, hunger: { value: 90 } }),
    ...players[id],
  }));
  // Saved once by the engine, so that both start from what is stored.
  return new World({ nextId: 100, conversations: [], agents: [], players: row, ...world }).serialize();
}

/** What the commands can change, and all else of the players: as the engine has it, and as the player API does. */
const seen = (w: Pick<SerializedWorld, 'bought' | 'clock' | 'chapter'>, players: Array<{ id: string }>, stores: Iterable<unknown>, offers: unknown[], stacks: Iterable<unknown>, things: Iterable<unknown>) =>
  // As JSON, since a field that is undefined is none in the database. The idle kick's time is the engine's own.
  JSON.parse(JSON.stringify({ players: players.map((p) => ({ ...p, lastInput: 0 })), stores: [...stores], offers, stacks: [...stacks], things: [...things], bought: boughtToday(w.bought, w.clock), chapter: loadChapter(w.chapter) }));

async function both(start: Start, queue: Input[]) {
  const saved = startWorld(start);
  const map = makeMap(THINGS);

  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const game = new Game(engine, 'world' as any, { world: structuredClone(saved), playerDescriptions: [], agentDescriptions: [], worldMap: map });
  const look = () => {
    const w = game.world.serialize();
    return seen(w, w.players, w.stores ?? [], w.offers ?? [], w.stacks ?? [], w.things ?? []);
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
  for (const [i, [name, args]] of queue.entries()) await db.insert('inputs', { engineId, number: 7 + i, name, args, _creationTime: 1000 });
  const world = await db.get(worldId);
  const carry = await carryState(db as any, engineId, world);
  const players = world.players.map((p: { id: string }) => carry.carrierOf(p.id));
  const replayed = seen({ bought: carry.bought, clock: world.clock, chapter: storedChapter(carry.chapterNow) }, players, carry.stores.values(), carry.offers, carry.stacks.values(), carry.states.values());
  return { before, answers, engine: look(), replayed };
}

const bread = (count: number, age = 60_000) => ({ kind: 'bread', count, age });
const GIVE = [item(3, 'bread')];
const WANT = [item(10, 'coins')];
const offerFrom = (from: string, to: string, more: object = {}) => ({ id: `from ${from}`, from, to, give: GIVE, want: WANT, at: 5, left: 50_000, ...more });
const sending = (playerId: string, to: string, more: object = {}): Input => ['offerTrade', { playerId, to, offer: 'new', give: GIVE, want: WANT, at: 9, ...more }];
const answering = (playerId: string, offer: string, what: string): Input => ['answerTrade', { playerId, offer, what, ...(what === 'accept' ? { done: true } : {}) }];
const ROSA_BO = { 'p:1': { carrying: bread(5), coins: 1 }, 'p:2': { coins: 12 } };
const ASLEEP = { sleep: { on: 'ground' as const, since: 0 } };

// For every declared command (the type checker asks for a new one here): from a start, what the engine answers.
type Case = [what: string, start: Start, input: Input, answer: string];
const CASES: Record<keyof typeof COMMANDS, Case[]> = {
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
    ['all of it', { players: { 'p:1': { carrying: bread(5) } } }, ['deposit', { playerId: 'p:1', store: 'chest' }], 'done'],
    ['some, onto older ones', { players: { 'p:1': { carrying: bread(5) } }, world: { stores: [{ store: 'chest', character: 'human p:1', items: [bread(1, 90_000)] }] } }, ['deposit', { playerId: 'p:1', store: 'chest', count: 2 }], 'done'],
    ['nothing carried', {}, ['deposit', { playerId: 'p:1', store: 'chest' }], "Can't deposit: empty"],
    ['another kind of store is in reach', { players: { 'p:1': { carrying: bread(5) } } }, ['deposit', { playerId: 'p:1', store: 'shed' }], "Can't deposit: noStore"],
    ['fainted', { players: { 'p:1': { carrying: bread(5), hunger: { value: 0, faintedFor: 1 } } } }, ['deposit', { playerId: 'p:1', store: 'chest' }], "Can't carry while fainted"],
  ],
  withdraw: [
    ['all of it', { world: { stores: [{ store: 'chest', character: 'human p:1', items: [bread(3)] }] } }, ['withdraw', { playerId: 'p:1', store: 'chest', kind: 'bread' }], 'done'],
    ['some, to what is carried', { players: { 'p:1': { carrying: bread(1, 90_000) } }, world: { stores: [{ store: 'chest', character: 'human p:1', items: [bread(3)] }] } }, ['withdraw', { playerId: 'p:1', store: 'chest', kind: 'bread', count: 2 }], 'done'],
    ["another's is not theirs", { world: { stores: [{ store: 'chest', character: 'human p:2', items: [bread(3)] }] } }, ['withdraw', { playerId: 'p:1', store: 'chest', kind: 'bread' }], "Can't withdraw: none"],
  ],
  offerTrade: [
    ['one more offer', { players: ROSA_BO, world: { offers: [offerFrom('p:3', 'p:2')] } }, sending('p:1', 'p:2'), 'done'],
    ['in a conversation', { players: ROSA_BO, world: { conversations: [talk('p:1', 'p:2')] } }, sending('p:1', 'p:2'), 'done'],
    ['in place of their own', { players: ROSA_BO, world: { offers: [offerFrom('p:1', 'p:3')] } }, sending('p:1', 'p:2'), 'done'],
    ['an offer back', { players: ROSA_BO, world: { offers: [offerFrom('p:2', 'p:1')] } }, sending('p:1', 'p:2'), 'done'],
    ['the other is asleep: it takes the place of the one before, and does not stand', { players: { ...ROSA_BO, 'p:2': ASLEEP }, world: { offers: [offerFrom('p:1', 'p:3')] } }, sending('p:1', 'p:2'), 'done'],
    ['what is given is not carried', { world: { offers: [offerFrom('p:1', 'p:3')] } }, sending('p:1', 'p:2'), 'done'],
    ['to a built-in character', { players: ROSA_BO, world: { offers: [offerFrom('p:1', 'p:3')] } }, sending('p:1', 'p:9'), 'Only CLI players trade'],
  ],
  answerTrade: [
    ['accepted', { players: ROSA_BO, world: { offers: [offerFrom('p:1', 'p:2'), offerFrom('p:3', 'p:2')] } }, answering('p:2', 'from p:1', 'accept'), 'done'],
    ['accepted, and it fails', { players: { 'p:1': { carrying: bread(5) } }, world: { offers: [offerFrom('p:1', 'p:2')] } }, answering('p:2', 'from p:1', 'accept'), 'done'],
    ['accepted, and the maker is asleep', { players: { ...ROSA_BO, 'p:1': { carrying: bread(5), ...ASLEEP } }, world: { offers: [offerFrom('p:1', 'p:2')] } }, answering('p:2', 'from p:1', 'accept'), 'done'],
    ['declined', { players: ROSA_BO, world: { offers: [offerFrom('p:1', 'p:2')] } }, answering('p:2', 'from p:1', 'decline'), 'done'],
    ['cancelled', { players: ROSA_BO, world: { offers: [offerFrom('p:1', 'p:2')] } }, answering('p:1', 'from p:1', 'cancel'), 'done'],
    ["another's to answer", { players: ROSA_BO, world: { offers: [offerFrom('p:1', 'p:2')] } }, answering('p:3', 'from p:1', 'accept'), 'No offer from p:1 to accept'],
    ['it has ended', { players: ROSA_BO }, answering('p:2', 'from p:1', 'accept'), 'No offer from p:1 to accept'],
  ],
  startChapter: [
    ['the first', { players: ROSA_BO }, ['startChapter', {}], 'done'],
    ['another, on what an earlier one left', { players: ROSA_BO, world: { chapter: { id: 5000, firstDay: -200, days: 168, ended: true } } }, ['startChapter', {}], 'done'],
    ['one is running: coins stay', { players: ROSA_BO, world: { chapter: { id: 5, firstDay: 1, days: 168 } } }, ['startChapter', {}], 'A chapter is running'],
  ],
  endChapter: [
    ['now: coins stay', { players: ROSA_BO, world: { chapter: { id: 5, firstDay: 1, days: 168 } } }, ['endChapter', {}], 'done'],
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
    const { before, answers, engine, replayed } = await both(start, [input]);
    expect(answers).toEqual([answer]);
    // One applied changes something, so that a replay that leaves it out can't pass.
    if (answer === 'done') expect(engine).not.toEqual(before);
    else expect(engine).toEqual(before);
    expect(replayed).toEqual(engine);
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

  test('queues of them, made up at random, each applied on what the ones before it leave', async () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const pick = <T,>(list: readonly T[]): T => list[random(list.length)];
    const KINDS = ['bread', 'wheat', 'flour'];
    const CLI = ['p:1', 'p:2', 'p:3'];
    const applied = new Set<string>();
    for (let round = 0; round < 400; round++) {
      const side = () => (random(3) ? [item(1 + random(3), pick([...KINDS, 'coins', 'coins']))] : []);
      const players = Object.fromEntries(
        CLI.map((id) => [id, { coins: random(6), ...(random(4) ? { carrying: { kind: pick(KINDS), count: 1 + random(5) } } : {}), ...(random(12) ? {} : ASLEEP), ...(random(8) ? {} : { position: { x: 15, y: 5 } }) }]),
      );
      const stores = CLI.map((id) => ({ store: 'chest', character: `human ${id}`, items: [{ kind: pick(KINDS), count: 1 + random(15) }] }));
      const queue = Array.from({ length: 12 }, (_, n): Input => {
        const playerId = pick(CLI);
        const count = random(2) ? { count: 1 + random(4) } : {};
        const make: Record<keyof typeof COMMANDS, () => object> = {
          sell: () => ({ kind: pick(KINDS), count: 1 + random(5) }),
          deposit: () => ({ store: 'chest', ...count }),
          withdraw: () => ({ store: 'chest', kind: pick(KINDS), ...count }),
          offerTrade: () => ({ to: pick(CLI.filter((id) => id !== playerId)), offer: `offer ${n}`, give: side(), want: side(), at: n }),
          answerTrade: () => ({ offer: `offer ${n - 1 - random(3)}`, what: pick(['accept', 'accept', 'decline', 'cancel']) }),
          startChapter: () => ({}),
          endChapter: () => ({}),
        };
        // A host's now and then, so that coins are there to trade with.
        const hosts = ['startChapter', 'endChapter'] as const;
        const name = random(10) ? pick((Object.keys(make) as Array<keyof typeof make>).filter((k) => !hosts.some((h) => h === k))) : pick(hosts);
        return [name, { playerId, ...make[name]() }];
      });
      const { answers, engine, replayed } = await both({ players, world: { stores } }, queue);
      expect({ queue, ...replayed }).toEqual({ queue, ...engine });
      queue.forEach(([name], i) => answers[i] === 'done' && applied.add(name));
    }
    expect([...applied].sort()).toEqual(Object.keys(COMMANDS).sort());
  });
});
