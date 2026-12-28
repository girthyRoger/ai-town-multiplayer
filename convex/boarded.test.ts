// The public house of a new town is boarded up, and nobody can go in until 30 wood are nailed to it, by anyone, in any number of
// visits; then it is open for good. Whatever stands inside says so to whoever looks for it, with how much is still wanted.
import { buy, collect, cook, deposit, door, draughts, gut, join, leaveWorld, listen, look, move, moveTo, put, read, repair, sit, stock, store, trade, want, withdraw } from './town';
import { boardUp } from './testing';
import { PIECE_MS } from './aiTown/building';
import { RELEASED_CONTRACT } from './aiTown/busySpot.forTests';
import { TOWN_EDITION } from './aiTown/edition';
import { Game } from './aiTown/game';
import { groundOf } from './aiTown/mapRefresh';
import { BOARDS_WOOD, boardedState } from './aiTown/publicHouse';
import { wearByMaking } from './aiTown/upkeep';
import { SERVED_CONTRACTS } from './contract';
import { createDefaultWorld } from './defaultWorld';
import { defaultWorldMap } from './map';
import { memoryDb } from './util/memoryDb.forTests';
import { hashSecret } from './util/signIn';

const [NEW] = SERVED_CONTRACTS;
const OLD = RELEASED_CONTRACT;
const STOVE = 'stove:public-house:1';
const AT_DOOR = { x: 31, y: 24 };
const says = (wanted: number) => `The public house is boarded up. Anyone can mend it with wood: 30 in all, ${wanted} still wanted. By its door, town repair works in the wood you carry.`;
const saysOld = (wanted: number) => `The public house is boarded up. Anyone can mend it with wood: 30 in all, ${wanted} still wanted. That needs a newer town CLI. Update the town CLI.`;
const OPEN = 'The public house is mended: its boards are gone, and it is open to everyone, for good. Go in by its door.';
const wood = (count: number) => ({ carrying: { kind: 'wood', count } });

/** The new town's map, with Ada, Bo and Cy in front of the public house, and Di out of sight of it. `things`: the states of things, a new town's unless given. */
async function town({ things = [boardedState()] as object[], as = {} as Record<string, object> } = {}) {
  const { db, rows } = memoryDb();
  const engineId = await db.insert('engines', { running: true, generationNumber: 0, currentTime: Date.now() });
  const worldId = await db.insert('worlds', { nextId: 100, players: [], conversations: [], agents: [], things });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: Date.now(), status: 'running', edition: TOWN_EDITION });
  await db.insert('maps', { worldId, ...defaultWorldMap() });
  const spots: Record<string, object> = { Ada: AT_DOOR, Bo: { x: 30, y: 24 }, Cy: { x: 32, y: 24 }, Di: { x: 60, y: 44 } };
  const players: any[] = [];
  for (const [i, [name, position]] of Object.entries(spots).entries()) {
    const human = await db.insert('characters', { owner: 'sam@example.com', name, character: 'f1', description: '', contract: NEW, coins: 50, timeInTown: 1 });
    await db.insert('sessions', { characterId: human, accessHash: await hashSecret(`tat_${name}`), accessExpires: 8.64e15, refreshHash: `unused-${name}`, refreshExpires: 8.64e15 });
    const id = `p:${i + 1}`;
    // Nobody is taken out for having been still.
    players.push({ id, human, lastInput: Date.now() + 1e12, position, facing: { dx: 0, dy: -1 }, speed: 0, hunger: { value: 100, level: 0 }, coins: 50, knowsDebts: true, knowsTakings: true, ...as[name] });
    await db.insert('playerDescriptions', { worldId, playerId: id, name, description: '', character: 'f1' });
  }
  await db.patch(worldId, { players });
  const ctx = { db, scheduler: { runAfter: async () => null } };
  const on = (name: string, fn: any, args: object = {}, contract: string = NEW): Promise<any> => fn._handler(ctx, { token: `tat_${name}`, contract, ...args });
  const refused = (name: string, fn: any, args: object = {}, contract: string = NEW) => on(name, fn, args, contract).then(() => 'done', (e: any) => e.data ?? String(e));
  let now = Date.now();
  /** The engine takes in what was sent, and `ms` of game time pass. */
  const run = async (ms = 0) => {
    const { engine, gameState } = await Game.load(db as any, worldId, 0);
    const game = new Game(engine, worldId, gameState);
    const failed: string[] = [];
    for (const input of rows('inputs').filter((i) => i.number > (engine.processedInputNumber ?? -1))) {
      try {
        game.handleInput(now, input.name, input.args);
      } catch (e: any) {
        failed.push(e.message);
      }
    }
    for (let t = 0; t <= ms; t += 1000) game.tick((now += 1000));
    await Game.saveDiff({ db } as any, worldId, game.takeDiff());
    await db.patch(engineId, { currentTime: now, processedInputNumber: Math.max(-1, ...rows('inputs').map((i) => i.number)) });
    return failed;
  };
  const world = () => db.get(worldId) as Promise<any>;
  const player = async (name: string) => (await world()).players.find((p: any) => rows('characters').find((c) => c.name === name)!._id === p.human);
  const patch = async (name: string, fields: object) => {
    const { id } = await player(name);
    await db.patch(worldId, { players: (await world()).players.map((p: any) => (p.id === id ? { ...p, ...fields } : p)) });
  };
  const give = async (name: string, count: number, args: object = {}) => {
    await patch(name, wood(count));
    const reply = await on(name, repair, args);
    await run(count * PIECE_MS + 2000);
    return reply;
  };
  /** What they were told since they last asked. */
  const heard = async (name: string, contract: string = NEW) => (await on(name, listen, { listener: 'test', follow: false, observe: true }, contract)).events as any[];
  const wanted = async () => /(\d+) still wanted/.exec((await on('Ada', look)).things.find((t: any) => t.id === 'public-house')?.text ?? '')?.[1];
  return { db, rows, worldId, on, refused, run, world, player, patch, give, heard, wanted };
}

test('a new town starts with it boarded up, and with nothing in it worn', async () => {
  const { db } = memoryDb();
  const { worldStatus } = await createDefaultWorld({ db, scheduler: { runAfter: async () => null } } as any);
  expect((await db.get(worldStatus.worldId)).things).toEqual([{ id: 'public-house', wear: 100 }]);
});

describe('boarded up', () => {
  test('nobody goes in: the door is refused, with how it is mended, and so is one that was sent before', async () => {
    const t = await town();
    expect(await t.refused('Ada', door)).toBe(says(30));
    const { id } = await t.player('Ada');
    await t.db.insert('inputs', { engineId: (await t.db.query('worldStatus').collect())[0].engineId, number: 0, name: 'useDoor', args: { playerId: id }, received: Date.now() });
    expect(await t.run()).toEqual(['The public house is boarded up']);
    expect((await t.player('Ada')).inside).toBeUndefined();
  });

  test('look has it in one line, with what it still wants, and no door; look at it says the same, and to walk to it is to walk to its door', async () => {
    const t = await town({ as: { Ada: wood(3), Bo: { position: { x: 31, y: 27 } } } });
    const { things, places } = await t.on('Ada', look);
    expect(things.find((x: any) => x.id === 'public-house')).toMatchObject({ kind: 'public house', text: says(30), inReach: true, actions: ['repair'] });
    expect(things.find((x: any) => x.id === 'public-house').wear).toBeUndefined();
    expect(things.some((x: any) => x.kind === 'door')).toBe(false);
    const place = places.find((p: any) => p.id === 'public-house');
    expect(place.description).toBe('Boarded up: nobody can go in until it is mended with wood.');
    // By that a CLI tells it once, as the thing.
    expect(place.where).toBe(things.find((x: any) => x.id === 'public-house').where);
    const { about } = await t.on('Ada', look, { about: 'public house' });
    expect(about).toMatchObject({ name: 'the public house', text: `Boarded up: nobody can go in until it is mended with wood. ${says(30)}` });
    expect(await t.on('Bo', moveTo, { target: 'public house' })).toMatchObject({ destination: { y: AT_DOOR.y }, already: false });
  });

  const goods = [{ what: 'wheat', count: 1 }];
  test.each<[string, any, object?, object?]>([
    ['the stove, to cook', cook, { food: 'pumpkin soup' }],
    ['the stove, to put wood in', put, { kind: 'stove' }, wood(2)],
    ['the store', store],
    ['the store, to put goods in', deposit, {}, wood(2)],
    ['the store, to take them out', withdraw, { kind: 'wheat' }],
    ['the bookshelf, to buy', buy, { what: 'building', book: undefined }],
    ['the bookshelf, to read', read, { book: 'building' }],
    ['the map of the town', read, { book: 'map' }],
    ['the counter, to buy', buy, { what: 'plank' }],
    ['the counter, to sell', stock, { count: 1, price: 2 }, wood(2)],
    ['the counter, to ask for goods', want, { count: 1, what: 'plank', price: 2 }],
    ['a chair at the draughts table', sit],
    ['a game of draughts', draughts, { what: 'ask', name: 'Bo' }],
    ['the way to the stove', moveTo, { target: 'stove' }],
    ['the way to the chest', moveTo, { target: 'chest' }],
    ['the way to a door', moveTo, { target: 'door' }],
    ['a look at the stove', look, { about: 'stove' }],
    ['a look at the bookshelf', look, { about: 'bookshelf' }],
    ['a cell of its room', move, { x: 79, y: 5 }],
    ['repair with no wood', repair],
    ['repair with other goods', repair, {}, { carrying: { kind: 'wheat', count: 3 } }],
  ])('%s: whoever looks for it is told so, and sent nowhere', async (_, fn, args = {}, has = {}) => {
    const t = await town({ as: { Ada: has } });
    const why = await t.refused('Ada', fn, args);
    expect(why).toContain(says(30));
    expect(why.split('boarded up')).toHaveLength(2);
    expect(why).not.toMatch(/at the bookshelf|Nearest|further|town move door, then/i);
  });

  test('and from out of sight of it, the same', async () => {
    const t = await town();
    for (const [fn, args] of [[store], [repair], [door], [cook, { food: 'pumpkin soup' }], [read, { book: 'map' }]] as Array<[any, object?]>) expect(await t.refused('Di', fn, args)).toContain(says(30));
  });

  test('an older CLI, which has no command to repair, is refused with the same, and that a newer one can', async () => {
    const t = await town({ as: { Ada: wood(3) } });
    expect(await t.refused('Ada', door, {}, OLD)).toBe(saysOld(30));
    expect(await t.refused('Ada', store, {}, OLD)).toBe(`There's no store within reach, and none in view. ${saysOld(30)}`);
    expect(await t.refused('Ada', repair, {}, OLD)).toBe('Repairing needs a newer town CLI. Update the town CLI.');
    const { things, places } = await t.on('Ada', look, {}, OLD);
    expect(things.filter((x: any) => x.kind === 'public house' || x.kind === 'door')).toEqual([]);
    expect(places.find((p: any) => p.id === 'public-house').description).toMatch(/^Boarded up/);
  });

  test('whoever is sent to a book is told that it is behind the boards, at once and later, and a copy one has is told of as ever', async () => {
    const knife = { belt: [{ kind: 'copper knife', count: 1 }], carrying: undefined };
    const t = await town({ as: { Ada: knife, Bo: knife } });
    const { human } = await t.player('Bo');
    await t.db.patch(human, { books: ['fishing'] });
    await t.patch('Bo', { books: ['fishing'] });
    const told = `You're not carrying any raw fish. The book "Still Waters: An Angler's Notes" (fishing) tells what to make gutted fish of, at the bookshelf in the public house, once it is open: it is boarded up, and 30 wood mend it.`;
    expect(await t.refused('Ada', gut)).toBe(told);
    expect(await t.refused('Bo', gut)).toMatch(/^You're not carrying any raw fish\. Your copy of .*: it is read at the bookshelf in the public house\.$/);
    // Refused after all, by the engine.
    await t.patch('Ada', { carrying: { kind: 'raw fish', count: 1 } });
    await t.on('Ada', gut);
    await t.patch('Ada', { carrying: undefined });
    await t.run();
    expect((await t.heard('Ada')).find((e) => e.kind === 'notDone')?.text).toContain(told);
    const open = await town({ things: [], as: { Ada: knife } });
    expect(await open.refused('Ada', gut)).toMatch(/\(fishing\), at the bookshelf in the public house, tells what to make gutted fish of\.$/);
  });

  test("a trade puts nothing into the town's chest, and takes nothing out of it", async () => {
    // Bo's arms are full of wood, and would have the wheat put into the store.
    const offer = { what: 'offer', name: 'Bo', give: goods, want: [{ what: 'coins', count: 1 }] };
    const full = { Ada: { carrying: { kind: 'wheat', count: 1 } }, Bo: wood(5) };
    const t = await town({ as: full });
    await t.on('Ada', trade, offer);
    await t.run();
    expect(await t.on('Bo', trade, { what: 'accept', name: 'Ada' })).toMatchObject({ did: 'over', how: 'failed', text: expect.stringContaining('you have no room for 1 wheat') });
    const open = await town({ as: full, things: [] });
    await open.on('Ada', trade, offer);
    await open.run();
    expect(await open.on('Bo', trade, { what: 'accept', name: 'Ada' })).not.toMatchObject({ how: 'failed' });
  });

  test('the board says so first, and how to eat and earn without what is inside, until it is mended', async () => {
    const by = { position: { x: 28, y: 26 } };
    const t = await town({ things: [{ id: 'public-house', wear: 40 }], as: { Ada: by } });
    const [first] = (await t.on('Ada', read)).sections;
    expect(first).toMatchObject({ kind: 'boarded', text: `From the town: ${says(12)}` });
    const all = first.lines.join('\n');
    for (const told of [/Berries grow on bushes.*\(\d+, \d+\)/, /fishing spots, with no tool: \(38, 37\), \(21, 14\), \(28, 14\), \(22, 24\)\. Raw fish is cooked at a campfire, which anyone can build of 3 wood/, /the stand buys what you bring: \(\d+, \d+\)/, /cut from any tree/]) expect(all).toMatch(told);
    expect((await t.on('Ada', read, {}, OLD)).sections[0]).toMatchObject({ kind: 'boarded', text: `From the town: ${saysOld(12)}` });
    const open = await town({ things: [], as: { Ada: by } });
    expect((await open.on('Ada', read)).sections.some((s: any) => s.kind === 'boarded')).toBe(false);
  });
});

describe('mending it', () => {
  test('three give their wood in parts, with bare hands; those who see it are told what is still wanted; the 31st is not taken', async () => {
    const t = await town();
    expect(await t.give('Ada', 6)).toMatchObject({ did: 'repairing', kind: 'public house', text: 'You begin to repair the public house.' });
    expect((await t.heard('Ada')).find((e) => e.kind === 'worked')).toMatchObject({ count: 6, text: 'You nailed 6 wood to the public house: 24 still wanted. You carry no more wood.' });
    const seen = await t.heard('Bo');
    expect(seen.filter((e) => e.kind === 'woodGiven')).toMatchObject([{ with: { name: 'Ada' }, count: 6, wanted: 24, text: 'Ada nails 6 wood to the public house: 24 still wanted.' }]);
    expect((await t.heard('Di')).some((e) => e.kind === 'woodGiven')).toBe(false);
    expect([await t.wanted(), await t.refused('Bo', door)]).toEqual(['24', says(24)]);
    await t.give('Bo', 14, { count: 12 });
    expect([await t.wanted(), (await t.player('Bo')).carrying]).toEqual(['12', { kind: 'wood', count: 2 }]);
    await t.give('Cy', 13);
    // One is left over, and nobody can give more.
    expect((await t.player('Cy')).carrying).toEqual({ kind: 'wood', count: 1 });
    expect((await t.world()).things ?? []).toEqual([]);
    expect((await t.heard('Cy')).filter((e) => ['worked', 'opened'].includes(e.kind))).toMatchObject([{ kind: 'worked', reason: 'done', count: 12, text: 'You nailed 12 wood to the public house: it is mended, and open to everyone.' }]);
    expect(await t.refused('Cy', repair)).toBe("There's nothing within reach that can be repaired.");
  });

  test('any number of pieces one by one come to 30, and no more', async () => {
    const t = await town();
    for (let n = 1; n <= BOARDS_WOOD; n++) {
      expect(await t.wanted()).toBe(String(BOARDS_WOOD - n + 1));
      await t.give(['Ada', 'Bo', 'Cy'][n % 3], 1);
    }
    expect(await t.wanted()).toBeUndefined();
  });

  test('two at once both give, and as the last piece is in both are done', async () => {
    const t = await town({ things: [{ id: 'public-house', wear: 10 }], as: { Ada: wood(5), Bo: wood(5) } });
    await t.on('Ada', repair);
    await t.on('Bo', repair);
    await t.run(3 * PIECE_MS);
    const [ada, bo] = [await t.player('Ada'), await t.player('Bo')];
    expect([ada.carrying.count + bo.carrying.count, ada.crafting, bo.crafting]).toEqual([7, undefined, undefined]);
    for (const name of ['Ada', 'Bo']) expect((await t.heard(name)).find((e) => e.kind === 'worked')).toMatchObject({ reason: 'done', text: expect.stringMatching(/: it is mended, and open to everyone\.$/) });
  });

  test('the opening is told to everyone in the town, wherever, and wakes one who waits; then anyone goes in', async () => {
    const t = await town({ things: [{ id: 'public-house', wear: 10 }], as: { Di: { commitment: { kind: 'wait', since: Date.now(), until: Date.now() + 1e9, condition: { kind: 'while' } } } } });
    await t.heard('Di');
    await t.give('Ada', 3);
    expect((await t.heard('Di')).filter((e) => e.kind === 'opened')).toMatchObject([{ text: OPEN, wakes: true }]);
    expect((await t.on('Ada', look)).places.find((p: any) => p.id === 'public-house').description).toBe('A house with a chimney, open to everyone.');
    expect(await t.on('Ada', door)).toEqual({ way: 'in', place: 'the public house' });
    await t.run();
    expect((await t.player('Ada')).inside).toBe('public-house');
    expect(t.rows('playerEvents').length).toBeGreaterThan(0);
  });

  test('whoever left while it was boarded up is told as they come back: once, and not while it still is', async () => {
    const t = await town({ things: [{ id: 'public-house', wear: 10 }] });
    const told = new Set<number>();
    const back = async () => {
      await t.on('Di', join, {});
      await t.run();
      // One that is not marked as heard is told again, by its number.
      const news = (await t.heard('Di')).filter((e) => e.kind === 'opened' && !told.has(e.seq));
      for (const { seq } of news) told.add(seq);
      return news.map((e) => e.text);
    };
    const away = async () => {
      await t.on('Di', leaveWorld);
      await t.run();
    };
    await away();
    expect((await t.world()).kept).toMatchObject([{ news: [{ news: 'opened' }] }]);
    expect(await back()).toEqual([]);
    expect((await t.world()).kept ?? []).toEqual([]);
    await away();
    await t.give('Ada', 3);
    expect(await back()).toEqual([OPEN]);
    await away();
    expect(await back()).toEqual([]);
  });
});

describe('once it is open', () => {
  test('a worn-out stove stops the stove alone: the door, the chest, the books, the counter, the map and the chairs work, and the house is whole', async () => {
    const inside = (x: number, y: number) => ({ inside: 'public-house', position: { x, y } });
    const things: any[] = [{ id: STOVE, wear: 100, burnsFor: 1e7, water: 2, holds: [{ kind: 'pumpkin', count: 2 }] }];
    const map = defaultWorldMap();
    const by = (kind: string) => {
      const { cells } = map.things!.find((t) => t.kind === kind && t.area === 'public-house')!;
      const isFree = groundOf(map, 'public-house');
      const [x, y] = cells.flatMap(([cx, cy]) => [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [cx + dx, cy + dy]))).find(([cx, cy]) => isFree(cx, cy))!;
      return inside(x, y);
    };
    const t = await town({ things });
    const at = async (kind: string, fn: any, args: object = {}, has: object = {}) => {
      await t.patch('Ada', { carrying: undefined, ...by(kind), ...has });
      return t.refused('Ada', fn, args);
    };
    expect(await at('stove', cook, { food: 'pumpkin soup' })).toBe('This stove is worn out: it wants repair.');
    expect(await at('chest', store)).toBe('done');
    expect(await at('bookshelf', buy, { what: 'building' })).toBe('done');
    expect(await at('counter', stock, { count: 1, price: 2 }, wood(1))).toBe('done');
    expect(await at('town map', read, { book: 'map' })).toBe('done');
    expect(await at('draughts table', sit)).toBe('done');
    expect(await t.on('Bo', door)).toMatchObject({ way: 'in' });
    expect((await t.on('Cy', look)).things.some((x: any) => x.id === 'public-house')).toBe(false);
    // And the stove is mended as ever.
    await t.patch('Ada', by('stove'));
    await t.give('Ada', 10);
    expect((await t.heard('Ada')).find((e) => e.kind === 'worked')).toMatchObject({ text: 'You worked 10 pieces into the stove: it is as good as new.' });
  });

  test('the stove wears with use, and the house never does', () => {
    const states = new Map<string, any>();
    const stove = defaultWorldMap().things!.find((t) => t.id === STOVE)!;
    expect(stove.area).toBe('public-house');
    for (let n = 0; n < 1000; n++) wearByMaking(states, stove);
    expect([...states.values()]).toEqual([{ id: STOVE, wear: 100 }]);
  });
});

describe('a host boards up the house of a running town', () => {
  const asked = (t: Awaited<ReturnType<typeof town>>) => (boardUp as any)._handler({ db: t.db }, {});
  test('and it is as in a new town, with the stove as worn as it was, until it is mended', async () => {
    const t = await town({ things: [{ id: STOVE, wear: 50 }] });
    expect(await t.on('Bo', door)).toMatchObject({ way: 'in' });
    await t.db.patch((await t.db.query('worldStatus').collect())[0].engineId, { processedInputNumber: 0 });
    expect(await asked(t)).toEqual({ status: 'queued' });
    expect(await t.run()).toEqual([]);
    expect((await t.world()).things).toEqual([{ id: STOVE, wear: 50 }, { id: 'public-house', wear: 100 }]);
    expect(await t.refused('Ada', door)).toBe(says(30));
    await expect(asked(t)).rejects.toThrow('The public house is boarded up already: 30 wood still wanted');
  });

  test('not while anyone is inside, by name; nor if they went in since', async () => {
    const t = await town({ things: [], as: { Bo: { inside: 'public-house', position: { x: 79, y: 5 } } } });
    await expect(asked(t)).rejects.toThrow('Still in the public house: Bo. Have them come out first (town door), and run this again');
    const later = await town({ things: [] });
    await later.on('Ada', door);
    await asked(later);
    expect(await later.run()).toEqual(['Still in the public house: Ada. Have them come out first (town door), and run this again']);
    expect((await later.world()).things ?? []).toEqual([]);
  });
});
