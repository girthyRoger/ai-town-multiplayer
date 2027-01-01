import { jest } from '@jest/globals';
import { lift, layDown, pick, accept, bake, buy, character, chop, cook, collect, deposit, pay, draughts, drop, eat, equip, fish, grab, harvest, invite, join, joinIn, leaveConversation, leaveWorld, listen, log, look, make, mill, move, moveTo, plant, put, read, rent, say, sell, sellOrRefuse, sit, sleep, stop, store, till, trade, unequip, wait, water, welcome, withdraw } from './town';
import { Game, saveWorld } from './aiTown/game';
import { COMMANDS } from './aiTown/commands';
import { loadInputs } from './engine/queries';
import { hostDo } from './auth';
import { listTrades } from './messages';
import { announceWinter, callOffWinter, letBack, setCondition, setHunger, placeBoard, writeBoard, startDay, placeChest, setStore, endChapter, setChapterDay, startChapter, deletePage, placeStack, placeStand, place, placeFishingSpot, clearFeelings, setBought, setCoins, setContents, setFeeling, setStandard, setSoil, setTree, startOver, startedOver } from './testing';
import { conditionAt } from './aiTown/body';
import { CHOP_MS } from './aiTown/chopping';
import { DAY_MS } from './aiTown/clock';
import { keptItems, loadKept, tickKept } from './aiTown/kept';
import { CROPS, Plot, plotOf, sow, water as watered } from './aiTown/soil';
import { plotIn } from './aiTown/soil.forTests';
import { blocksOf } from './aiTown/soilBlocks';
import { appendEvents, makeEvent } from './aiTown/eventLog';
import { scorer } from './aiTown/salience';
import { invitesWake } from './aiTown/commitment';
import { BODY_CONTRACT, POSTS_CONTRACT, PRACTICE_CONTRACT, COINS_CONTRACT, DEALS_CONTRACT, DRAUGHTS_CONTRACT, DREAM_CONTRACT, FARMING_CONTRACT, FEELINGS_CONTRACT, FISHING_CONTRACT, FOODS_CONTRACT, FEWER_REQUESTS_CONTRACT, HOMES_CONTRACT, MOOD_CONTRACT, REST_CONTRACT, SERVED_CONTRACTS, WOOD_CONTRACT, FIRE_CONTRACT, HEALTH_CONTRACT, ECONOMY_CONTRACT, WORK_SPEED_CONTRACT, FIELDS_CONTRACT, GROUND_CONTRACT, SMITHY_CONTRACT, TOOLS_CONTRACT, TITLES_CONTRACT, USED_TO_CONTRACT } from './contract';
import { BOOKS, keptAs } from './aiTown/books';
import { TILE_CLASS } from '../data/tileClasses';
import { market, placedNow, previousConversation, worldState } from './world';
import { hashSecret } from './util/signIn';
import { readyOven } from './aiTown/oven.forTests';
import { storeHolds } from './aiTown/stores';
import { feesPaid } from './aiTown/coinsTown.forTests';
import { memoryDb } from './util/memoryDb.forTests';
import { TOWN_EDITION } from './aiTown/edition';
import { characterDay } from './playtestDays';
import { netWorth, report } from './playtestReport';
import init from './init';
import { defaultWorldMap, queueRefresh } from './map';

// The tests below check what an older CLI (contract 0.3) is told, exactly as before epic town-a4x;
// `epic` is the epic's contract (bands, commitment, perception, wakes).
const contract = '0.3.0';
const epic = SERVED_CONTRACTS[0];

// `town join` against an in-memory database. Joins are inputs for the engine; `engineStep` stands
// in for the engine taking them in (each pending join becomes a player in the world; a leave is
// saved as the engine saves it).
async function town(agentLooks: string[]) {
  const { db, rows } = memoryDb();
  const engineId = await db.insert('engines', { running: true, generationNumber: 0 });
  const worldId = await db.insert('worlds', { nextId: 100, players: [], conversations: [], agents: [] });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: Date.now(), status: 'running', edition: TOWN_EDITION });
  const addPlayer = async (name: string, character: string, human?: string, hunger?: object, description = '', social?: object) => {
    const world = await db.get(worldId);
    const id = `p:${world.nextId}`;
    const player = { id, human, ...(human ? { hunger: hunger ?? { value: 100 } } : {}), ...(human && social ? { social } : {}), lastInput: 0, position: { x: 1, y: 1 }, facing: { dx: 1, dy: 0 }, speed: 0 };
    await db.patch(worldId, { nextId: world.nextId + 1, players: [...world.players, player] });
    await db.insert('playerDescriptions', { worldId, playerId: id, name, description, character });
  };
  for (const [i, look] of agentLooks.entries()) await addPlayer(`Agent ${i}`, look);
  const engineStep = async () => {
    const engine = await db.get(engineId);
    const pending = rows('inputs').filter((i) => i.number > (engine.processedInputNumber ?? -1));
    for (const input of pending) {
      if (input.name === 'join') await addPlayer(input.args.name, input.args.character, input.args.tokenIdentifier, input.args.hunger, input.args.description, input.args.social);
      if (input.name === 'leave') {
        const world = await db.get(worldId);
        const players = world.players.filter((p: any) => p.id !== input.args.playerId);
        await Game.saveDiff({ db } as any, worldId, { world: { ...world, players }, agentOperations: [], endedConversations: [] } as any);
      }
    }
    await db.patch(engineId, { processedInputNumber: Math.max(-1, ...rows('inputs').map((i) => i.number)) });
  };
  // Joins as a new, signed-in character with no saved look and returns the look given.
  const joinAs = async (name: string, args: { character?: string } = {}, saved: object = {}) => {
    const token = `tat_${name}`;
    const characterId = await db.insert('characters', { owner: 'sam@example.com', name, ...saved });
    await db.insert('sessions', {
      characterId,
      accessHash: await hashSecret(token),
      // Far ahead: some tests move the clock on by hours.
      accessExpires: 8.64e15,
      refreshHash: `unused-${name}`,
      refreshExpires: 8.64e15,
    });
    await (join as any)._handler({ db }, { token, contract, ...args });
    return (await db.get(characterId)).character as string;
  };
  // A player command as `name` (who joined with joinAs).
  // `sell` is an action, which runs its one mutation.
  const ctx = { db, runMutation: (_ref: unknown, args: object) => (sellOrRefuse as any)._handler({ db }, args) };
  const as = (name: string, fn: any, args: object = {}) => fn._handler(ctx, { token: `tat_${name}`, contract, ...args });
  const patchPlayer = async (name: string, fields: object) => {
    const world = await db.get(worldId);
    // Those they had in earlier visits are kept too.
    const ids = rows('playerDescriptions').filter((d) => d.name === name).map((d) => d.playerId);
    await db.patch(worldId, { players: world.players.map((p: any) => (ids.includes(p.id) ? { ...p, ...fields } : p)) });
  };
  const idOf = (name: string) => rows('playerDescriptions').find((d) => d.name === name).playerId as string;
  /** The town's soil, that of someone in the tests being that character's. */
  const layOut = async (soil: Plot[]) => {
    const theirs = soil.map((p) => (p.owner ? { ...p, owner: { ...p.owner, character: rows('characters').find((c) => c.name === p.owner!.name)._id } } : p));
    for (const { _id } of rows('soilBlocks')) await db.delete(_id);
    for (const row of blocksOf(theirs, (await db.get(worldId)).clock?.time ?? 0)) await db.insert('soilBlocks', { worldId, ...row });
  };
  // The engine itself taking in the inputs sent since its last step, and saving, as it does.
  const engineRun = async () => {
    const { engine, gameState } = await Game.load(db as any, worldId, (await db.get(engineId)).generationNumber);
    const game = new Game(engine, worldId, gameState);
    const now = Date.now();
    for (const input of rows('inputs').filter((i) => i.number > (engine.processedInputNumber ?? -1))) {
      try {
        game.handleInput(now, input.name, input.args);
      } catch (e) {
        console.log(`Input ${input.name} failed: ${(e as Error).message}`);
      }
    }
    game.tick(now);
    await Game.saveDiff({ db } as any, worldId, game.takeDiff());
    await db.patch(engineId, { processedInputNumber: Math.max(-1, ...rows('inputs').map((i) => i.number)) });
  };
  // What `name` is told since they last listened (kind, who, and why), then delivered.
  const told = async (name: string) => {
    const r = await as(name, listen, { listener: 'test', follow: false });
    await as(name, listen, { listener: 'test', follow: false, done: true, after: r.upTo, afterWorld: r.worldId });
    return r.events
      .filter((e: any) => e.kind !== 'inView' && e.kind !== 'outOfView')
      .map((e: any) => [e.kind, e.with?.name, e.reason, e.by].filter(Boolean).join(' '));
  };
  return { db, rows, worldId, joinAs, engineStep, engineRun, as, patchPlayer, idOf, told, layOut };
}

describe('join: a player with no look of their own gets the least-worn one', () => {
  test('all 8 looks appear before any repeats, counting joins the engine has not taken in yet', async () => {
    const { joinAs, engineStep } = await town(['f1', 'f2']);
    const given = [];
    // Two quick joins, then the engine catches up, and so on: 6 players for the 6 looks no agent wears.
    for (let i = 0; i < 6; i++) {
      given.push(await joinAs(`player${i}`));
      if (i % 2 === 1) await engineStep();
    }
    expect(given.sort()).toEqual(['f3', 'f4', 'f5', 'f6', 'f7', 'f8']);
  });
});

describe('starting over (town-4rn.18)', () => {
  test('refused while a CLI player is in the town; then the first morning again, nothing remembered, and characters keep their names and sign-ins', async () => {
    const { db, rows, worldId, joinAs, engineStep, engineRun, as } = await town(['f1']);
    const scheduler = { runAfter: async (_ms: number, _fn: unknown, args: any) => void (await (deletePage as any)._handler({ db, scheduler }, args)) };
    const over = () => (startOver as any)._handler({ db, scheduler }, { confirm: 'forget everything' });
    const state = () => (startedOver as any)._handler({ db }, {});
    await db.insert('maps', { worldId, width: 20, height: 20, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [], objectTiles: [], animatedSprites: [], places: [], things: [] });
    await joinAs('Tess', { character: 'f3' });
    await engineStep();
    const tess = rows('characters')[0]._id;
    const memory = await db.insert('playerMemories', { player: tess, text: 'The copse has berries.', importance: 'minor', keptAt: 0, keptClock: 0, people: [] });
    await db.insert('playerMemoryCues', { player: tess, kind: 'place', key: 'copse', memory });
    await db.insert('familiarity', { player: tess, key: 'theo', reasons: [] });
    await db.insert('playerEvents', { worldId, player: tess, playerId: 'p:9', seq: 7, event: 'e' });
    await db.patch(worldId, { clock: { time: 200 * 60_000 } });

    await expect(over()).rejects.toThrow('1 CLI player(s) are still in the town');
    expect(rows('playerMemories')).toHaveLength(1);

    await as('Tess', leaveWorld);
    await engineStep();
    await db.patch(tess, { hunger: { value: 10, level: 2 }, energy: { value: 30, level: 1 }, timeInTown: 9_000_000, startedAt: 5, coins: 40 });
    expect(await over()).toEqual({ status: 'queued', characters: 1 });
    await engineRun();
    expect(await state()).toMatchObject({ done: true, left: [], time: { phase: 'morning', day: 1 } });
    const after = await db.get(tess);
    expect(after).toMatchObject({ name: 'Tess', character: 'f3', owner: 'sam@example.com' });
    expect([after.hunger, after.energy, after.timeInTown, after.coins]).toEqual([undefined, undefined, undefined, undefined]);
    expect(after.startedAt).toBeGreaterThan(5);
    expect(rows('sessions')).toHaveLength(1);
  });
});

describe('hunger (town-3xm.1)', () => {
  test('character shows my own character and hunger, kept from when I left; look shows only that someone in view has fainted', async () => {
    let clock = 1_000_000;
    const now = jest.spyOn(Date, 'now').mockImplementation(() => clock);
    const { rows, joinAs, engineStep, as, patchPlayer } = await town(['f1']);
    // Tess left the town hungry: she comes back as she left.
    await joinAs('Tess', {}, { hunger: { value: 40.2 } });
    await joinAs('Theo');
    await engineStep();
    clock += 60_000;
    const tess = { name: 'Tess', startedAt: 1_000_000, description: 'Tess is a player', timeInTown: 60_000, inWorld: true, hunger: { value: 41, state: 'hungry' } };
    expect(await as('Tess', character)).toEqual(tess);
    expect(await as('Theo', character)).toMatchObject({ hunger: { value: 100, state: 'fine' } });
    // Time in the town adds up over visits; time out of it doesn't count.
    await as('Tess', leaveWorld);
    await engineStep();
    clock += 5_000;
    expect(await as('Tess', character)).toEqual({ ...tess, inWorld: false });
    await as('Tess', join);
    await engineStep();
    clock += 10_000;
    expect(await as('Tess', character)).toEqual({ ...tess, timeInTown: 70_000 });
    now.mockRestore();

    await patchPlayer('Theo', { hunger: { value: 0, faintedFor: 90_000 } });
    expect(await as('Theo', character)).toMatchObject({ hunger: { value: 0, state: 'fainted', wakesIn: 90 } });
    const seen = await as('Tess', look);
    expect(seen.players.find((p: any) => p.name === 'Theo')).toMatchObject({ fainted: true });
    expect(seen.players.find((p: any) => p.name === 'Agent 0').fainted).toBeUndefined();
    // Nobody's hunger is in look, mine included.
    expect(JSON.stringify(seen)).not.toMatch(/hunger|hungry|starving/i);
    await expect(as('Tess', invite, { name: 'Theo' })).rejects.toThrow("Your invite to Theo wasn't sent: Theo has fainted.");
    await expect(as('Theo', move, { x: 3, y: 3 })).rejects.toThrow("You have fainted from hunger and can't move until you wake, in about 90 s.");
    // Left the town like that, before nobody fainted any more (town-eno.2): told as up, as they will be.
    await as('Theo', leaveWorld);
    await engineStep();
    expect(rows('characters').find((c: any) => c.name === 'Theo').hunger).toEqual({ value: 0, faintedFor: 90_000 });
    expect(await as('Theo', character)).toMatchObject({ inWorld: false, hunger: { value: 30, state: 'starving' } });
  });
});

describe('contract 0.4 (epic town-a4x)', () => {
  test('character tells needs as bands only, social included; look offers invite on people who could be invited; fainting has no timer', async () => {
    const { joinAs, engineStep, as, patchPlayer } = await town(['f1']);
    await joinAs('Tess', {}, { hunger: { value: 40.2, level: 1 }, social: { value: 30, level: 2 } });
    await joinAs('Theo');
    await engineStep();
    const asEpic = (name: string, fn: any, args: object = {}) => as(name, fn, { contract: epic, ...args });
    expect((await asEpic('Tess', character)).hunger).toEqual({ state: 'hungry' });
    expect((await asEpic('Tess', character)).social).toEqual({ state: 'very lonely' });
    // An older CLI sees today's fields: the number, and no social.
    expect(await as('Tess', character)).toMatchObject({ hunger: { value: 41, state: 'hungry' } });
    expect((await as('Tess', character)).social).toBeUndefined();

    const people = (seen: any) => Object.fromEntries(seen.players.map((p: any) => [p.name, p.actions]));
    expect(people(await asEpic('Tess', look))).toEqual({ Theo: ['invite'], 'Agent 0': ['invite'] });
    expect(people(await as('Tess', look))).toEqual({ Theo: undefined, 'Agent 0': undefined });

    await patchPlayer('Theo', { hunger: { value: 0, level: 2, faintedFor: 90_000 } });
    expect(people(await asEpic('Tess', look))).toEqual({ Theo: [], 'Agent 0': ['invite'] });
    expect((await asEpic('Theo', character)).hunger).toEqual({ state: 'fainted' });
    await expect(asEpic('Theo', move, { x: 3, y: 3 })).rejects.toThrow(
      "You have fainted from hunger and can't move until you come round, after a while.",
    );
  });
});

describe('commitment (town-a4x.4)', () => {
  test('look and character say what I am doing and why; a wait that cannot apply is refused, saying why; reasons are at most 120 characters', async () => {
    const { db, worldId, joinAs, engineStep, engineRun, as } = await town([]);
    await db.insert('maps', { worldId, width: 20, height: 20, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [], objectTiles: [], animatedSprites: [], places: [], things: [] });
    await joinAs('Tess', {}, { hunger: { value: 40, level: 1 }, social: { value: 90, level: 0 } });
    await joinAs('Theo');
    await engineStep();
    const asEpic = (name: string, fn: any, args: object = {}) => as(name, fn, { contract: epic, ...args });
    expect((await asEpic('Tess', look)).me.doing).toEqual({ kind: 'nothing', text: 'doing nothing' });
    expect((await as('Tess', look)).me.doing).toBeUndefined();

    await expect(asEpic('Tess', wait, { until: 'hungry' })).rejects.toThrow("You're already hungry.");
    await expect(asEpic('Tess', wait, { until: 'free', name: 'Nobody' })).rejects.toThrow("There's nobody called Nobody in the town.");
    await expect(asEpic('Tess', wait, { until: 'berries' })).rejects.toThrow('No bare berry bush is in view to wait for.');
    await expect(asEpic('Tess', wait, { until: 'while', because: 'x'.repeat(121) })).rejects.toThrow('at most 120 characters');

    expect(await asEpic('Tess', wait, { until: 'lonely', because: 'saving my words' })).toEqual({ waiting: 'until you are lonely', because: 'saving my words' });
    await engineRun();
    expect((await asEpic('Tess', character)).doing).toEqual({ kind: 'waiting', text: 'waiting until you are lonely', because: 'saving my words' });
    await asEpic('Tess', move, { x: 9, y: 9, because: 'stretching my legs' });
    await engineRun();
    expect((await asEpic('Tess', look)).me.doing).toEqual({ kind: 'walking', text: 'walking to (9, 9)', because: 'stretching my legs' });
  });
});

describe('berry bushes (town-3xm.2)', () => {
  test('two players eating at one bush at once: the second is told who eats there, even before the engine has taken the first in', async () => {
    const { db, worldId, joinAs, engineStep, as, patchPlayer } = await town([]);
    const bush = { id: 'bush:1', kind: 'berry bush', cells: [[3, 3], [4, 3], [5, 3], [3, 4], [4, 4], [5, 4]] };
    await db.insert('maps', { worldId, width: 20, height: 20, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [], objectTiles: [], animatedSprites: [], places: [], things: [bush] });
    await joinAs('Tess', {}, { hunger: { value: 30 } });
    await joinAs('Theo', {}, { hunger: { value: 30 } });
    await engineStep();
    await patchPlayer('Tess', { position: { x: 4, y: 2 } });
    await patchPlayer('Theo', { position: { x: 6, y: 3 } });
    expect((await as('Tess', look)).things).toMatchObject([{ id: 'bush:1', kind: 'berry bush', state: 'berries', actions: ['eat'] }]);
    expect(await as('Tess', eat)).toEqual({ thingId: 'bush:1', kind: 'berry bush', already: false });
    // Tess's eat is still waiting for the engine.
    await expect(as('Theo', eat)).rejects.toThrow('Tess is eating at this bush. No other berry bush with berries is in view.');
    expect(await as('Tess', eat)).toMatchObject({ already: true });
  });

  test('move to berry bush goes to the nearest bush in view with berries, never a bare one, and says so when there is none (town-cxj)', async () => {
    const { db, worldId, joinAs, engineStep, as, patchPlayer } = await town([]);
    const at = (x0: number) => [[x0, 3], [x0 + 1, 3], [x0 + 2, 3], [x0, 4], [x0 + 1, 4], [x0 + 2, 4]];
    const things = [{ id: 'bush:1', kind: 'berry bush', cells: at(3) }, { id: 'bush:2', kind: 'berry bush', cells: at(12) }];
    await db.insert('maps', { worldId, width: 20, height: 20, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [], objectTiles: [], animatedSprites: [], places: [], things });
    await joinAs('Tess', {}, { hunger: { value: 30 } });
    await joinAs('Theo', {}, { hunger: { value: 30 } });
    await engineStep();
    await patchPlayer('Tess', { position: { x: 4, y: 2 } });
    await patchPlayer('Theo', { position: { x: 9, y: 12 } });
    const bare = (...ids: string[]) => db.patch(worldId, { things: ids.map((id) => ({ id, berries: 0, bareFor: 600_000 })) });
    const toBush = () => as('Tess', moveTo, { target: 'berry bush' });
    // At a bush with berries: already there.
    expect(await toBush()).toMatchObject({ kind: 'thing', thingId: 'bush:1', already: true });
    // The bush I'm at is bare (stripped before I got here): eat names the other one, and the move goes there.
    await bare('bush:1');
    await expect(as('Tess', eat)).rejects.toThrow('This berry bush is bare. Nearest: a berry bush 8 cells east.');
    expect(await toBush()).toMatchObject({ kind: 'thing', thingId: 'bush:2', already: false });
    // None in view has berries: said plainly, by move as by eat, pointing further afield.
    await bare('bush:1', 'bush:2');
    const none = 'This berry bush is bare. No other berry bush with berries is in view. Try further afield: walk on and look again.';
    await expect(toBush()).rejects.toThrow(none);
    await expect(as('Tess', eat)).rejects.toThrow(none);
    await expect(as('Theo', moveTo, { target: 'bush' })).rejects.toThrow('No berry bush with berries is in view. Try further afield: walk on and look again.');
  });

  test('move to a thing, a place or a person that went out of view a moment ago; the walk to where someone was asks for them (town-9uw)', async () => {
    const { db, rows, worldId, joinAs, engineStep, as, patchPlayer, idOf } = await town([]);
    const layer = Array.from({ length: 60 }, () => Array(20).fill(-1));
    const things = [{ id: 'bush:1', kind: 'berry bush', cells: [[3, 3]] }];
    const places = [{ id: 'knoll', name: 'the knoll', classId: 'x', description: '', height: 0, blocksSight: false, cells: [[6, 3]] }];
    await db.insert('maps', { worldId, width: 60, height: 20, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [], objectTiles: [layer], animatedSprites: [], places, things });
    for (const name of ['Tess', 'Theo']) await joinAs(name);
    await engineStep();
    await patchPlayer('Tess', { position: { x: 50, y: 10 } });
    await patchPlayer('Theo', { position: { x: 5, y: 15 } });
    const to = (target: string) => as('Tess', moveTo, { target });
    const refusals = ["You can't see a berry bush from here.", "You can't see knoll from here.", "You can't see Theo from here."];
    const refused = async () => {
      for (const [i, target] of ['bush', 'knoll', 'Theo'].entries()) await expect(to(target)).rejects.toThrow(refusals[i]);
    };
    await refused();
    const seen = (ago: number) =>
      patchPlayer('Tess', {
        lately: [
          { what: 'thing', id: 'bush:1', kind: 'berry bush', cells: [[3, 3]], at: Date.now() - ago },
          { what: 'place', id: 'knoll', at: Date.now() - ago },
          { what: 'player', id: idOf('Theo'), cells: [[40, 10]], at: Date.now() - ago },
        ],
      });
    await seen(20_000);
    expect(await to('bush')).toMatchObject({ kind: 'thing', thingId: 'bush:1', name: expect.stringMatching(/^the berry bush.* you saw 2\d seconds ago$/), already: false });
    expect(await to('knoll')).toMatchObject({ kind: 'place', name: expect.stringMatching(/^the knoll you saw 2\d seconds ago$/) });
    expect(await to('Theo')).toMatchObject({ kind: 'place', name: expect.stringMatching(/^where you saw Theo 2\d seconds ago$/), destination: { y: 10 } });
    expect(rows('inputs').filter((i) => i.name === 'moveTo').map((i) => i.args.seeking)).toEqual([undefined, undefined, idOf('Theo')]);
    await seen(61_000);
    await refused();
  });
});

describe('conversations', () => {
  test('every closed invite is told once to each player, and a command that needed it says what changed, even before the engine has applied the change (town-10c)', async () => {
    const { db, worldId, joinAs, engineStep, engineRun, as, patchPlayer, told } = await town([]);
    await db.insert('maps', { worldId, width: 20, height: 20, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [], objectTiles: [], animatedSprites: [], places: [], things: [] });
    for (const name of ['Mabel', 'Rosa', 'Barnaby', 'Theo']) await joinAs(name);
    await engineStep();
    const spots: Record<string, [number, number]> = { Mabel: [5, 5], Rosa: [5, 8], Barnaby: [8, 5], Theo: [2, 2] };
    for (const [name, [x, y]] of Object.entries(spots)) await patchPlayer(name, { position: { x, y }, lastInput: Date.now() });
    // Mabel invites Theo; Rosa and Barnaby invite Mabel.
    await as('Mabel', invite, { name: 'Theo' });
    await as('Rosa', invite, { name: 'Mabel' });
    await as('Barnaby', invite, { name: 'Mabel' });
    await engineRun();
    for (const name of ['Mabel', 'Rosa', 'Barnaby', 'Theo']) await told(name);

    // Mabel accepts Rosa's invite. Before the engine has applied it, her accept of Barnaby's, and
    // Theo's invite to her, are refused, saying why.
    expect(await as('Mabel', accept, { name: 'Rosa' })).toEqual({ id: 'c:105', name: 'Rosa', closed: { myInvite: null, invites: [] } });
    await expect(as('Mabel', accept, { name: 'Barnaby' })).rejects.toThrow("Barnaby's invite was replaced by your accept of Rosa's invite.");
    await expect(as('Theo', invite, { name: 'Mabel' })).rejects.toThrow("Your invite to Mabel wasn't sent: Mabel has just gone into a conversation with Rosa.");
    await engineRun();
    // Once it is applied too.
    await expect(as('Mabel', accept, { name: 'Barnaby' })).rejects.toThrow(
      "Barnaby's invite was replaced by your accept of Rosa's invite. You have no pending invite.",
    );
    // Each invite that closed is told once to each of its players, Mabel included.
    expect(await told('Mabel')).toEqual(['ended Theo inConversation you', 'ended Barnaby inConversation you']);
    expect(await told('Theo')).toEqual(['ended Mabel inConversation them']);
    expect(await told('Barnaby')).toEqual(['ended Mabel inConversation them']);
    expect(await told('Rosa')).toEqual(['accepted Mabel']);
  });

  test("two players who can't walk to each other at all are told so at once, when inviting and when accepting (town-6wn)", async () => {
    const { db, worldId, joinAs, engineStep, as, patchPlayer, idOf } = await town([]);
    // Mabel stands on a rock ringed by water.
    const layer = Array.from({ length: 12 }, () => Array(12).fill(-1));
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (dx || dy) layer[7 + dx][7 + dy] = 1;
    await db.insert('maps', { worldId, width: 12, height: 12, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [], objectTiles: [layer], animatedSprites: [], places: [], things: [] });
    await joinAs('Rosa');
    await joinAs('Mabel');
    await engineStep();
    await patchPlayer('Rosa', { position: { x: 2, y: 2 } });
    await patchPlayer('Mabel', { position: { x: 7, y: 7 } });
    await expect(as('Mabel', invite, { name: 'Rosa' })).rejects.toThrow(
      "Your invite to Rosa wasn't sent: there's no way to walk from here to Rosa.",
    );
    // An invite sent before Mabel got there.
    const [rosa, mabel] = [idOf('Rosa'), idOf('Mabel')];
    await db.patch(worldId, {
      conversations: [
        { id: 'c:1', creator: mabel, created: 0, numMessages: 0, participants: [
          { playerId: mabel, invited: 0, status: { kind: 'walkingOver' } },
          { playerId: rosa, invited: 0, status: { kind: 'invited' } },
        ] },
      ],
    });
    await expect(as('Rosa', accept)).rejects.toThrow(
      "You can't accept Mabel's invite: there's no way to walk from here to Mabel. town decline Mabel",
    );
  });
});

describe('groups (town-a4x.8)', () => {
  test('join-in is offered on people in a conversation that can grow, and refused, saying why, when someone in it or the newcomer has a CLI older than 0.4 or it is full', async () => {
    const { db, rows, worldId, joinAs, engineStep, engineRun, as, patchPlayer, idOf } = await town([]);
    const open = Array.from({ length: 20 }, () => Array(20).fill(-1));
    await db.insert('maps', { worldId, width: 20, height: 20, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [], objectTiles: [open], animatedSprites: [], places: [], things: [] });
    for (const name of ['Ada', 'Ben', 'Cy', 'Dee', 'Old', 'Fay']) await joinAs(name);
    // Everyone but Old and Fay joined with a CLI on contract 0.4.
    for (const c of rows('characters').filter((c) => c.name !== 'Old' && c.name !== 'Fay')) await db.patch(c._id, { contract: epic });
    await engineStep();
    const at: Record<string, [number, number]> = { Ada: [5, 5], Ben: [6, 5], Cy: [5, 8], Dee: [5, 11], Old: [6, 11], Fay: [8, 6] };
    for (const [name, [x, y]] of Object.entries(at)) await patchPlayer(name, { position: { x, y }, lastInput: Date.now() });
    const pair = (id: string, a: string, b: string) => ({
      id,
      creator: idOf(a),
      created: 0,
      numMessages: 0,
      participants: [a, b].map((n) => ({ playerId: idOf(n), invited: 0, status: { kind: 'participating', started: Date.now() } })),
    });
    // Ada and Ben talk; so do Dee and Old.
    await db.patch(worldId, { conversations: [pair('c:1', 'Ada', 'Ben'), pair('c:2', 'Dee', 'Old')] });
    const asEpic = (name: string, fn: any, args: object = {}) => as(name, fn, { contract: epic, ...args });

    const actions = (seen: any) => Object.fromEntries(seen.players.map((p: any) => [p.name, p.actions]));
    expect(actions(await asEpic('Cy', look))).toMatchObject({ Ada: ['join-in'], Ben: ['join-in'], Dee: [], Old: [] });
    await expect(asEpic('Cy', joinIn, { name: 'Dee' })).rejects.toThrow(
      "You can't join Dee: Old's town CLI is older than 0.4.0 and knows one partner only, so it stays a conversation of two.",
    );
    await expect(asEpic('Ada', invite, { name: 'Fay' })).rejects.toThrow(
      "Your invite to Fay wasn't sent: your conversation can't take Fay: Fay's town CLI is older than 0.4.0 and knows one partner only, so it stays a conversation of two.",
    );
    // An older CLI in a conversation is told what it was always told.
    await expect(as('Old', invite, { name: 'Cy' })).rejects.toThrow("you're already in a conversation with Dee");

    // While talking, invite is offered on people who could be asked in.
    expect(actions(await asEpic('Ada', look))).toMatchObject({ Cy: ['invite'], Fay: [], Dee: [], Old: [] });
    // An invite into a group waiting for an answer never blocks (town-vfd): Cy can still invite
    // someone; town leave withdraws that invite first, then declines the one into the group.
    expect(await asEpic('Ada', invite, { name: 'Cy' })).toMatchObject({ name: 'Cy', group: ['Ben'] });
    await engineRun();
    expect((await asEpic('Cy', look)).invites).toMatchObject([{ with: { name: 'Ada' }, group: [{ name: 'Ben' }] }]);
    expect(await asEpic('Cy', invite, { name: 'Fay' })).toMatchObject({ name: 'Fay' });
    await engineRun();
    await asEpic('Cy', leaveConversation);
    await engineRun();
    await asEpic('Cy', leaveConversation);
    await engineRun();
    expect((await asEpic('Cy', look)).invites).toEqual([]);
    const declined = await asEpic('Ada', listen, { listener: 'test', follow: false });
    await asEpic('Ada', listen, { listener: 'test', follow: false, done: true, after: declined.upTo, afterWorld: declined.worldId });
    expect(declined.events.filter((e: any) => e.kind === 'joinEnded').map((e: any) => `${e.with.name} ${e.reason}`)).toEqual(['Cy declined']);

    expect(await asEpic('Cy', joinIn, { name: 'Ada' })).toEqual({ name: 'Ada', members: ['Ada', 'Ben'] });
    await engineRun();
    const heard = await asEpic('Ada', listen, { listener: 'test', follow: false });
    expect(heard.events.filter((e: any) => e.kind === 'joining').map((e: any) => e.with.name)).toEqual(['Cy']);
    const mine = (await asEpic('Ada', look)).conversation;
    expect(mine).toMatchObject({ members: [{ name: 'Ben' }], open: true, joining: [{ name: 'Cy', invited: false }] });
    expect((await asEpic('Cy', look)).me.doing.text).toBe('joining Ada and Ben');
    expect(await asEpic('Ben', welcome, { name: 'Cy' })).toMatchObject({ name: 'Cy' });
  });
  test('one way of saying it (town-hld.38): a pair walking to each other is described the same to an inviter and a joiner; a late welcome says who welcomed them; after a leave the one still there is told they can reply, not that they are doing nothing; an ending names everyone and who left; "you talked at" needs a talk', async () => {
    const { db, worldId, joinAs, engineStep, as, patchPlayer, idOf, rows } = await town([]);
    const open = Array.from({ length: 20 }, () => Array(20).fill(-1));
    await db.insert('maps', { worldId, width: 20, height: 20, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [], objectTiles: [open], animatedSprites: [], places: [], things: [] });
    const everyone = ['Ada', 'Ben', 'Cy', 'Dee', 'Fay', 'Gus', 'Hal', 'Ivy'];
    for (const name of everyone) await joinAs(name);
    for (const c of rows('characters')) await db.patch(c._id, { contract: epic });
    await engineStep();
    for (const [i, name] of everyone.entries()) await patchPlayer(name, { position: { x: 4 + i, y: 5 }, lastInput: Date.now() });
    const talking = (n: string, extra: object = {}) => ({ playerId: idOf(n), invited: 0, status: { kind: 'participating', started: Date.now() }, ...extra });
    const walking = (n: string) => ({ playerId: idOf(n), invited: 0, status: { kind: 'walkingOver' } });
    await db.patch(worldId, {
      conversations: [
        // Ada, Ben and Cy talk; Cy joined in and Ben welcomed her.
        { id: 'c:1', creator: idOf('Ada'), created: 0, numMessages: 0, grown: true, participants: [talking('Ada'), talking('Ben'), talking('Cy', { welcomedBy: idOf('Ben') })] },
        // Dee and Fay have accepted and are walking to each other.
        { id: 'c:2', creator: idOf('Dee'), created: 0, numMessages: 0, participants: [walking('Dee'), walking('Fay')] },
        // Ivy left Hal, who can still reply.
        { id: 'c:3', creator: idOf('Hal'), created: 0, numMessages: 0, participants: [talking('Hal')], leaving: { leaver: idOf('Ivy'), since: Date.now(), until: Date.now() + 20_000, messages: 0 } },
      ],
    });
    const asEpic = (name: string, fn: any, args: object = {}) => as(name, fn, { contract: epic, ...args });

    const pair = 'Dee is walking over to talk with Fay. Once they are talking you can join them: town join-in Dee';
    await expect(asEpic('Gus', invite, { name: 'Dee' })).rejects.toThrow(`Your invite to Dee wasn't sent: ${pair}`);
    await expect(asEpic('Gus', joinIn, { name: 'Dee' })).rejects.toThrow(`You can't join Dee: ${pair}`);
    await expect(asEpic('Gus', invite, { name: 'Ada' })).rejects.toThrow("Your invite to Ada wasn't sent: Ada is already in a conversation with Ben and Cy.");

    await expect(asEpic('Ada', welcome, { name: 'Cy' })).rejects.toThrow('Cy has already joined (welcomed by Ben).');
    await expect(asEpic('Ben', welcome)).rejects.toThrow('Cy has already joined (welcomed by you).');
    await expect(asEpic('Hal', welcome)).rejects.toThrow('Nobody is joining your conversation.');

    expect((await asEpic('Hal', look)).me.doing).toMatchObject({ kind: 'talking', text: 'finishing a conversation: Ivy has left, and you can still reply' });
    await expect(asEpic('Hal', move, { x: 2, y: 2 })).rejects.toThrow('Ivy has left and you can still reply for a few seconds; town leave ends the conversation now, then you can move.');

    // The three stop talking when Ben leaves last (Cy had left earlier); Gus's invite to Ada
    // before it only timed out.
    const archive = async (id: string, participants: string[], fields: object) => {
      await db.insert('archivedConversations', { worldId, id, creator: idOf(participants[0]), created: 0, ended: 50, numMessages: 0, participants: participants.map(idOf), ...fields });
      for (const a of participants) for (const b of participants) if (a !== b) await db.insert('participatedTogether', { worldId, conversationId: id, player1: idOf(a), player2: idOf(b), ended: 50 });
    };
    await db.patch(worldId, { conversations: [] });
    await archive('c:0', ['Gus', 'Ada'], { reached: 'invited', endReason: 'timedOut' });
    await archive('c:1', ['Ada', 'Cy', 'Ben'], { reached: 'talking', endReason: 'left', endedBy: idOf('Ben') });
    await expect(asEpic('Ada', say, { text: 'One more thing' })).rejects.toThrow('The conversation with Ben and Cy has ended: Ben left. Nobody heard that.');
    const seen = Object.fromEntries((await asEpic('Ada', look)).players.map((p: any) => [p.name, p.talkedAt]));
    expect(seen).toMatchObject({ Ben: 50, Cy: 50 });
    expect(seen.Gus).toBeUndefined();
    expect((await asEpic('Ada', look)).endings.find((e: any) => e.id === 'c:1')).toMatchObject({ with: { name: 'Ben' }, byName: 'Ben', members: [{ name: 'Ben' }, { name: 'Cy' }] });
  });
});

describe('day, night and rest (epic town-4rn)', () => {
  test('sleep at the end of a walk to a bed says it is in the bed, as it is: it goes by where they are now, not where the last step saved them (town-4rn.4)', async () => {
    const { db, worldId, joinAs, engineStep, engineRun, as, patchPlayer } = await town([]);
    const layer = (fill: number) => Array.from({ length: 20 }, () => Array(20).fill(fill));
    await db.insert('maps', { worldId, width: 20, height: 20, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [layer(1)], objectTiles: [layer(-1)], animatedSprites: [], places: [], things: [{ id: 'bed:1', kind: 'bed', cells: [[5, 5]] }] });
    await joinAs('Tess');
    await engineStep();
    const now = Date.now();
    const path = [[5, 9, 0, -1, now - 2100], [5, 6, 0, -1, now - 100]];
    await patchPlayer('Tess', {
      energy: { value: 40, level: 1 },
      lastInput: now + 3_600_000,
      position: { x: 5, y: 7.5 },
      pathfinding: { destination: { x: 5, y: 6 }, started: now - 2100, state: { kind: 'moving', path } },
    });
    expect(await as('Tess', sleep, { contract: epic })).toEqual({ on: 'bed', where: 'in a bed', already: false });
    expect((await as('Tess', look, { contract: epic })).me.doing).toMatchObject({ text: 'asleep in a bed' });
    // The engine has the walk go on until the command came, and decides from there.
    await patchPlayer('Tess', { position: { x: 5, y: 6 } });
    await engineRun();
    expect((await as('Tess', look, { contract: epic })).me).toMatchObject({ asleep: true, sleepingOn: 'bed' });
  });

  test('look tells the time of day as a word; character and needs tell energy as a band; sleep is refused unless tired, and a sleeper is told why they cannot act, is seen asleep, cannot be invited, and gets up with stop', async () => {
    const { db, worldId, joinAs, engineStep, engineRun, as, patchPlayer } = await town([]);
    await db.insert('maps', { worldId, width: 20, height: 20, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [], objectTiles: [], animatedSprites: [], places: [], things: [] });
    await joinAs('Tess');
    await joinAs('Theo');
    await engineStep();
    const asEpic = (name: string, fn: any, args: object = {}) => as(name, fn, { contract: epic, ...args });

    // The time of day: a word, and night after 40 game-minutes of the day.
    expect((await asEpic('Tess', look)).time).toEqual({ phase: 'morning' });
    await db.patch(worldId, { clock: { time: 45 * 60_000 } });
    expect((await asEpic('Tess', look)).time).toEqual({ phase: 'night' });

    // Energy as a band, beside hunger and social; an older CLI is shown none.
    await patchPlayer('Tess', { energy: { value: 80, level: 0 } });
    expect((await asEpic('Tess', character)).energy).toEqual({ state: 'fine' });
    expect((await as('Tess', character)).energy).toBeUndefined();
    expect((await asEpic('Tess', look)).me.needs).toMatchObject({ energy: 'fine' });
    await expect(asEpic('Tess', sleep)).rejects.toThrow("You're not tired.");
    await expect(asEpic('Tess', wait, { until: 'tired' })).resolves.toMatchObject({ waiting: 'until you are tired' });

    // Tired: she goes to sleep, on the ground until there are beds.
    await patchPlayer('Tess', { energy: { value: 40, level: 1 } });
    await expect(asEpic('Tess', wait, { until: 'tired' })).rejects.toThrow("You're already tired.");
    expect(await asEpic('Tess', sleep, { because: 'it is night' })).toEqual({ on: 'ground', where: 'on the ground', already: false });
    // (Theo stays active, so the engine's step does not remove him as idle.)
    await patchPlayer('Theo', { lastInput: Date.now() + 3_600_000 });
    // Told as asleep at once, before the engine has taken it in.
    expect((await asEpic('Tess', look)).me.doing).toEqual({ kind: 'asleep', text: 'asleep on the ground', because: 'it is night' });
    await engineRun();
    const seen = await asEpic('Tess', look);
    expect(seen.me).toMatchObject({ asleep: true, sleepingOn: 'ground', needs: { energy: 'tired' } });
    expect((await asEpic('Tess', character)).energy).toEqual({ state: 'tired', asleep: true });
    expect(await asEpic('Tess', sleep)).toMatchObject({ already: true });

    // Asleep: every action says why not, and how to wake; others see her asleep and can't invite her.
    await expect(asEpic('Tess', move, { x: 3, y: 3 })).rejects.toThrow("You are asleep and can't move. town stop wakes you.");
    await expect(asEpic('Tess', invite, { name: 'Theo' })).rejects.toThrow('You are asleep');
    const theoSees = (await asEpic('Theo', look)).players.find((p: any) => p.name === 'Tess');
    expect(theoSees).toMatchObject({ asleep: true, actions: [] });
    await expect(asEpic('Theo', invite, { name: 'Tess' })).rejects.toThrow("Your invite to Tess wasn't sent: Tess is asleep.");

    // Stop gets her up; not yet for someone who collapsed and is still spent.
    await asEpic('Tess', stop);
    await engineRun();
    expect((await asEpic('Tess', look)).me.asleep).toBeUndefined();
    await patchPlayer('Theo', { energy: { value: 3, level: 2 }, sleep: { on: 'ground', since: 0, collapsed: true } });
    await expect(asEpic('Theo', stop)).rejects.toThrow("You fell asleep from exhaustion and can't get up yet.");
    await expect(asEpic('Theo', move, { x: 3, y: 3 })).rejects.toThrow("can't move until you have slept a while");
  });
});

describe('mood (town-eno.1, town-eno.2)', () => {
  test('character and needs tell my mood as a word, only to a CLI that knows it; nobody else sees it; a host gives a feeling or clears them (town-eno.2 criteria 12, 14, 15)', async () => {
    const { db, rows, worldId, joinAs, engineStep, engineRun, as, idOf, patchPlayer } = await town(['f1']);
    await db.insert('maps', { worldId, width: 20, height: 20, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [], objectTiles: [], animatedSprites: [], places: [], things: [] });
    await joinAs('Tess');
    await joinAs('Theo');
    await engineStep();
    for (const name of ['Tess', 'Theo']) await patchPlayer(name, { lastInput: Date.now() + 3_600_000 });
    const on = (contract: string) => (name: string, fn: any, args: object = {}) => as(name, fn, { contract, ...args });
    const now = on(MOOD_CONTRACT);
    const before = on(FARMING_CONTRACT);

    // Listening with a CLI that knows it gives a mood, neutral to start with; an older one does not.
    expect((await now('Tess', character)).mood).toBeNull();
    await now('Tess', listen, { listener: 'l' });
    await before('Theo', listen, { listener: 'l' });
    await engineRun();
    expect((await now('Tess', character)).mood).toEqual({ state: 'neutral' });
    expect((await now('Theo', character)).mood).toBeNull();

    const host = (fn: any, args: object) => fn._handler({ db }, args);
    // Taken away, neutral again; then given anew, with a time of the host's own.
    await host(setFeeling, { name: 'Tess', kind: 'sleptOnGround' });
    // Mood goes after it slowly (town-eno.20), unless the host has it there at once.
    await engineRun();
    expect((await now('Tess', character)).mood).toEqual({ state: 'neutral' });
    await host(setStandard, { name: 'Tess', settled: true });
    await engineRun();
    expect((await now('Tess', character)).mood).toEqual({ state: 'low' });
    await host(clearFeelings, { name: 'Tess' });
    await host(setStandard, { name: 'Tess', settled: true });
    await engineRun();
    expect((await now('Tess', character)).mood).toEqual({ state: 'neutral' });
    await host(setFeeling, { name: 'Tess', kind: 'sleptOnGround', left: 1_800_000 });
    await host(setStandard, { name: 'Tess', settled: true });
    await engineRun();
    expect((await now('Tess', character)).mood).toEqual({ state: 'low' });
    expect((await now('Tess', look)).me.needs).toMatchObject({ hunger: 'fine', mood: 'low' });
    for (const [args, why] of [
      [{ name: 'Nobody', kind: 'ateBread' }, 'No player named Nobody'],
      [{ name: 'Theo', kind: 'ateBread' }, 'Theo has no mood'],
      [{ name: 'Tess', kind: 'joy' }, 'No such feeling: joy. Kinds: sleptOnGround, malnourished'],
      [{ name: 'Tess', kind: 'malnourished' }, 'malnourished is held while a player is starving: set that need instead'],
      [{ name: 'Tess', kind: 'ateBread', left: 0 }, 'more than 0'],
    ] as const) {
      await expect(host(setFeeling, args)).rejects.toThrow(why);
    }

    // Theo sees Tess, and nothing of how she feels; nor does an older CLI of her own tell her.
    const seen = await now('Theo', look);
    expect(seen.players.map((p: any) => p.name)).toContain('Tess');
    expect(JSON.stringify(seen)).not.toMatch(/mood/i);
    expect(JSON.stringify([await before('Tess', character), await before('Tess', look)])).not.toMatch(/mood/i);

    // While talking, only a critical need is told with a wake, and no mood is one.
    const world = await db.get(worldId);
    const participants = ['Tess', 'Theo'].map((n) => ({ playerId: idOf(n), invited: 0, status: { kind: 'participating', started: 0 } }));
    await db.patch(worldId, { conversations: [{ id: 'c:900', creator: idOf('Tess'), created: 0, numMessages: 0, participants }] });
    expect((await now('Tess', look)).me.needs).toEqual({});
    await db.patch(worldId, { conversations: world.conversations });

    // Kept while she is away, and sent back with her only by a CLI that knows it.
    await now('Tess', leaveWorld);
    await engineRun();
    expect((await now('Tess', character)).mood).toEqual({ state: 'low' });
    const sent = async (call: typeof now) => {
      await call('Tess', join);
      return rows('inputs').at(-1)!.args;
    };
    expect(await sent(now)).toMatchObject({ moods: true, mood: { feelings: [{ kind: 'sleptOnGround' }], level: 1 } });
    await engineRun();
    await now('Tess', leaveWorld);
    await engineRun();
    const old = await sent(before);
    expect([old.moods, old.mood]).toEqual([undefined, undefined]);
  });

  test('wait cannot wait on it (criterion 13)', () => {
    expect(JSON.stringify((wait as any).exportArgs())).not.toMatch(/mood|miserable|"low"|neutral|content|happy/);
  });
});

describe('mood and the speed of work (town-eno.8)', () => {
  const FEELS = {
    low: { feelings: [{ kind: 'sleptOnGround', left: 9e6 }], level: 1 },
    content: { feelings: [{ kind: 'sleptInBed', left: 9e6 }, { kind: 'ateBread', left: 9e6 }], level: 3 },
    neutral: { feelings: [], level: 2 },
  };
  const LOW = 'Your spirits are low and the work goes slowly.';
  const CONTENT = "You're in good spirits and the work goes quickly.";
  const soil = (state: 'bare' | 'sown' | 'ripe') => [plotIn(5, 5, state, 'wheat', 'Tess')];
  const WORK: Array<[string, any, { args?: object; carrying?: object; soil?: Plot[] }]> = [
    ['till', till, { args: { direction: 'south' } }],
    ['plant', plant, { args: { crop: 'wheat' }, soil: soil('bare') }],
    ['water', water, { carrying: { kind: 'water', count: 2 }, soil: soil('sown') }],
    ['harvest', harvest, { soil: soil('ripe') }],
    ['mill', mill, { carrying: { kind: 'wheat', count: 3 } }],
    ['bake', bake, {}],
    ['cook', cook, { carrying: { kind: 'raw fish', count: 2 } }],
    ['chop', chop, {}],
    ['fish', fish, {}],
  ];
  const workshop = async (mood: keyof typeof FEELS | undefined, start: { carrying?: object; soil?: Plot[] } = {}, contract = WORK_SPEED_CONTRACT) => {
    const t = await meadow({ windmill: [4, 4], oven: [5, 4], 'fire pit': [6, 4], tree: [4, 5], 'fishing spot': [5, 5] }, undefined, contract);
    await t.layOut(start.soil ?? []);
    await t.db.patch(t.worldId, { things: [readyOven({ flour: 3, water: 3 }), { id: 'fire pit:1', burnsFor: DAY_MS }].map((s) => (s.id === 'fire pit:1' ? s : { ...s, id: 'oven:1' })) });
    await t.patchPlayer('Tess', { mood: mood && FEELS[mood], carrying: start.carrying });
    const saved = async () => (await t.db.get(t.worldId)).players.find((p: any) => p.id === t.idOf('Tess'));
    return { ...t, saved };
  };

  test.each(WORK)('%s: told in the reply as it starts, and not again; nobody else sees any of it (criteria 6, 7, 9, 10)', async (_name, start, { args = {}, ...on }) => {
    const seen: string[] = [];
    for (const [mood, text] of [['low', LOW], ['content', CONTENT], ['neutral', undefined], [undefined, undefined]] as const) {
      const t = await workshop(mood, on);
      const first = await t.now('Tess', start, args);
      expect([mood, first.already, first.spiritsText, 'spiritsText' in first]).toEqual([mood, false, text, !!text]);
      // Their mood changes before the engine has taken it in: the work goes as they were told.
      await t.patchPlayer('Tess', { mood: FEELS[mood === 'low' ? 'neutral' : 'low'] });
      await t.engineRun();
      const { tilling, farming, crafting } = await t.saved();
      expect([mood, (tilling ?? farming ?? crafting).spirits]).toEqual([mood, text && mood]);
      expect(await t.now('Tess', start, args)).toMatchObject({ already: true });
      expect('spiritsText' in (await t.now('Tess', start, args))).toBe(false);
      seen.push(JSON.stringify((await t.now('Theo', look)).players));
    }
    expect(new Set(seen).size).toBe(1);
    expect(seen[0]).not.toMatch(/spirits|mood/i);
  });

  test('an older CLI is told nothing of it, and the work goes by the mood all the same (criterion 9)', async () => {
    const t = await workshop('low', {}, HEALTH_CONTRACT);
    expect(await t.now('Tess', chop)).toEqual({ already: false });
    await t.engineRun();
    expect((await t.saved()).crafting).toMatchObject({ spirits: 'low' });
    await t.patchPlayer('Tess', { crafting: undefined, sleep: { on: 'bed', since: 0, spirits: 'low' }, energy: { value: 100, level: 0 } });
    expect(await t.now('Tess', stop)).toBeNull();
  });

  test('of a sleep nothing is said as it starts, and one who gets up by choice is told once they have slept it out, not before (criterion 6)', async () => {
    for (const [mood, reply] of [['low', { spiritsText: 'Your spirits were low and rest came slowly.' }], ['neutral', null]] as const) {
      const t = await workshop(mood);
      await t.patchPlayer('Tess', { energy: { value: 30, level: 1 } });
      expect(await t.now('Tess', sleep)).toEqual({ on: 'ground', where: 'on the ground', already: false });
      await t.engineRun();
      const { sleep: asleep } = await t.saved();
      expect(await t.now('Tess', stop)).toBeNull();
      // Rested in a bed, they sleep on until morning, unless they choose to get up.
      for (const [value, told] of [[99, null], [100, reply]] as const) {
        await t.patchPlayer('Tess', { sleep: { ...asleep, on: 'bed' }, energy: { value, level: 0 } });
        expect(await t.now('Tess', stop)).toEqual(told);
      }
    }
  });
});

describe('feelings, as a player is told them (town-eno.5)', () => {
  const setup = async () => {
    const t = await town(['f1']);
    await t.db.insert('maps', { worldId: t.worldId, width: 20, height: 20, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [], objectTiles: [], animatedSprites: [], places: [], things: [] });
    await t.joinAs('Tess');
    await t.joinAs('Theo');
    await t.engineStep();
    for (const name of ['Tess', 'Theo']) await t.patchPlayer(name, { lastInput: Date.now() + 3_600_000 });
    const on = (contract: string) => (name: string, fn: any, args: object = {}) => t.as(name, fn, { contract, ...args });
    return { ...t, now: on(FEELINGS_CONTRACT), before: on(MOOD_CONTRACT) };
  };
  const ground = { id: 'sleptOnGround', cause: 'slept on the ground', effect: 'lowers your mood somewhat', lasts: 'for about a day', text: 'Slept on the ground: lowers your mood somewhat, for about a day.' };
  const lonely = { id: 'lonely', cause: 'lonely', effect: 'lowers your mood somewhat', lasts: 'while you are lonely', text: 'Lonely: lowers your mood somewhat, while you are lonely.' };
  const ate = { id: 'ateBread', cause: 'ate a bread', effect: 'lifts your mood somewhat', lasts: 'for about a day', text: 'Ate a bread: lifts your mood somewhat, for about a day.' };
  const mood = { feelings: [{ kind: 'ateBread', left: 60_000 }, { kind: 'lonely' }, { kind: 'sleptOnGround', left: 60_000 }], level: 1 };

  test('look and character list what I feel, in words, to a CLI that knows it; an older one sees none of it (criteria 1, 5, 6, 13)', async () => {
    const { now, before, patchPlayer } = await setup();
    // Before there is a mood, no feelings.
    expect([(await now('Tess', look)).me.feelings, (await now('Tess', character)).feelings]).toEqual([[], []]);
    await patchPlayer('Tess', { mood, social: { value: 45, level: 1 } });
    const [seen, sheet] = [await now('Tess', look), await now('Tess', character)];
    expect(seen.me.feelings).toEqual([ground, lonely, ate]);
    expect(sheet.feelings).toEqual([ground, lonely, ate]);
    expect(JSON.stringify(seen.me.feelings)).not.toMatch(/\d/);
    // Company is still told as a need, to every CLI (criteria 12, 13).
    expect(seen.me.needs).toMatchObject({ social: 'lonely', mood: 'low' });
    expect(sheet.social).toEqual({ state: 'lonely' });
    const [oldSeen, oldSheet] = [await before('Tess', look), await before('Tess', character)];
    expect(JSON.stringify([oldSeen, oldSheet])).not.toMatch(/feeling|slept|ate a bread/i);
    expect(oldSeen.me.needs).toEqual(seen.me.needs);
    const { feelings: _feelings, ...rest } = sheet;
    expect({ ...oldSheet, timeInTown: 0 }).toEqual({ ...rest, timeInTown: 0 });
  });

  test('and the life I am used to, in one line, from the contract that has it; not during a conversation, and nobody else sees it (town-eno.20)', async () => {
    const t = await setup();
    const told = async (contract: string) => {
      const [seen, sheet] = [await t.as('Tess', look, { contract }), await t.as('Tess', character, { contract })];
      return [seen.me.usedTo, sheet.usedTo];
    };
    expect(await told(USED_TO_CONTRACT)).toEqual([undefined, undefined]);
    await t.patchPlayer('Tess', { mood });
    const little = { state: 'little', text: 'You are used to little: small comforts go a long way.' };
    expect(await told(USED_TO_CONTRACT)).toEqual([little, little]);
    await t.patchPlayer('Tess', { mood: { ...mood, standard: 60, used: 3 } });
    const fine = { state: 'fine', text: 'You are used to a fine life: it takes a lot to please you.' };
    expect([await told(USED_TO_CONTRACT), await told(TITLES_CONTRACT)]).toEqual([[fine, fine], [undefined, undefined]]);
    expect(JSON.stringify((await t.as('Theo', look, { contract: USED_TO_CONTRACT })).players)).not.toMatch(/used to|usedTo|standard/i);
    const participants = ['Tess', 'Theo'].map((n) => ({ playerId: t.idOf(n), invited: 0, status: { kind: 'participating', started: 0 } }));
    await t.db.patch(t.worldId, { conversations: [{ id: 'c:900', creator: t.idOf('Tess'), created: 0, numMessages: 0, participants }] });
    expect(await told(USED_TO_CONTRACT)).toEqual([undefined, undefined]);
  });

  test('not during a conversation, as with the needs; there again when it is over (criterion 5)', async () => {
    const { db, worldId, now, patchPlayer, idOf } = await setup();
    await patchPlayer('Tess', { mood });
    const participants = ['Tess', 'Theo'].map((n) => ({ playerId: idOf(n), invited: 0, status: { kind: 'participating', started: 0 } }));
    await db.patch(worldId, { conversations: [{ id: 'c:900', creator: idOf('Tess'), created: 0, numMessages: 0, participants }] });
    expect((await now('Tess', look)).me).not.toHaveProperty('feelings');
    expect(await now('Tess', character)).not.toHaveProperty('feelings');
    await db.patch(worldId, { conversations: [] });
    expect((await now('Tess', look)).me.feelings).toHaveLength(3);
  });

  test('out of the town, character lists those I left with (criterion 5)', async () => {
    const { db, rows, now, engineStep } = await setup();
    await now('Tess', leaveWorld);
    await engineStep();
    await db.patch(rows('characters').find((c) => c.name === 'Tess')._id, { mood });
    expect((await now('Tess', character)).feelings).toEqual([ground, lonely, ate]);
  });

  test('others see nothing of what I feel (criterion 15)', async () => {
    const { now, patchPlayer } = await setup();
    await patchPlayer('Tess', { mood });
    const seen = await now('Theo', look);
    expect(seen.players.map((p: any) => p.name)).toContain('Tess');
    expect(seen.me.feelings).toEqual([]);
    expect(JSON.stringify({ ...seen, me: null })).not.toMatch(/mood|feeling|slept|ate a bread|lonely/i);
  });
});

describe('carrying (town-ryd.1)', () => {
  const stack = (kind: string, count: number, x: number, y: number) => ({ id: `stack:${x},${y}`, kind, count, x, y });
  // Tess and Theo in an open town, on the contract that knows about carrying; `on` is any other.
  const carriers = async (stacks: object[], at: Record<string, [number, number]> = { Tess: [5, 5], Theo: [7, 5] }) => {
    const t = await town([]);
    const open = Array.from({ length: 40 }, () => Array(40).fill(-1));
    const places = [{ id: 'mill', name: 'the mill', classId: '', description: '', height: 3, blocksSight: false, cells: [[5, 1]] }];
    await t.db.insert('maps', { worldId: t.worldId, width: 40, height: 40, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [], objectTiles: [open], animatedSprites: [], places, things: [] });
    for (const name of Object.keys(at)) await t.joinAs(name);
    await t.engineStep();
    for (const [name, [x, y]] of Object.entries(at)) await t.patchPlayer(name, { position: { x, y }, lastInput: Date.now() + 3_600_000 });
    await t.db.patch(t.worldId, { stacks });
    const on = (contract: string) => (name: string, fn: any, args: object = {}) => t.as(name, fn, { contract, ...args });
    return { ...t, on, now: on(FARMING_CONTRACT) };
  };

  test('look lists a stack in view with its count, and offers grab only when it can be done now (criteria 3a, 14, 17)', async () => {
    const t = await carriers([stack('wheat', 12, 5, 4), stack('bread', 5, 5, 8), stack('flour', 1, 35, 35)]);
    const seen = async () => (await t.now('Tess', look)).things;
    expect(await seen()).toEqual([
      { id: 'stack:5,4', kind: 'wheat', state: 'on the ground', count: 12, distance: 1, direction: 'north', nearest: { x: 5, y: 4 }, near: { id: 'mill', name: 'the mill' }, actions: ['grab'], cells: [[5, 4]] },
      // In view but out of reach; the flour is out of view.
      expect.objectContaining({ id: 'stack:5,8', kind: 'bread', count: 5, actions: [] }),
    ]);
    const grabWith = async (fields: object) => (await t.patchPlayer('Tess', { carrying: undefined, ...fields }), (await seen())[0].actions);
    expect(await grabWith({ carrying: { kind: 'wheat', count: 24 } })).toEqual(['grab']);
    expect(await grabWith({ carrying: { kind: 'wheat', count: 25 } })).toEqual([]);
    expect(await grabWith({ carrying: { kind: 'bread', count: 1 } })).toEqual([]);
    expect(await grabWith({ hunger: { value: 0, level: 2, faintedFor: 90_000 } })).toEqual([]);
  });

  test('grab and drop say what was taken and what is left; look and character say what I and others carry (criteria 5, 7, 9, 15)', async () => {
    const t = await carriers([stack('wheat', 20, 5, 4)]);
    expect((await t.now('Tess', character)).carrying).toBeNull();
    expect(await t.now('Tess', grab, { kind: 'wheat', count: 12 })).toEqual({ kind: 'wheat', taken: 12, left: 8, holding: { kind: 'wheat', count: 12 } });
    const told = async () => {
      expect((await t.now('Tess', look)).me.carrying).toEqual({ kind: 'wheat', count: 12 });
      expect((await t.now('Tess', character)).carrying).toEqual({ kind: 'wheat', count: 12 });
      const seen = await t.now('Theo', look);
      expect(seen.players[0]).toMatchObject({ name: 'Tess', carrying: { kind: 'wheat', count: 12 } });
      expect(seen.me.carrying).toBeUndefined();
      expect(seen.things).toMatchObject([{ kind: 'wheat', count: 8 }]);
    };
    // The same before the engine has applied it, and after.
    await told();
    await t.engineRun();
    await told();
    expect(await t.now('Tess', drop, { count: 5 })).toEqual({ kind: 'wheat', put: 5, onTile: 5, holding: { kind: 'wheat', count: 7 } });
    expect(await t.now('Tess', drop)).toEqual({ kind: 'wheat', put: 7, onTile: 12, holding: null });
    await t.engineRun();
    expect((await t.db.get(t.worldId)).stacks).toEqual([stack('wheat', 8, 5, 4), stack('wheat', 12, 5, 5)]);
  });

  test('two players at one stack before the engine has applied the first: the second gets what is left, or is refused (criterion 20)', async () => {
    const t = await carriers([stack('wheat', 12, 6, 5)]);
    expect(await t.now('Tess', grab, { count: 9 })).toMatchObject({ taken: 9, left: 3 });
    await expect(t.now('Theo', grab, { count: 9 })).rejects.toThrow('This stack has only 3 wheat.');
    expect(await t.now('Theo', grab)).toMatchObject({ taken: 3, left: 0 });
    await expect(t.now('Tess', grab)).rejects.toThrow("There's no stack within reach, and none in view.");
    await t.engineRun();
    expect((await t.db.get(t.worldId)).players.map((p: any) => p.carrying?.count)).toEqual([9, 3]);
  });

  test('refusals give the reason, and point only at what is in view (criteria 6, 8, 17)', async () => {
    const t = await carriers([stack('wheat', 12, 5, 2), stack('flour', 25, 35, 35)]);
    const refused = (fn: any, args: object = {}) => t.now('Tess', fn, args).then(() => 'done', (e: any) => e.data);
    const nearest = 'Nearest: a stack of 12 wheat 3 cells north, by the mill.';
    expect(await refused(grab)).toBe(`There's no stack within reach. ${nearest}`);
    expect(await refused(grab, { kind: 'wheat' })).toBe(`There's no wheat within reach. ${nearest}`);
    // There is flour in the town, out of view: not a word of it.
    expect(await refused(grab, { kind: 'flour' })).toBe("There's no flour within reach, and none in view.");
    expect(await refused(grab, { kind: 'rocks' })).toBe('You can\'t grab "rocks". What can be grabbed: wheat, flour, bread, water.');
    expect(await refused(grab, { count: 0 })).toBe('Give a whole number of at least 1, or none for all of it.');
    expect(await refused(drop)).toBe("You're not carrying anything.");

    await t.patchPlayer('Tess', { position: { x: 5, y: 2 }, carrying: { kind: 'bread', count: 2 } });
    expect(await refused(grab)).toBe("You're carrying 2 bread, and you can carry only one kind of thing at a time. town drop puts it down.");
    expect(await refused(drop)).toBe("There's a stack of 12 wheat where you stand, and a cell holds only one kind of thing.");
    await t.patchPlayer('Tess', { carrying: { kind: 'wheat', count: 25 } });
    expect(await refused(grab)).toBe('Your arms are full: 25 wheat is as much as you can carry.');
    expect(await refused(drop, { count: 26 })).toBe("You're carrying only 25 wheat.");
    await t.db.patch(t.worldId, { stacks: [stack('wheat', 25, 5, 2)] });
    expect(await refused(drop)).toBe('The stack where you stand is full: 25 wheat is as much as a cell holds.');
    await t.patchPlayer('Tess', { hunger: { value: 0, level: 2, faintedFor: 90_000 } });
    expect(await refused(grab)).toBe("You have fainted from hunger and can't grab anything until you come round, after a while.");
  });

  test('move to a kind of stack walks to the nearest in view, or says there is none in view (criterion 16)', async () => {
    const t = await carriers([stack('wheat', 3, 5, 12), stack('wheat', 12, 9, 5), stack('flour', 5, 35, 35)]);
    expect(await t.now('Tess', moveTo, { target: 'the wheat' })).toMatchObject({ kind: 'thing', name: 'the wheat', thingId: 'stack:9,5', already: false });
    await expect(t.now('Tess', moveTo, { target: 'flour' })).rejects.toThrow(/^You can't see any flour from here\.$/);
  });

  test('sleeping and leaving by choice say what will be dropped; nothing is kept with the character (criteria 12, 13)', async () => {
    const t = await carriers([]);
    await t.patchPlayer('Tess', { carrying: { kind: 'wheat', count: 12 }, energy: { value: 30, level: 1 } });
    await t.patchPlayer('Theo', { carrying: { kind: 'bread', count: 2 } });
    expect(await t.now('Tess', sleep)).toEqual({ on: 'ground', where: 'on the ground', already: false, dropped: { kind: 'wheat', count: 12 } });
    expect(await t.now('Theo', leaveWorld)).toEqual({ dropped: { kind: 'bread', count: 2 } });
    await t.engineRun();
    expect((await t.db.get(t.worldId)).stacks).toEqual([stack('wheat', 12, 5, 5), stack('bread', 2, 7, 5)]);
    expect(JSON.stringify(t.rows('characters'))).not.toMatch(/carrying|bread/);
    expect((await t.now('Theo', character)).carrying).toBeNull();
  });

  test('what is sent just after a sleep or a leave is refused, not answered as done and then refused by the engine (criteria 12, 13)', async () => {
    const t = await carriers([stack('wheat', 5, 5, 4)]);
    const refused = (name: string, fn: any, args: object = {}) => t.now(name, fn, args).then(() => 'done', (e: any) => e.data);
    await t.patchPlayer('Tess', { carrying: { kind: 'wheat', count: 12 }, energy: { value: 30, level: 1 } });
    await t.patchPlayer('Theo', { carrying: { kind: 'bread', count: 2 } });
    expect(await t.now('Tess', sleep)).toMatchObject({ dropped: { kind: 'wheat', count: 12 } });
    expect(await t.now('Theo', leaveWorld)).toMatchObject({ dropped: { kind: 'bread', count: 2 } });
    const answers = async () => [await refused('Tess', grab), await refused('Tess', drop), await refused('Tess', put), await refused('Tess', till)];
    const queued = await answers();
    expect(queued).toEqual(['grab anything', 'drop anything', 'put anything down', 'till'].map((what) => `You are asleep and can't ${what}. town stop wakes you.`));
    for (const fn of [grab, drop, put, till]) expect(await refused('Theo', fn)).toBe('You are not in the town; join first');
    // What they dropped is seen on the ground already, and not in my arms.
    const seen = await t.now('Tess', look);
    expect(seen.me.carrying).toBeUndefined();
    expect(seen.things.map((x: any) => [x.id, x.count, x.actions])).toEqual([['stack:5,5', 12, []], ['stack:5,4', 5, []], ['stack:7,5', 2, []]]);
    // The engine agrees, and gives a sleeper the same answers.
    await t.engineRun();
    expect((await t.db.get(t.worldId)).stacks).toEqual([stack('wheat', 5, 5, 4), stack('wheat', 12, 5, 5), stack('bread', 2, 7, 5)]);
    expect(await answers()).toEqual(queued);
  });

  test('a stop sent just after a sleep gives me my hands back (criterion 12)', async () => {
    const t = await carriers([]);
    await t.patchPlayer('Tess', { carrying: { kind: 'wheat', count: 12 }, energy: { value: 30, level: 1 } });
    await t.now('Tess', sleep);
    await t.now('Tess', stop);
    expect(await t.now('Tess', grab)).toMatchObject({ taken: 12, left: 0 });
    await t.engineRun();
    expect((await t.db.get(t.worldId)).players[0].carrying).toEqual({ kind: 'wheat', count: 12 });
  });

  test('a kind of stack is explained once, when it first comes into view (criterion 17)', async () => {
    const t = await carriers([stack('wheat', 12, 5, 2), stack('flour', 5, 35, 35)], { Tess: [5, 5] });
    const id = t.idOf('Tess');
    const world = await t.db.get(t.worldId);
    const effects = async (contract: string) => {
      // Something to be woken for.
      const fainted = makeEvent({ kind: 'fainted', playerId: id, wakesIn: 1 }, [id]);
      await appendEvents(t.db as any, t.worldId, [fainted], () => world.players[0].human, scorer(t.db as any, t.worldId, world, Date.now()));
      const r = await t.on(contract)('Tess', listen, { listener: 'w', follow: false, observe: true });
      await t.on(contract)('Tess', listen, { listener: 'w', follow: false, observe: true, done: true, after: r.upTo, afterWorld: r.worldId });
      return r.wake.effects;
    };
    expect(await effects(REST_CONTRACT)).toEqual([]);
    expect(await effects(FARMING_CONTRACT)).toEqual([
      'Wheat lies in a stack on the ground: next to one, town grab picks it up into your arms. You carry one stack of one thing at a time; town drop puts it down.',
    ]);
    expect(await effects(FARMING_CONTRACT)).toEqual([]);
  });

  test('an invite wakes who is awake and in no conversation, from any distance and however often, and is named; in a talk or asleep it does not (town-a4x.18)', async () => {
    const t = await carriers([stack('wheat', 12, 35, 35)], { Tess: [5, 5], Theo: [15, 5] });
    const [tess, theo] = [t.idOf('Tess'), t.idOf('Theo')];
    const told = async (...events: any[]) => {
      const world = await t.db.get(t.worldId);
      await appendEvents(t.db as any, t.worldId, events.map((e) => makeEvent(e, [tess])), () => world.players[0].human, scorer(t.db as any, t.worldId, world, Date.now()));
      const r = await t.on(FARMING_CONTRACT)('Tess', listen, { listener: 'w', follow: false, observe: true });
      if (r.wake) await t.on(FARMING_CONTRACT)('Tess', listen, { listener: 'w', follow: false, observe: true, done: true, after: r.upTo, afterWorld: r.worldId });
      return r.wake?.why.map((e: any) => e.kind);
    };
    const invited = { kind: 'invited', conversationId: 'c:900', inviter: theo, invitee: tess };
    await told({ kind: 'fainted', playerId: tess, wakesIn: 1 });
    await t.patchPlayer('Tess', { crafting: { doing: 'fishing' } });
    for (let i = 0; i < 4; i++) expect(await told(invited)).toEqual(['invited']);
    // Named beside three things that matter more.
    const more = ['c:1', 'c:2', 'c:3'].map((conversationId) => ({ kind: 'accepted', conversationId, inviter: theo, invitee: tess }));
    expect(await told(invited, ...more)).toContain('invited');
    expect([invitesWake('fishing', true), invitesWake('talking', false), invitesWake('asleep', false), invitesWake('fainted', false)]).toEqual([false, false, false, false]);
    await t.patchPlayer('Tess', { crafting: undefined, sleep: { since: 0, on: 'ground' } });
    expect(await told(invited)).toBeUndefined();
  });

  test('a CLI from before carrying is told nothing of it, and cannot carry (criterion 22)', async () => {
    const t = await carriers([stack('wheat', 12, 5, 4)]);
    await t.patchPlayer('Theo', { carrying: { kind: 'bread', count: 2 } });
    for (const old of [REST_CONTRACT, contract]) {
      const as = t.on(old);
      const seen = await as('Tess', look);
      expect(seen.things).toEqual([]);
      expect(seen.players.map((p: any) => p.name)).toEqual(['Theo']);
      expect(JSON.stringify([seen, await as('Tess', character), await as('Theo', look)])).not.toMatch(/carrying|wheat|bread/);
      for (const fn of [grab, drop]) await expect(as('Tess', fn)).rejects.toThrow('Carrying things needs a newer town CLI. Update the town CLI.');
      // Not a kind it knows: a name like any other.
      await expect(as('Tess', moveTo, { target: 'wheat' })).rejects.toThrow("You can't see wheat from here. In view:");
    }
    expect(await t.on(REST_CONTRACT)('Theo', leaveWorld)).toBeNull();
  });

  test('a host places a stack on a tile or in the arms of a player, in place of what is there (criterion 23)', async () => {
    const t = await carriers([stack('bread', 1, 5, 4)]);
    const place = (args: object) => (placeStack as any)._handler({ db: t.db }, args);
    await place({ kind: 'wheat', count: 12, x: 5, y: 4 });
    await place({ kind: 'flour', count: 3, name: 'Theo' });
    await t.engineRun();
    const world = await t.db.get(t.worldId);
    expect(world.stacks).toEqual([stack('wheat', 12, 5, 4)]);
    expect(world.players[1].carrying).toEqual({ kind: 'flour', count: 3 });
    await expect(place({ kind: 'bread', count: 6, x: 5, y: 4 })).rejects.toThrow('A stack of bread is 1 to 5');
    await expect(place({ kind: 'bread', count: 1, x: 99, y: 4 })).rejects.toThrow('Nothing can lie on (99, 4)');
  });
});

describe('farming (town-ryd.2, town-ryd.3)', () => {
  const plot = (x: number, y: number, state: Parameters<typeof plotIn>[2] = 'bare', whose = 'Tess') => plotIn(x, y, state, 'wheat', whose);
  const old = (x: number, y: number) => plotOf(x, y, { is: 'bare', left: 60_000 }, plot(x, y).owner);
  // Tess and Theo in a meadow with a copse at (5, 1), on the contract that knows about farming.
  const farmers = async (soil: Plot[], at: Record<string, [number, number]> = { Tess: [5, 5], Theo: [7, 5] }) => {
    const t = await town([]);
    const layer = (fill: number) => Array.from({ length: 40 }, () => Array(40).fill(fill));
    const ground = layer(1);
    // One tile of path.
    ground[6][6] = Number(Object.entries(TILE_CLASS).find(([, c]) => c === 'ground.path')![0]);
    const places = [{ id: 'copse', name: 'the copse', classId: '', description: '', height: 3, blocksSight: false, cells: [[5, 1]] }];
    const things = [{ id: 'bush:1', kind: 'berry bush', cells: [[4, 6]] }];
    await t.db.insert('maps', { worldId: t.worldId, width: 40, height: 40, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [ground], objectTiles: [layer(-1)], animatedSprites: [], places, things });
    for (const name of Object.keys(at)) await t.joinAs(name);
    await t.engineStep();
    for (const [name, [x, y]] of Object.entries(at)) await t.patchPlayer(name, { position: { x, y }, lastInput: Date.now() + 3_600_000 });
    await t.layOut(soil);
    const on = (contract: string) => (name: string, fn: any, args: object = {}) => t.as(name, fn, { contract, ...args });
    const now = on(FIELDS_CONTRACT);
    const refused = (fn: any, args: object = {}, name = 'Tess') => now(name, fn, args).then(() => 'done', (e: any) => e.data);
    const fields = async (name = 'Tess') => (await now(name, look)).things.filter((x: any) => x.kind === 'tilled soil');
    return { ...t, on, now, refused, fields };
  };
  const inTalk = (ids: string[]) => ({
    conversations: [{ id: 'c:1', creator: ids[0], created: 0, numMessages: 1, participants: ids.map((playerId) => ({ playerId, invited: 0, status: { kind: 'participating', started: 0 } })) }],
  });

  test('look lists a field once, with its tiles counted by state and each one in the JSON (town-ryd.2 criteria 9, 10, 13; town-ryd.3 criteria 7, 20)', async () => {
    const t = await farmers([plot(7, 3), old(8, 3), plot(7, 4, 'sown'), plot(8, 4, 'growing'), plot(9, 4, 'ripe'), plot(10, 5), plot(35, 35, 'ripe')]);
    const seen = await t.fields();
    expect(seen).toEqual([
      {
        id: 'soil:7,3',
        kind: 'tilled soil',
        state: 'tilled',
        tiles: 5,
        owner: 'Tess',
        mine: true,
        waiting: 1,
        states: { bare: 1, 'growing over': 1, sown: 1, growing: 1, ripe: 1 },
        text: 'Your field, 5 cells: 1 bare; 1 growing over; 1 growing; 1 ripe; 1 waiting for water.',
        distance: 2.24,
        direction: 'north-east',
        nearest: { x: 7, y: 4 },
        near: { id: 'copse', name: 'the copse' },
        actions: [],
        cells: expect.arrayContaining([[7, 3], [9, 4]]),
        plots: expect.arrayContaining([{ x: 8, y: 3, state: 'growing over' }, { x: 9, y: 4, state: 'ripe', crop: 'wheat' }]),
      },
      // Corner to corner: another field. The one at (35, 35) is out of view.
      expect.objectContaining({ id: 'soil:10,5', tiles: 1, states: { bare: 1 } }),
    ]);
    // In words only: no times, no yields.
    expect(JSON.stringify(seen)).not.toMatch(/\bage|left|yield/);
    // The same for every viewer.
    expect((await t.fields('Theo'))[0]).toMatchObject({ id: 'soil:7,3', tiles: 5, states: seen[0].states, owner: 'Tess', mine: false, text: "Tess's field, 5 cells: 1 bare; 1 growing over; 1 growing; 1 ripe; 1 waiting for water." });
  });

  test('look counts the tiles at each stage of wheat; an older CLI is sent sown, growing and ripe only, and no refusal names a stage (town-3fb.12 criteria 2, 6)', async () => {
    const stages = ['sown', 'sprouting', 'growing', 'tall and green', 'turning gold', 'ripe'] as const;
    const t = await farmers([plot(3, 3), ...stages.map((s, i) => plot(4 + i, 3, s))]);
    const field = async (contract: string) => (await t.on(contract)('Tess', look)).things.find((x: any) => x.kind === 'tilled soil');
    const now = await field(COINS_CONTRACT);
    for (const later of ['owner', 'mine', 'text']) expect(now).not.toHaveProperty(later);
    expect(now.tiles).toBe(7);
    expect(Object.entries(now.states)).toEqual([['bare', 1], ...stages.map((s) => [s, 1])]);
    expect(now.plots.find((p: any) => p.x === 7)).toEqual({ x: 7, y: 3, state: 'tall and green', crop: 'wheat' });
    for (const older of [FARMING_CONTRACT, DRAUGHTS_CONTRACT]) {
      const was = await field(older);
      expect(was).toMatchObject({ tiles: 7, states: { bare: 1, sown: 2, growing: 3, ripe: 1 } });
      expect(was.plots.map((p: any) => p.state).sort()).toEqual(['bare', 'growing', 'growing', 'growing', 'ripe', 'sown', 'sown']);
      expect(was.plots.find((p: any) => p.x === 7)).toEqual({ x: 7, y: 3, state: 'growing', crop: 'wheat' });
      expect(JSON.stringify(await t.on(older)('Tess', look))).not.toMatch(/sprouting|tall and green|turning gold/);
      expect({ ...was, states: 0, plots: 0 }).toEqual({ ...now, states: 0, plots: 0 });
    }
    // Wheat at any stage before ripe is refused alike, and is there to wait for from an older CLI.
    for (const stage of stages.slice(0, -1)) {
      await t.layOut([plot(5, 4, stage)]);
      expect(await t.refused(harvest)).toBe("There's no ripe crop within reach, and none in view.");
      expect(await t.now('Tess', wait, { until: 'wheat' })).toEqual({ waiting: 'until wheat is ripe' });
    }
  });

  test('there are three crops to plant; an older CLI plants wheat, and sees no crop it does not know (town-eno.9 criterion 1)', async () => {
    const t = await farmers([plot(5, 4), plotIn(8, 4, 'in flower', 'pumpkin', 'Tess')]);
    expect(await t.refused(plant)).toBe('Say what to plant. What can be planted: town plant wheat, town plant potato, town plant pumpkin.');
    expect((await t.fields())[1].plots).toEqual([{ x: 8, y: 4, state: 'in flower', crop: 'pumpkin' }]);
    const older = await t.on(FIRE_CONTRACT)('Tess', look);
    expect(older.things.find((x: any) => x.id === 'soil:8,4').plots).toEqual([{ x: 8, y: 4, state: 'growing' }]);
    expect(JSON.stringify(older)).not.toMatch(/pumpkin|in flower/);
    expect(await t.on(FIRE_CONTRACT)('Tess', plant, { crop: 'potato' }).catch((e: any) => e.data)).toBe('You can\'t plant "potato". What can be planted: town plant wheat.');
    expect(await t.on(FIRE_CONTRACT)('Tess', plant)).toEqual({ crop: 'wheat', tiles: 1, already: false });
    await t.now('Tess', stop);
    expect(await t.now('Tess', plant, { crop: 'potatoes' })).toEqual({ crop: 'potato', tiles: 1, already: false });
  });

  test('look offers plant and harvest only when I could do them now (town-ryd.3 criteria 3, 12)', async () => {
    const t = await farmers([plot(5, 4), plot(6, 4, 'ripe')]);
    const offered = async (fields: object = {}, world: object = {}) => {
      await t.patchPlayer('Tess', { position: { x: 5, y: 5 }, carrying: undefined, hunger: { value: 100 }, ...fields });
      await t.db.patch(t.worldId, { conversations: [], ...world });
      return (await t.fields())[0].actions;
    };
    expect(await offered()).toEqual(['plant wheat', 'plant potato', 'plant pumpkin', 'harvest']);
    expect((await t.on(HEALTH_CONTRACT)('Tess', look)).things.find((x: any) => x.kind === 'tilled soil').actions).toEqual(['plant', 'harvest']);
    expect(await offered({ carrying: { kind: 'wheat', count: 3 } })).toEqual(['harvest']);
    expect(await offered({ carrying: { kind: 'wheat', count: 25 } })).toEqual([]);
    expect(await offered({ carrying: { kind: 'bread', count: 1 } })).toEqual([]);
    expect(await offered({ hunger: { value: 0, level: 2, faintedFor: 90_000 } })).toEqual([]);
    expect(await offered({}, inTalk([t.idOf('Tess'), t.idOf('Theo')]))).toEqual([]);
    expect(await offered({ position: { x: 5, y: 8 } })).toEqual([]);
  });

  test('till, plant and harvest say what was started, and it shows at once, for me and for others (town-ryd.2 criteria 1, 4; town-ryd.3 criteria 5, 22)', async () => {
    const t = await farmers([plot(5, 4), plot(6, 4, 'ripe')]);
    const doing = async () => (await t.now('Tess', look)).me.doing;
    const seen = async () => (await t.now('Theo', look)).players[0].activity;
    expect(await t.now('Tess', till, { direction: 'south-west', because: 'for wheat' }).catch((e: any) => e.data)).toMatch('berry bush');
    expect(await t.now('Tess', till, { direction: 'North-West', because: 'for wheat' })).toEqual({ x: 4, y: 4, direction: 'north-west', already: false });
    expect(await doing()).toEqual({ kind: 'tilling', text: 'tilling', because: 'for wheat' });
    expect((await t.now('Tess', character)).doing).toMatchObject({ kind: 'tilling' });
    expect(await t.now('Tess', till, { direction: 'north-west' })).toMatchObject({ already: true });
    expect(await t.refused(till)).toBe("You're still tilling another cell. You're told when it's done; town stop ends it.");
    await t.engineRun();
    expect([(await doing()).kind, await seen()]).toEqual(['tilling', 'tilling']);
    expect(await t.now('Tess', plant, { crop: 'wheat' })).toEqual({ crop: 'wheat', tiles: 1, already: false });
    expect(await doing()).toEqual({ kind: 'planting', text: 'planting' });
    await t.engineRun();
    expect([await seen(), await t.now('Tess', plant, { crop: 'wheat' })]).toEqual(['planting', { crop: 'wheat', tiles: 1, already: true }]);
    expect(await t.on(HEALTH_CONTRACT)('Tess', harvest)).toEqual({ tiles: 1, already: false });
    expect(await doing()).toEqual({ kind: 'harvesting', text: 'harvesting' });
    await t.engineRun();
    expect([await seen(), await t.now('Tess', harvest)]).toEqual(['harvesting', { crop: 'wheat', tiles: 1, already: true }]);
    expect((await t.now('Theo', look)).me).not.toHaveProperty('activity');
  });

  test("water: anybody's field in reach, offered while I carry water, and shown with who watered it; not for an older CLI (town-8lk.11 criteria 4, 6, 7)", async () => {
    const t = await farmers([plot(5, 4, 'sown'), plot(6, 4, 'ripe'), plot(20, 20, 'sown')]);
    expect(await t.refused(water, {}, 'Theo')).toBe("You're not carrying any water.");
    expect((await t.fields('Theo'))[0].actions).toEqual([]);
    await t.patchPlayer('Theo', { carrying: { kind: 'water', count: 2 } });
    expect((await t.fields('Theo'))[0]).toMatchObject({ actions: ['water'], waiting: 1, text: "Tess's field, 2 cells: 1 ripe; 1 waiting for water." });
    const before = (await t.on(FIRE_CONTRACT)('Theo', look)).things.find((x: any) => x.kind === 'tilled soil');
    expect(JSON.stringify(before)).not.toMatch(/water|waiting/);
    expect(await t.on(FIRE_CONTRACT)('Theo', water).catch((e: any) => e.data)).toBe('Watering needs a newer town CLI. Update the town CLI.');
    expect(await t.now('Theo', water)).toEqual({ field: "Tess's field", tiles: 1, already: false });
    expect(await t.now('Theo', water)).toMatchObject({ already: true });
    await t.engineRun();
    expect((await t.now('Tess', look)).players[0].activity).toBe('watering');
    await t.layOut([plotOf(5, 4, watered(sow('wheat'), { character: (await t.db.get(t.worldId)).players[1].human, name: 'Theo' }), plot(5, 4).owner)]);
    expect((await t.fields())[0]).toMatchObject({ text: 'Your field, 1 cell: 1 sown, watered by Theo.', plots: [{ state: 'sown', wateredBy: 'Theo' }] });
    await t.now('Theo', stop);
    expect(await t.refused(water, {}, 'Theo')).toBe("There's no field within reach. Nearest: a field 2 cells north-west, by the copse.");
    await t.patchPlayer('Theo', { position: { x: 6, y: 5 } });
    expect(await t.refused(water, {}, 'Theo')).toBe("Nothing in Tess's field needs water now.");
    await t.patchPlayer('Theo', { position: { x: 7, y: 15 } });
    expect(await t.refused(water, {}, 'Theo')).toMatch("There's no field within reach");
  });

  test('what a field says of water, whether water is offered, and what it then does agree (town-8lk.11)', async () => {
    const t = await farmers([]);
    const growing = (x: number, water: number) => plotOf(x, 4, { is: 'growing', crop: 'wheat', age: DAY_MS / 2, water }, plot(x, 4).owner);
    const buckets = { carrying: { kind: 'water', count: 2 } };
    const [full, low] = [DAY_MS / 2, DAY_MS / 3];
    for (const [cells, says, tiles] of [
      [[growing(5, low), growing(6, full), growing(7, low)], '3 sown. 2 of the watered cells are running low.', 2],
      [[growing(5, low), plot(6, 4, 'sown')], '1 sown; 1 waiting for water. 1 of the watered cells is running low.', 2],
      [[growing(5, full), growing(6, full)], '2 sown.', 0],
      // Bare soil and a ripe crop need none.
      [[growing(5, low), plot(6, 4, 'bare'), plot(7, 4, 'ripe')], '1 bare; 1 sown; 1 ripe. 1 of the watered cells is running low.', 1],
    ] as Array<[Plot[], string, number]>) {
      await t.layOut(cells);
      await t.patchPlayer('Tess', buckets);
      expect((await t.fields())[0]).toMatchObject({ text: `Your field, ${cells.length} cells: ${says}`, actions: tiles ? ['water'] : [] });
      if (!tiles) expect(await t.refused(water)).toBe('Nothing in your field needs water now.');
      else {
        expect(await t.now('Tess', water)).toMatchObject({ field: 'your field', tiles, already: false });
        // At it already: not offered again.
        expect((await t.fields())[0].actions).toEqual([]);
        await t.now('Tess', stop);
        await t.engineRun();
      }
    }
    // The one cell that waits is being watered by another: the refusal says that, as the field still says it waits.
    await t.layOut([plot(5, 4, 'sown')]);
    await t.patchPlayer('Tess', buckets);
    await t.patchPlayer('Theo', { ...buckets, position: { x: 6, y: 5 } });
    await t.now('Theo', water);
    expect((await t.fields())[0]).toMatchObject({ waiting: 1, actions: [] });
    expect(await t.refused(water)).toBe('Every cell of your field that needs water is being watered already.');
  });

  test('of several fields in reach that the work could be on, the one I stand on or the nearest is begun, and the reply names the others and says how to choose (town-8lk.11)', async () => {
    const t = await farmers([plot(6, 4, 'sown'), plot(7, 5, 'sown', 'Theo'), plot(5, 6, 'ripe', 'Theo')], { Tess: [6, 5], Theo: [20, 20] });
    const begin = async (fn: any, own: object, soil?: Plot[], args: object = {}, contract = FIELDS_CONTRACT) => {
      if (soil) await t.layOut(soil);
      await t.patchPlayer('Tess', { carrying: undefined, ...own });
      const reply = await t.on(contract)('Tess', fn, args);
      await t.now('Tess', stop);
      await t.engineRun();
      return reply;
    };
    const buckets = { carrying: { kind: 'water', count: 2 } };
    const choose = (verb: string) => `also in reach; stand on a field to ${verb} that one.`;
    // Beside both: the ripe one needs no water, and is not named.
    expect(await begin(water, buckets)).toEqual({ field: 'your field', tiles: 1, already: false, otherFieldsText: `Theo's field is ${choose('water')}` });
    // On either, that one.
    expect(await begin(water, { ...buckets, position: { x: 7, y: 5 } })).toMatchObject({ field: "Theo's field", otherFieldsText: `Your field is ${choose('water')}` });
    expect(await begin(water, { ...buckets, position: { x: 6, y: 4 } })).toMatchObject({ field: 'your field', otherFieldsText: `Theo's field is ${choose('water')}` });
    // Only one could use water.
    expect(await begin(water, buckets, [plot(6, 4, 'sown'), plot(7, 5, 'ripe', 'Theo')])).toEqual({ field: 'your field', tiles: 1, already: false });
    // More of mine, that touch corner to corner.
    const mine = (state: 'sown' | 'bare' | 'ripe') => [plot(6, 5, state), plot(5, 4, state)];
    expect(await begin(water, { ...buckets, position: { x: 6, y: 5 } }, [...mine('sown'), plot(7, 4, 'sown', 'Theo')])).toMatchObject({ field: 'your field', otherFieldsText: `Your other field and Theo's field are ${choose('water')}` });
    expect(await begin(water, buckets, [...mine('sown'), plot(7, 4, 'sown')])).toMatchObject({ otherFieldsText: `Your other fields are ${choose('water')}` });
    // To plant and to harvest, only mine count; and an older CLI is told nothing of it.
    expect(await begin(plant, {}, [...mine('bare'), plot(7, 4, 'bare', 'Theo')], { crop: 'wheat' })).toEqual({ crop: 'wheat', tiles: 1, already: false, otherFieldsText: `Your other field is ${choose('plant')}` });
    expect(await begin(harvest, {}, mine('ripe'))).toEqual({ crop: 'wheat', tiles: 1, already: false, otherFieldsText: `Your other field is ${choose('harvest')}` });
    expect(await begin(harvest, {}, undefined, {}, HEALTH_CONTRACT)).toEqual({ tiles: 1, already: false });
  });

  test('till says how many cells it will till, and how many were asked for if that is more (town-8lk.10)', async () => {
    const t = await farmers([]);
    // Grass on four cells alone.
    const [map] = t.rows('maps');
    const path = map.bgTiles[0][6][6];
    const only = [[5, 5], [5, 4], [4, 4], [9, 9]].map(String);
    await t.db.patch(map._id, { bgTiles: [map.bgTiles[0].map((column: number[], x: number) => column.map((tile, y) => (only.includes(String([x, y])) ? tile : path)))] });
    expect(await t.on(HEALTH_CONTRACT)('Tess', till)).toEqual({ x: 5, y: 5, direction: null, already: false });
    await t.now('Tess', stop);
    expect(await t.now('Tess', till, { count: 2 })).toEqual({ x: 5, y: 5, direction: null, count: 2, already: false });
    await t.now('Tess', stop);
    expect(await t.now('Tess', till, { count: 100_000 })).toEqual({ x: 5, y: 5, direction: null, count: 3, asked: 100_000, already: false });
    await t.engineRun();
    expect(await t.now('Tess', till)).toMatchObject({ count: 3, asked: 100_000, already: true });
  });

  test('till with a box tills it, and says which cells, what is passed over and why; one cell, a count and a second time say their cells too (town-zy8.4, .5)', async () => {
    const t = await farmers([plot(6, 4), plot(9, 5, 'bare', 'Theo')]);
    const tilling = (args: object = {}) => t.on(GROUND_CONTRACT)('Tess', till, args);
    const refused = (args: object) => tilling(args).then(() => 'done', (e: any) => e.data);
    const stays = 'You are told when you stop, and why; what is tilled by then stays tilled.';
    const passed = [
      { where: '(6, 4)', why: 'your field already' },
      { where: '4-6: 8', why: "beside Theo's field, where a strip of grass stays" },
      { where: '(4, 6)', why: 'a berry bush' },
      { where: '(6, 6)', why: 'dirt path' },
    ];
    const reply = await tilling({ box: ' 4-8  4-6 ' });
    expect(reply).toEqual({
      x: 4, y: 4, direction: null, count: 9, where: '4: 4-5, 7; 5: 4-7; 6: 5, 7', passed, already: false,
      text: `You start tilling 9 cells, one after another: 4: 4-5, 7; 5: 4-7; 6: 5, 7 (rows y: columns x). Not tilled: (6, 4) is your field already; 4-6: 8 is beside Theo's field, where a strip of grass stays; (4, 6) is a berry bush; (6, 6) is dirt path. ${stays}`,
    });
    expect(await tilling({ box: '4-8 4-6' })).toMatchObject({ already: true, where: reply.where, text: `You are already tilling the box 4-8 4-6; still to till: ${reply.where} (rows y: columns x).` });
    for (const args of [{ box: '4-8 4-7' }, { count: 3 }, { direction: 'north' }]) expect(await refused(args)).toMatch(/^You're still tilling another cell/);
    await t.on(GROUND_CONTRACT)('Tess', stop);
    expect(await tilling({ box: '38-99 39' })).toMatchObject({ count: 2, where: '39: 38-39', passed: [], text: `You start tilling 2 cells, one after another: 39: 38-39 (rows y: columns x). The rest of the box is outside the town. ${stays}` });
    await t.on(GROUND_CONTRACT)('Tess', stop);
    expect(await tilling({ direction: 'west' })).toEqual({ x: 4, y: 5, direction: 'west', where: '(4, 5)', already: false, text: 'You start tilling (4, 5). You are told when it is done; if you move, talk or stop before that, no soil is made.' });
    expect(await tilling({ direction: 'west' })).toMatchObject({ already: true, text: 'You are already tilling (4, 5).' });
    await t.on(GROUND_CONTRACT)('Tess', stop);
    expect(await tilling({ count: 3 })).toEqual({ x: 5, y: 5, direction: null, count: 3, already: false, text: `You start tilling 3 cells, one after another, from (5, 5). ${stays}` });
    expect(await tilling({ count: 3 })).toMatchObject({ already: true, text: 'You are already tilling 3 cells.' });
    await t.on(GROUND_CONTRACT)('Tess', stop);
    // Refused, with the reason.
    expect(await refused({ box: '6 4' })).toBe('Nothing in the box 6 4 can be tilled. Not tilled: (6, 4) is your field already.');
    expect(await refused({ box: '40-44 2' })).toBe('That box is outside the town, which is the box 0-39 0-39: x first, then y.');
    expect(await refused({ box: '8-4 2' })).toBe('"8-4 2" is no box of cells. A box is x first, then y: town till 38-42 20-22; one cell is town till 38 20.');
    for (const other of [{ count: 2 }, { direction: 'north' }]) expect(await refused({ box: '4 4', ...other })).toBe('Say a box of cells to till, how many, or the direction of one: only one of these.');
    expect(await t.refused(till, { box: '4 4' })).toBe('Tilling a box of cells needs a newer town CLI. Update the town CLI.');
  });

  test('a box of the whole town, from the command to what is saved: the answer, the job and the soil stay small (town-zy8.5)', async () => {
    const t = await farmers([]);
    const reply = await t.on(GROUND_CONTRACT)('Tess', till, { box: '0-39 0-39' });
    // All but the bush and the path.
    expect(reply).toMatchObject({ count: 1598, passed: [{ where: '(4, 6)', why: 'a berry bush' }, { where: '(6, 6)', why: 'dirt path' }] });
    expect(JSON.stringify(reply).length).toBeLessThan(700);
    const saved = async () => (await t.db.get(t.worldId)).players.find((p: any) => p.id === t.idOf('Tess')).tilling;
    // Saved, and loaded again, by each step of the engine. The time that a cell and the way to it take is left out.
    const STEPS = 45;
    await t.engineRun();
    for (let i = 0; i < STEPS; i++) {
      const tilling = await saved();
      await t.patchPlayer('Tess', { position: { x: tilling.x, y: tilling.y }, pathfinding: undefined, energy: undefined, tilling: { ...tilling, left: 0 } });
      await t.engineRun();
      expect(JSON.stringify(await saved()).length).toBeLessThan(300);
    }
    expect((await saved()).run).toMatchObject({ count: 1598, done: STEPS });
    const cells = t.rows('soilBlocks').reduce((n, row) => n + row.plots.length, 0);
    expect(cells).toBe(STEPS);
    expect(await t.on(GROUND_CONTRACT)('Tess', till, { box: '0-39 0-39' })).toMatchObject({ already: true, count: 1598 });
  }, 60_000);

  test('a tool that lies there is told of as a tool, and as no stack of one', async () => {
    const t = await farmers([]);
    await t.db.patch(t.worldId, { stacks: [{ id: 'stack:4,5', kind: 'wooden hoe', count: 1, x: 4, y: 5 }, { id: 'stack:9,5', kind: 'wooden axe', count: 1, x: 9, y: 5 }] });
    const refused = (fn: any, args: object) => t.on(GROUND_CONTRACT)('Tess', fn, args).then(() => 'done', (e: any) => e.data);
    expect(await refused(till, { direction: 'west' })).toBe("There's a wooden hoe on the cell to the west: a cell holding a tool can't be tilled.");
    expect(await refused(till, { box: '4 5' })).toBe('Nothing in the box 4 5 can be tilled. Not tilled: (4, 5) is under a wooden hoe.');
    expect(await refused(grab, { kind: 'wooden axe' })).toMatch(/ Nearest: a wooden axe at \(9, 5\)\.$/);
  });

  test('till is refused with the reason (town-ryd.2 criteria 3, 7)', async () => {
    const t = await farmers([plot(5, 4)]);
    await t.db.patch(t.worldId, { stacks: [{ id: 'stack:4,5', kind: 'wheat', count: 12, x: 4, y: 5 }] });
    const tilling = (direction?: string) => t.refused(till, direction ? { direction } : {});
    expect(await tilling('north')).toBe('The cell to the north is tilled soil already.');
    expect(await tilling('west')).toBe("There's a stack of 12 wheat on the cell to the west: a cell holding a stack can't be tilled.");
    expect(await tilling('south-west')).toBe('The cell to the south-west is part of a berry bush. Only plain grass can be tilled.');
    expect(await tilling('south-east')).toBe("The cell to the south-east isn't plain grass (dirt path). Only plain grass can be tilled.");
    expect(await tilling('up')).toMatch(/^"up" is no direction\. Directions: east, /);
    await t.patchPlayer('Tess', { position: { x: 0, y: 0 } });
    expect(await tilling('north')).toBe('The cell to the north is outside the town.');
    await t.patchPlayer('Tess', { position: { x: 5, y: 5 }, carrying: { kind: 'bread', count: 2 } });
    expect(await tilling()).toBe("You need your hands free to till, and you're carrying 2 bread. town drop puts it down.");
    await t.patchPlayer('Tess', { carrying: undefined, hunger: { value: 0, level: 2, faintedFor: 90_000 } });
    expect(await tilling()).toBe("You have fainted from hunger and can't till until you come round, after a while.");
    await t.patchPlayer('Tess', { hunger: { value: 100 } });
    await t.db.patch(t.worldId, inTalk([t.idOf('Tess'), t.idOf('Theo')]));
    for (const [fn, what] of [[till, 'till'], [plant, 'plant'], [harvest, 'harvest']] as const) {
      expect(await t.refused(fn)).toBe(`You can't ${what} while you're in a conversation. Leave it first.`);
    }
  });

  test('two players at one tile before the engine has applied the first: the second is refused, until the first stops (town-ryd.2 criterion 19)', async () => {
    const t = await farmers([]);
    await t.now('Tess', till, { direction: 'east' });
    expect(await t.refused(till, { direction: 'west' }, 'Theo')).toBe('Tess is tilling the cell to the west.');
    await t.now('Tess', stop);
    expect(await t.now('Theo', till, { direction: 'west' })).toMatchObject({ x: 6, y: 5 });
  });

  test('commands are answered on what the ones before them leave', async () => {
    const t = await farmers([plot(5, 4)]);
    await t.patchPlayer('Tess', { carrying: { kind: 'bread', count: 2 } });
    expect(await t.refused(plant, { crop: 'wheat' })).toBe("You need your hands free to plant, and you're carrying 2 bread. town drop puts it down.");
    await t.now('Tess', drop);
    expect(await t.now('Tess', plant, { crop: 'wheat' })).toMatchObject({ tiles: 1 });
    await t.now('Tess', grab);
    expect(await t.refused(till)).toMatch('You need your hands free to till');
  });

  test('plant and harvest are refused with the reason, pointing only at what is in view (town-ryd.3 criteria 4, 14, 23)', async () => {
    const t = await farmers([plot(5, 2, 'ripe'), plot(5, 1), plot(35, 35), plot(36, 35, 'ripe')]);
    expect(await t.refused(plant, { crop: 'wheat' })).toBe("There's no bare soil within reach. Nearest: bare soil 4 cells north, by the copse.");
    expect(await t.refused(harvest)).toBe("There's no ripe crop within reach. Nearest: a ripe crop 3 cells north, by the copse.");
    expect(await t.refused(plant, { crop: 'rocks' })).toBe('You can\'t plant "rocks". What can be planted: town plant wheat, town plant potato, town plant pumpkin.');
    // There is a field in the town, out of view: not a word of it.
    await t.patchPlayer('Tess', { position: { x: 5, y: 20 } });
    expect(await t.refused(plant, { crop: 'wheat' })).toBe("There's no bare soil within reach, and none in view.");
    expect(await t.refused(harvest)).toBe("There's no ripe crop within reach, and none in view.");
    expect(await t.refused(moveTo, { target: 'soil' })).toBe("You can't see any tilled soil from here.");
    const carrying = async (kind: string, count: number) => (await t.patchPlayer('Tess', { position: { x: 5, y: 3 }, carrying: { kind, count } }), t.refused(harvest));
    expect(await carrying('bread', 2)).toBe("You're carrying 2 bread, and you can carry only one kind of thing at a time. town drop puts it down.");
    expect(await carrying('wheat', 25)).toBe('Your arms are full: 25 wheat is as much as you can carry.');
    await t.layOut([plot(5, 2, 'ripe'), plot(4, 2), plot(6, 2)]);
    expect(await carrying('wheat', 24)).toBe("You're carrying 24 wheat, and your arms have no room for more. town drop puts it down.");
  });

  test('move walks to what plant, harvest and water say is nearest, by the name they give it: of my own soil, though another\'s is nearer', async () => {
    const t = await farmers([plot(5, 8, 'ripe', 'Theo'), plot(6, 8, 'bare', 'Theo'), ...[10, 11, 12].map((y) => plot(12, y, 'sown')), plot(12, 13), plot(12, 14, 'ripe')]);
    const walk = async (fn: any, args: object = {}) => {
      const nearest = /(?:Nearest: |Your )(.+?) (?:is )?\d+ cells/.exec(await t.refused(fn, args))![1];
      const { destination } = await t.now('Tess', moveTo, { target: nearest });
      await t.patchPlayer('Tess', { position: destination });
      return [nearest, await t.now('Tess', fn, args).then((r: any) => r.already, (e: any) => e.data)];
    };
    expect(await walk(water)).toEqual(['field', "You're not carrying any water."]);
    await t.patchPlayer('Tess', { position: { x: 5, y: 5 } });
    expect(await walk(plant, { crop: 'wheat' })).toEqual(['bare soil', false]);
    await t.now('Tess', stop);
    await t.patchPlayer('Tess', { position: { x: 5, y: 5 } });
    expect(await walk(harvest)).toEqual(['a ripe crop', false]);
    await t.patchPlayer('Tess', { position: { x: 5, y: 30 } });
    expect(await t.refused(moveTo, { target: 'bare soil' })).toBe("You can't see any bare soil of yours from here.");
  });

  test('move to tilled soil walks to the nearest field in view (town-ryd.2 criterion 14)', async () => {
    const t = await farmers([plot(5, 13), plot(11, 5), plot(35, 35)]);
    expect(await t.now('Tess', moveTo, { target: 'the field' })).toMatchObject({ kind: 'thing', name: 'the tilled soil', thingId: 'soil:11,5', already: false });
    // Their own before a nearer one of someone else's; a refusal points to the same.
    await t.layOut([plot(8, 5, 'bare', 'Theo'), plot(11, 5)]);
    expect(await t.now('Tess', moveTo, { target: 'tilled soil' })).toMatchObject({ thingId: 'soil:11,5' });
    expect(await t.refused(water)).toMatch(/^There's no field within reach\. Your field is 6 cells east/);
    expect((await t.now('Tess', look)).me.doing.text).toBe('walking to the tilled soil by the copse');
  });

  test('wait until wheat needs wheat growing in view (town-ryd.3 criterion 21)', async () => {
    const t = await farmers([plot(5, 3), plot(35, 35, 'growing')]);
    expect(await t.refused(wait, { until: 'wheat' })).toBe('No growing wheat is in view to wait for.');
    await t.layOut([plot(5, 3, 'sown')]);
    expect(await t.now('Tess', wait, { until: 'wheat' })).toEqual({ waiting: 'until wheat is ripe' });
    await t.layOut([plot(5, 3, 'ripe')]);
    expect(await t.refused(wait, { until: 'wheat' })).toBe('There is ripe wheat in view now.');
    // Convex refuses what the arguments don't name: no crop since can be waited for (town-3fb.12).
    const until: Array<{ value: string }> = JSON.parse((wait as any).exportArgs()).value.until.fieldType.value;
    expect(until.map(({ value }) => value).filter((value) => Object.keys(CROPS).includes(value))).toEqual(['wheat']);
  });

  test('tilled soil is explained once, when it first comes into view (town-ryd.2 criterion 15)', async () => {
    const t = await farmers([plot(5, 3)], { Tess: [5, 5] });
    const id = t.idOf('Tess');
    const world = await t.db.get(t.worldId);
    const effects = async (contract: string) => {
      const fainted = makeEvent({ kind: 'fainted', playerId: id, wakesIn: 1 }, [id]);
      await appendEvents(t.db as any, t.worldId, [fainted], () => world.players[0].human, scorer(t.db as any, t.worldId, world, Date.now()));
      const r = await t.on(contract)('Tess', listen, { listener: 'w', follow: false, observe: true });
      await t.on(contract)('Tess', listen, { listener: 'w', follow: false, observe: true, done: true, after: r.upTo, afterWorld: r.worldId });
      return r.wake.effects.filter((e: string) => /soil/i.test(e));
    };
    expect(await effects(REST_CONTRACT)).toEqual([]);
    expect(await effects(FARMING_CONTRACT)).toEqual([
      'Tilled soil is ground where wheat can grow: next to it, town plant sows the bare tiles and town harvest reaps the ripe ones into your arms. Soil with nothing planted in it turns back to grass after a while.',
    ]);
    expect(await effects(FARMING_CONTRACT)).toEqual([]);
  });

  test('a CLI from before farming is told nothing of it, and cannot farm (town-ryd.2 criterion 21, town-ryd.3 criterion 26)', async () => {
    const t = await farmers([plot(5, 4), plot(6, 4, 'ripe', 'Theo')]);
    await t.now('Theo', harvest);
    await t.engineRun();
    for (const older of [REST_CONTRACT, contract]) {
      const as = t.on(older);
      const seen = await as('Tess', look);
      expect(seen.things.map((x: any) => x.kind)).toEqual(['berry bush']);
      expect(JSON.stringify([seen, await as('Tess', character)])).not.toMatch(/soil|wheat|harvest|activity/);
      for (const fn of [till, plant, harvest]) await expect(as('Tess', fn)).rejects.toThrow('Farming needs a newer town CLI. Update the town CLI.');
      await expect(as('Tess', wait, { until: 'wheat' })).rejects.toThrow('Farming needs a newer town CLI');
      await expect(as('Tess', moveTo, { target: 'field' })).rejects.toThrow("You can't see field from here. In view:");
    }
  });

  test('a host sets the soil of a tile, or of a rectangle, where it can be tilled (town-ryd.2 criterion 22, town-ryd.3 criterion 27)', async () => {
    const t = await farmers([plot(6, 5, 'ripe')]);
    const set = (args: object) => (setSoil as any)._handler({ db: t.db }, args);
    // Of the nine, one is a path and one a bush.
    expect(await set({ x: 4, y: 4, x1: 6, y1: 6, state: 'growing' })).toEqual({ tiles: 7 });
    await set({ x: 6, y: 5, state: 'none' });
    await set({ x: 5, y: 5, state: 'ripe', crop: 'wheat' });
    await t.engineRun();
    expect((await t.fields())[0]).toMatchObject({ tiles: 6, states: { growing: 5, ripe: 1 } });
    await set({ x: 5, y: 5, state: 'turning gold' });
    await t.engineRun();
    expect((await t.on(COINS_CONTRACT)('Tess', look)).things.find((x: any) => x.kind === 'tilled soil').states).toEqual({ growing: 5, 'turning gold': 1 });
    await expect(set({ x: 6, y: 6, state: 'bare' })).rejects.toThrow('Nothing from (6, 6) to (6, 6) is plain grass that can be tilled');
    await expect(set({ x: 5, y: 5, state: 'sown', crop: 'rocks' })).rejects.toThrow('No such crop: rocks. Crops: wheat');
  });
});

describe('water, milling and bread (town-ryd.4, town-ryd.5, town-ryd.6)', () => {
  const water = { kind: 'water', count: 2 };
  const flour = (count: number) => ({ kind: 'flour', count });
  const waterTile = Number(Object.entries(TILE_CLASS).find(([, c]) => c === 'water.open')![0]);
  // Tess at (5, 5) and Theo at (7, 5) in a meadow, on the contract that knows about farming, with
  // the things a test puts there. `pond`: a cell of open water, part of the pond.
  const bakers = async (opts: { things?: object[]; states?: object[]; stacks?: object[]; pond?: [number, number]; at?: Record<string, [number, number]> } = {}) => {
    const { things = [], states = [], stacks = [], pond, at = { Tess: [5, 5], Theo: [7, 5] } } = opts;
    const t = await town([]);
    const layer = (fill: number) => Array.from({ length: 40 }, () => Array(40).fill(fill));
    const [ground, objects] = [layer(1), layer(-1)];
    if (pond) [ground[pond[0]][pond[1]], objects[pond[0]][pond[1]]] = [waterTile, 1];
    const named = (id: string, name: string, cells: number[][]) => ({ id, name, classId: '', description: '', height: 0, blocksSight: false, cells });
    const places = [named('copse', 'the copse', [[5, 1]]), named('west-windmill', 'the windmill', [[30, 5]]), ...(pond ? [named('pond', 'the pond', [pond])] : [])];
    await t.db.insert('maps', { worldId: t.worldId, width: 40, height: 40, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [ground], objectTiles: [objects], animatedSprites: [], places, things });
    for (const name of Object.keys(at)) await t.joinAs(name);
    await t.engineStep();
    for (const [name, [x, y]] of Object.entries(at)) await t.patchPlayer(name, { position: { x, y }, lastInput: Date.now() + 3_600_000 });
    await t.db.patch(t.worldId, { things: states, stacks, rents: feesPaid(t.rows('characters').map((c) => c._id as string)) });
    const on = (contract: string) => (name: string, fn: any, args: object = {}) => t.as(name, fn, { contract, ...args });
    const now = on(FARMING_CONTRACT);
    const refused = (fn: any, args: object = {}, name = 'Tess') => now(name, fn, args).then(() => 'done', (e: any) => e.data);
    const thing = async (id: string, name = 'Tess') => (await now(name, look)).things.find((x: any) => x.id === id);
    const carrying = (kind?: string, count = 1, extra: object = {}) => t.patchPlayer('Tess', { carrying: kind && { kind, count, ...extra } });
    // The world's things as the engine has saved them.
    const saved = async () => (await t.db.get(t.worldId)).things;
    return { ...t, on, now, refused, thing, carrying, saved };
  };
  const barrel = (n: number, x: number, y: number) => ({ id: `barrel:${n}`, kind: 'barrel', cells: [[x, y]] });
  const oven = (x: number, y: number) => ({ id: 'oven:1', kind: 'oven', cells: [[x, y]] });
  const mill1 = (x: number, y: number) => ({ id: 'windmill:west', kind: 'windmill', cells: [[x, y]] });
  const bush = (x: number, y: number) => ({ id: 'bush:1', kind: 'berry bush', cells: [[x, y]] });
  const loaf = (count: number, x: number, y: number, extra: object = {}) => ({ id: `stack:${x},${y}`, kind: 'bread', count, x, y, ...extra });
  const inTalk = (ids: string[]) => ({
    conversations: [{ id: 'c:1', creator: ids[0], created: 0, numMessages: 1, participants: ids.map((playerId) => ({ playerId, invited: 0, status: { kind: 'participating', started: 0 } })) }],
  });

  test('open water is listed once, with grab when I am next to it with a hand free; grab fills both buckets, and drop tips them out (town-ryd.4 criteria 1 to 7)', async () => {
    const t = await bakers({ pond: [5, 4], at: { Tess: [5, 8], Theo: [30, 30] } });
    const seen = async () => (await t.now('Tess', look)).things;
    expect(await seen()).toEqual([
      { id: 'water:5,4', kind: 'water', distance: 4, direction: 'north', nearest: { x: 5, y: 4 }, near: { id: 'pond', name: 'the pond' }, actions: [], cells: [[5, 4]] },
    ]);
    expect(await t.refused(grab, { kind: 'water' })).toBe("There's no water within reach. Nearest: water 4 cells north, by the pond.");
    expect(await t.now('Tess', moveTo, { target: 'the water' })).toMatchObject({ kind: 'thing', name: 'the water', destination: { x: 5, y: 5 } });
    expect((await t.now('Tess', look)).me.doing.text).toBe('walking to the water by the pond');
    await t.engineRun();
    await t.patchPlayer('Tess', { position: { x: 5, y: 5 }, pathfinding: undefined });
    expect((await seen())[0].actions).toEqual(['grab']);
    // With nothing else to take, grab alone means the water.
    expect(await t.now('Tess', grab)).toEqual({ kind: 'water', taken: 2, holding: water });
    expect([(await seen())[0].actions, (await t.now('Tess', look)).me.carrying]).toEqual([[], water]);
    expect(await t.refused(grab, { kind: 'water' })).toBe('Your hands are full: 2 water is as much as you can carry.');
    expect(await t.now('Tess', drop)).toEqual({ kind: 'water', put: 2, onTile: 0, holding: null, spilled: true, text: 'You tipped out 2 water: it is gone.' });
    await t.engineRun();
    expect((await t.db.get(t.worldId)).stacks ?? []).toEqual([]);
    await t.carrying('wheat', 3);
    expect(await t.refused(grab, { kind: 'water' })).toBe("You're carrying 3 wheat, and you can carry only one kind of thing at a time. town drop puts it down.");
    await t.carrying('water', 1);
    expect(await t.refused(till)).toBe("You need your hands free to till, and you're carrying 1 water. town drop tips it out.");
    // Holding one bucket, grab fills the other.
    expect(await t.now('Tess', grab)).toMatchObject({ taken: 1, holding: water });
    // Theo sees none: not a word of where it is.
    expect(await t.refused(grab, { kind: 'water' }, 'Theo')).toBe("There's no water within reach, and none in view.");
    expect(await t.refused(moveTo, { target: 'water' }, 'Theo')).toBe("You can't see any water from here.");
  });

  test('a stack within reach is what grab alone takes, unless I carry water already (town-ryd.4 criteria 1, 2)', async () => {
    const t = await bakers({ pond: [5, 4], stacks: [{ id: 'stack:5,6', kind: 'wheat', count: 3, x: 5, y: 6 }] });
    await t.carrying('water', 1);
    expect(await t.now('Tess', grab)).toMatchObject({ kind: 'water', taken: 1 });
    await t.engineRun();
    await t.carrying();
    expect(await t.now('Tess', grab)).toMatchObject({ kind: 'wheat', taken: 3 });
  });

  test('sleeping and leaving with water say that it is spilled (town-ryd.4 criterion 6)', async () => {
    const t = await bakers();
    await t.patchPlayer('Tess', { carrying: water, energy: { value: 30, level: 1 } });
    await t.patchPlayer('Theo', { carrying: water });
    const spilled = { dropped: water, spilled: true, droppedText: 'You spilled 2 water.' };
    expect(await t.now('Tess', sleep)).toMatchObject(spilled);
    expect(await t.now('Theo', leaveWorld)).toEqual(spilled);
  });

  test('barrels are listed one by one with how full they look, and grab and put only when I could do them now (town-ryd.4 criteria 15 to 17)', async () => {
    const t = await bakers({ things: [barrel(1, 5, 4), barrel(2, 5, 9)], states: [{ id: 'barrel:1', water: 25 }, { id: 'barrel:2', water: 3 }] });
    const near = async () => (await t.thing('barrel:1')).actions;
    expect([await t.thing('barrel:1'), await t.thing('barrel:2')]).toMatchObject([{ kind: 'barrel', state: 'full', actions: ['grab'] }, { state: 'some water', actions: [] }]);
    expect(JSON.stringify((await t.now('Tess', look)).things)).not.toMatch(/25|"water":/);
    await t.carrying('water', 1);
    expect(await near()).toEqual(['grab']);
    await t.db.patch(t.worldId, { things: [{ id: 'barrel:1', water: 5 }] });
    expect(await near()).toEqual(['grab', 'put']);
    await t.carrying('water', 2);
    expect(await near()).toEqual(['put']);
    await t.carrying('wheat', 2);
    expect(await near()).toEqual([]);
    await t.patchPlayer('Tess', { carrying: water, hunger: { value: 0, level: 2, faintedFor: 90_000 } });
    expect(await near()).toEqual([]);
  });

  test('put and grab at a barrel say how many, and how full it looks after; two players at one are served in order (town-ryd.4 criteria 9, 10, 15, 22)', async () => {
    const t = await bakers({ things: [barrel(1, 6, 5)], states: [{ id: 'barrel:1', water: 24 }] });
    await t.carrying('water', 2);
    expect(await t.now('Tess', put)).toEqual({ kind: 'water', put: 1, into: 'barrel', state: 'full', holding: { kind: 'water', count: 1 } });
    expect(await t.refused(put)).toBe('Nothing within reach has room for more water.');
    expect(await t.refused(put, { kind: 'barrel' })).toBe('No barrel within reach has room for more water.');
    expect(await t.now('Theo', grab, { kind: 'water' })).toEqual({ kind: 'water', taken: 2, holding: water, from: 'barrel', state: 'nearly full' });
    expect(await t.now('Tess', put, { kind: 'the barrel', count: 1 })).toMatchObject({ put: 1, state: 'nearly full', holding: null });
    await t.engineRun();
    expect(await t.saved()).toEqual([{ id: 'barrel:1', water: 24 }]);
    await t.db.patch(t.worldId, { things: [{ id: 'barrel:1', water: 1 }] });
    expect(await t.now('Tess', grab)).toMatchObject({ taken: 1, state: 'empty' });
    await t.patchPlayer('Theo', { carrying: undefined });
    expect(await t.refused(grab, { kind: 'water' }, 'Theo')).toBe("There's no water within reach, and none in view.");
  });

  test('next to a barrel and open water, the nearest fills the buckets, ties north first (town-ryd.4 criterion 10)', async () => {
    const states = [{ id: 'barrel:1', water: 9 }];
    const from = async (pond: [number, number], at: [number, number]) => (await (await bakers({ pond, things: [barrel(1, ...at)], states })).now('Tess', grab, { kind: 'water' })).from ?? 'open water';
    expect(await from([5, 4], [6, 6])).toBe('open water');
    expect(await from([6, 6], [5, 6])).toBe('barrel');
    expect(await from([5, 6], [5, 4])).toBe('barrel');
    expect(await from([5, 4], [5, 6])).toBe('open water');
  });

  test('put is refused with the reason, and never points out of view (town-ryd.4 criteria 9c, 12, 19)', async () => {
    const t = await bakers({ things: [barrel(1, 5, 9), oven(35, 35)] });
    expect(await t.refused(put)).toBe("You're not carrying anything.");
    await t.carrying('water', 2);
    expect(await t.refused(put)).toBe("There's nothing that takes water within reach. Nearest: a barrel 4 cells south, by the copse. town drop tips it out.");
    expect(await t.refused(put, { kind: 'oven' })).toBe("There's no oven within reach, and none in view. town drop tips it out.");
    expect(await t.refused(put, { count: 3 })).toBe("You're carrying only 2 water.");
    expect(await t.refused(put, { kind: 'rocks' })).toBe('"rocks" is nothing you can put things into.');
    // Flour, with an oven somewhere: not a word of it.
    await t.carrying('flour', 3);
    expect(await t.refused(put)).toBe("There's nothing that takes flour within reach. town drop puts it down.");
    await t.patchPlayer('Tess', { position: { x: 5, y: 8 } });
    for (const kind of ['wheat', 'flour', 'bread']) {
      await t.carrying(kind, 1);
      expect(await t.refused(put)).toBe(`A barrel takes only water, and you're carrying 1 ${kind}. town drop puts it down.`);
    }
  });

  test('with a barrel and an oven in reach, put with water must say which, and prints each command that works (town-ryd.4 criterion 9b, town-ryd.6 criterion 2)', async () => {
    const t = await bakers({ things: [barrel(1, 5, 4), oven(6, 6)], states: [readyOven({ flour: 2 })] });
    await t.carrying('water', 2);
    expect(await t.refused(put)).toBe('More than one thing within reach takes water. Say which: town put barrel, town put oven.');
    expect(await t.refused(put, { count: 1 })).toMatch('Say which: town put barrel 1, town put oven 1.');
    expect([(await t.thing('barrel:1')).actions, (await t.thing('oven:1')).actions]).toEqual([['put barrel'], ['put oven']]);
    expect(await t.now('Tess', put, { kind: 'oven' })).toEqual({ kind: 'water', put: 2, into: 'oven', state: 'ready to bake', holding: null });
    // Flour goes only in the oven, so its name is not needed.
    await t.engineRun();
    await t.carrying('flour', 4);
    expect((await t.thing('oven:1')).actions).toEqual(['put']);
    expect(await t.now('Tess', put, { count: 3 })).toMatchObject({ into: 'oven', put: 3, holding: flour(1) });
  });

  test('a windmill offers mill only to one next to it with wheat; milling shows at once, for me and for others (town-ryd.5 criteria 2, 4, 7, 12, 13)', async () => {
    const t = await bakers({ things: [mill1(5, 4)] });
    expect(await t.thing('windmill:west')).toEqual({ id: 'windmill:west', kind: 'windmill', distance: 1, direction: 'north', nearest: { x: 5, y: 4 }, near: { id: 'copse', name: 'the copse' }, actions: [], cells: [[5, 4]] });
    await t.carrying('wheat', 12);
    expect((await t.thing('windmill:west')).actions).toEqual(['mill']);
    expect((await t.thing('windmill:west', 'Theo')).actions).toEqual([]);
    expect(await t.now('Tess', mill, { because: 'for flour' })).toEqual({ count: 12, already: false });
    const both = async () => [(await t.now('Tess', look)).me.doing, (await t.now('Theo', look)).players[0].activity];
    expect(await both()).toEqual([{ kind: 'milling', text: 'milling', because: 'for flour' }, 'milling']);
    await t.engineRun();
    expect(await both()).toEqual([{ kind: 'milling', text: 'milling', because: 'for flour' }, 'milling']);
    expect(await t.now('Tess', mill)).toEqual({ count: 12, already: true });
    expect(await t.now('Theo', moveTo, { target: 'windmill' })).toMatchObject({ kind: 'thing', name: 'a windmill' });
  });

  test('mill is refused with the reason, pointing only at a windmill in view (town-ryd.5 criteria 11, 15)', async () => {
    const t = await bakers({ things: [mill1(30, 5)], at: { Tess: [25, 5], Theo: [2, 38] } });
    await t.carrying('wheat', 3);
    expect(await t.refused(mill)).toBe("There's no windmill within reach. Nearest: the windmill 5 cells east.");
    expect(await t.refused(mill, {}, 'Theo')).toBe("There's no windmill within reach, and none in view.");
    expect(await t.refused(moveTo, { target: 'windmill' }, 'Theo')).toBe("You can't see a windmill from here.");
    await t.patchPlayer('Tess', { position: { x: 29, y: 5 }, carrying: undefined });
    expect(await t.refused(mill)).toBe("You're not carrying any wheat.");
    await t.carrying('flour', 3);
    expect(await t.refused(mill)).toBe("You're carrying 3 flour, and a windmill grinds only wheat.");
  });

  test('an oven says what is in it in words, and offers put and bake only when I could do them now (town-ryd.6 criteria 4, 25)', async () => {
    const t = await bakers({ things: [oven(6, 4)] });
    const seen = async (state?: object) => {
      if (state) await t.db.patch(t.worldId, { things: [{ id: 'oven:1', burnsFor: 9_000_000, ...state }] });
      const { state: word, actions } = await t.thing('oven:1');
      return [word, actions];
    };
    expect(await seen()).toEqual(['empty', []]);
    expect(await seen({ flour: 3 })).toEqual(['has flour, no water', []]);
    expect(await seen({ water: 3 })).toEqual(['has water, no flour', []]);
    expect(await seen({ flour: 3, water: 3 })).toEqual(['ready to bake', ['bake']]);
    await t.carrying('flour', 2);
    expect(await seen()).toEqual(['ready to bake', ['put']]);
    expect(await seen({ flour: 25, water: 3 })).toEqual(['ready to bake', []]);
    await t.carrying('bread', 5);
    expect(await seen()).toEqual(['ready to bake', []]);
    await t.carrying();
    await t.now('Theo', bake, { count: 2 });
    expect(await seen()).toEqual(['baking', []]);
  });

  test('bake says what was started and shows at once; the second baker, and every other refusal, gets the reason (town-ryd.6 criteria 5, 7, 8, 9, 27)', async () => {
    const t = await bakers({ things: [oven(6, 4)], at: { Tess: [5, 5], Theo: [7, 5], Una: [6, 10], Vic: [30, 30] } });
    const holding = (held: object) => t.db.patch(t.worldId, { things: [readyOven(held)] });
    await holding({});
    expect(await t.refused(bake)).toBe('This oven has no flour and no water in it.');
    await holding({ flour: 3 });
    expect(await t.refused(bake)).toBe('This oven has no water in it.');
    await holding({ water: 3 });
    expect(await t.refused(bake)).toBe('This oven has no flour in it.');
    await holding({ flour: 3, water: 3 });
    await t.carrying('wheat', 3);
    expect(await t.refused(bake)).toBe("You're carrying 3 wheat, and what you bake goes into your arms, which hold only one kind of thing at a time. town drop puts it down.");
    await t.carrying('bread', 5);
    expect(await t.refused(bake)).toBe('Your arms are full: 5 bread is as much as you can carry.');
    await t.carrying();
    expect(await t.refused(bake, { count: 0 })).toMatch('whole number');
    expect(await t.now('Tess', bake, { count: 2 })).toEqual({ count: 2, already: false });
    expect(await t.refused(bake, {}, 'Theo')).toBe('Tess is baking at this oven.');
    expect(await t.now('Tess', bake)).toEqual({ count: 2, already: true });
    expect([(await t.now('Tess', look)).me.doing.text, (await t.now('Theo', look)).players.find((p: any) => p.name === 'Tess').activity]).toEqual(['baking', 'baking']);
    // Stopped before the engine has taken it in, the oven is free.
    await t.now('Tess', stop);
    expect(await t.now('Theo', bake)).toEqual({ count: null, already: false });
    expect(await t.refused(bake, {}, 'Una')).toBe("There's no oven within reach. Nearest: an oven 6 cells north, by the copse.");
    expect(await t.refused(bake, {}, 'Vic')).toBe("There's no oven within reach, and none in view.");
  });

  // Pinned before baking became a declared command and a row of the recipes; what is recorded of it is in
  // convex/aiTown/baking.test.ts.
  test('baking, pinned: what a player is answered, and what is said of the baker (town-8lk.4)', async () => {
    const t = await bakers({ things: [oven(6, 4)], at: { Tess: [5, 5], Theo: [7, 5], Una: [6, 10], Vic: [30, 30] } });
    const holding = (held: object) => t.db.patch(t.worldId, { things: [readyOven(held)] });
    const reasons: string[] = [];
    for (const held of [{}, { flour: 3 }, { water: 3 }]) {
      await holding(held);
      reasons.push(await t.refused(bake));
    }
    expect(reasons).toEqual(['This oven has no flour and no water in it.', 'This oven has no water in it.', 'This oven has no flour in it.']);
    await holding({ flour: 3, water: 3 });
    await t.carrying('wheat', 3);
    expect(await t.refused(bake)).toBe("You're carrying 3 wheat, and what you bake goes into your arms, which hold only one kind of thing at a time. town drop puts it down.");
    await t.carrying('bread', 5);
    expect(await t.refused(bake)).toBe('Your arms are full: 5 bread is as much as you can carry.');
    await t.carrying();
    expect(await t.refused(bake, { count: 0 })).toBe('Give a whole number of at least 1, or none for all of it.');
    expect(await t.refused(bake, {}, 'Una')).toBe("There's no oven within reach. Nearest: an oven 6 cells north, by the copse.");
    expect(await t.refused(bake, {}, 'Vic')).toBe("There's no oven within reach, and none in view.");
    expect(await t.on(REST_CONTRACT)('Tess', bake).catch((e: any) => e.data)).toBe('Farming needs a newer town CLI. Update the town CLI.');
    const seen = async () => [(await t.now('Tess', look)).me.doing, (await t.now('Theo', look)).players.find((p: any) => p.name === 'Tess').activity, (await t.thing('oven:1')).state, (await t.thing('oven:1', 'Theo')).actions];
    expect((await seen()).slice(1)).toEqual([undefined, 'ready to bake', ['bake']]);
    expect(await t.now('Tess', bake, { count: 2, because: 'supper' })).toEqual({ count: 2, already: false });
    const baking = [{ kind: 'baking', text: 'baking', because: 'supper' }, 'baking', 'baking', []];
    expect(await seen()).toEqual(baking);
    expect(await t.refused(bake, {}, 'Theo')).toBe('Tess is baking at this oven.');
    expect(await t.now('Tess', bake)).toEqual({ count: 2, already: true });
    await t.engineRun();
    expect(await seen()).toEqual(baking);
    // Out cold, or in a conversation.
    await t.now('Tess', stop);
    expect(await t.now('Theo', bake)).toEqual({ count: null, already: false });
    await t.db.patch(t.worldId, inTalk([t.idOf('Tess'), t.idOf('Theo')]));
    expect(await t.refused(bake)).toBe('You are baking, which goes on while you talk. To begin anything else, leave the conversation first.');
    await t.db.patch(t.worldId, { conversations: [] });
    await t.patchPlayer('Tess', { sleep: { on: 'ground', since: 0 }, energy: { value: 50 } });
    expect(await t.refused(bake)).toBe("You are asleep and can't bake. town stop wakes you.");
  });

  test('neither mill nor bake while out cold or in a conversation (town-ryd.5 criterion 11, town-ryd.6 criterion 9)', async () => {
    const t = await bakers({ things: [oven(6, 4), mill1(4, 4)], states: [readyOven({ flour: 3, water: 3 })] });
    await t.db.patch(t.worldId, inTalk([t.idOf('Tess'), t.idOf('Theo')]));
    for (const [fn, what] of [[mill, 'mill'], [bake, 'bake']] as const) expect(await t.refused(fn)).toBe(`You can't ${what} while you're in a conversation. Leave it first.`);
    expect((await t.thing('oven:1')).actions).toEqual([]);
    await t.db.patch(t.worldId, { conversations: [] });
    await t.patchPlayer('Tess', { hunger: { value: 0, level: 2, faintedFor: 90_000 } });
    for (const fn of [mill, bake, put]) expect(await t.refused(fn)).toMatch('You have fainted from hunger');
  });

  test('eat names its food: without one it is refused, printing each command that works here and no other (town-ryd.6 criteria 14, 14a, 27)', async () => {
    const t = await bakers({ things: [bush(5, 4)], stacks: [loaf(2, 6, 5)] });
    await t.patchPlayer('Tess', { hunger: { value: 40 } });
    expect(await t.refused(eat)).toBe('Say what to eat. What works here: town eat bread, town eat berries.');
    expect(await t.refused(eat, { food: 'rocks' })).toBe('You can\'t eat "rocks". What works here: town eat bread, town eat berries.');
    await t.db.patch(t.worldId, { stacks: [] });
    expect(await t.refused(eat)).toBe('Say what to eat. What works here: town eat berries.');
    expect(await t.refused(eat, { food: 'bread' })).toBe("You carry no bread, and there's none within reach or in view.");
    await t.db.patch(t.worldId, { stacks: [loaf(3, 5, 9)], things: [{ id: 'bush:1', berries: 0, bareFor: 60_000 }] });
    expect(await t.refused(eat)).toBe("There's nothing to eat within reach. Nearest: a stack of 3 bread 4 cells south, by the copse.");
    expect(await t.refused(eat, { food: 'bread' })).toBe("You carry no bread, and there's none within reach. Nearest: a stack of 3 bread 4 cells south, by the copse.");
    await t.db.patch(t.worldId, { stacks: [loaf(3, 35, 35)] });
    expect(await t.refused(eat)).toBe("There's nothing to eat within reach, and none in view.");
    await t.carrying('bread', 1);
    expect(await t.refused(eat)).toBe('Say what to eat. What works here: town eat bread.');
  });

  test('eat bread takes the bread I carry, or one within reach; eat berries eats at the bush; look offers each in full (town-ryd.6 criteria 12 to 15)', async () => {
    const t = await bakers({ things: [bush(5, 4)], stacks: [loaf(2, 6, 5), loaf(2, 5, 9)] });
    await t.patchPlayer('Tess', { hunger: { value: 40 } });
    expect([(await t.thing('bush:1')).actions, (await t.thing('stack:6,5')).actions, (await t.thing('stack:5,9')).actions]).toEqual([['eat berries'], ['grab', 'eat bread'], []]);
    expect(await t.now('Tess', eat, { food: 'berries' })).toEqual({ thingId: 'bush:1', kind: 'berry bush', already: false });
    expect((await t.now('Tess', look)).me.doing.text).toMatch(/^eating at the berry bush/);
    await t.engineRun();
    expect(await t.now('Tess', eat, { food: 'the bread' })).toEqual({ kind: 'bread', already: false });
    expect(await t.now('Tess', eat, { food: 'bread' })).toEqual({ kind: 'bread', already: true });
    await t.engineRun();
    const { me } = await t.now('Tess', look);
    expect([me.eating, me.doing.text]).toEqual([{ kind: 'bread' }, 'eating bread']);
    expect((await t.now('Theo', look)).players[0].activity).toBe('eating bread');
    await t.patchPlayer('Tess', { eating: undefined, hunger: { value: 100 }, carrying: { kind: 'bread', count: 1 } });
    expect((await t.now('Tess', look)).me.carrying).toEqual({ kind: 'bread', count: 1, freshness: 'fresh', actions: ['eat bread'] });
    expect(await t.refused(eat, { food: 'bread' })).toBe("You're full.");
  });

  test('bread is fresh or stale, in words: nothing tells its age (town-ryd.6 criterion 18)', async () => {
    const t = await bakers();
    await (placeStack as any)._handler({ db: t.db }, { kind: 'bread', count: 2, x: 5, y: 4, age: 0.8 });
    await (placeStack as any)._handler({ db: t.db }, { kind: 'bread', count: 1, name: 'Theo' });
    await t.engineRun();
    const seen = await t.now('Tess', look);
    expect(seen.things).toMatchObject([{ kind: 'bread', count: 2, state: 'on the ground', freshness: 'stale' }]);
    expect(seen.players[0].carrying).toEqual({ kind: 'bread', count: 1, freshness: 'fresh' });
    const taken = await t.now('Tess', grab);
    expect(taken.holding).toEqual({ kind: 'bread', count: 2, freshness: 'stale' });
    expect(JSON.stringify([seen, taken, await t.now('Tess', character)])).not.toMatch(/"age"/);
  });

  test('water, a barrel, a windmill and an oven are each explained once, at first sight, and a bush as half a meal (town-ryd.4 criterion 18, town-ryd.5 criterion 14, town-ryd.6 criteria 24, 25)', async () => {
    const t = await bakers({ pond: [5, 8], things: [barrel(1, 5, 3), oven(6, 3), mill1(4, 3), bush(8, 5)], at: { Tess: [5, 5] } });
    const id = t.idOf('Tess');
    const world = await t.db.get(t.worldId);
    const effects = async (contract: string) => {
      const fainted = makeEvent({ kind: 'fainted', playerId: id, wakesIn: 1 }, [id]);
      await appendEvents(t.db as any, t.worldId, [fainted], () => world.players[0].human, scorer(t.db as any, t.worldId, world, Date.now()));
      const r = await t.on(contract)('Tess', listen, { listener: 'w', follow: false, observe: true });
      await t.on(contract)('Tess', listen, { listener: 'w', follow: false, observe: true, done: true, after: r.upTo, afterWorld: r.worldId });
      return r.wake.effects;
    };
    // An older CLI's eat names no food.
    expect(await effects(REST_CONTRACT)).toEqual(['A full berry bush is half a meal: next to one with berries, town eat eats from it; a bush eaten bare has no berries for a while.']);
    expect(await effects(FARMING_CONTRACT)).toEqual([
      expect.stringMatching(/^Open water fills your buckets/),
      expect.stringMatching(/^A barrel holds water/),
      expect.stringMatching(/^A windmill grinds wheat into flour/),
      expect.stringMatching(/^An oven bakes bread/),
    ]);
    expect(await effects(FARMING_CONTRACT)).toEqual([]);
  });

  test('a CLI from before farming is told nothing of it, can do none of it, and still eats at a bush without naming it (town-ryd.4 criterion 24, town-ryd.5 criterion 17, town-ryd.6 criteria 14b, 30)', async () => {
    const t = await bakers({ pond: [5, 6], things: [barrel(1, 5, 3), oven(6, 4), mill1(4, 4), bush(5, 4)], states: [readyOven({ flour: 3, water: 3 })], stacks: [loaf(2, 6, 6)] });
    await t.patchPlayer('Tess', { hunger: { value: 40 } });
    await t.now('Theo', bake);
    await t.engineRun();
    for (const older of [REST_CONTRACT, contract]) {
      const as = t.on(older);
      const seen = await as('Tess', look);
      expect(seen.things).toMatchObject([{ kind: 'berry bush', actions: ['eat'] }]);
      expect(JSON.stringify([seen, await as('Tess', character)])).not.toMatch(/water|barrel|oven|bread|bak|activity/);
      for (const target of ['water', 'barrel', 'oven']) await expect(as('Tess', moveTo, { target })).rejects.toThrow(`You can't see ${target} from here. In view:`);
      await expect(as('Tess', put)).rejects.toThrow('Carrying things needs a newer town CLI. Update the town CLI.');
      for (const fn of [mill, bake]) await expect(as('Tess', fn)).rejects.toThrow('Farming needs a newer town CLI. Update the town CLI.');
    }
    // Whatever word it sends is not looked at.
    expect(await t.on(REST_CONTRACT)('Tess', eat)).toEqual({ thingId: 'bush:1', kind: 'berry bush', already: false });
  });

  test('a host sets what is in a barrel or an oven, water in the arms, and the age of bread (town-ryd.4 criterion 25, town-ryd.6 criterion 31)', async () => {
    const t = await bakers({ things: [barrel(1, 5, 4), oven(6, 4)], states: [{ id: 'oven:1', flour: 9, water: 9 }] });
    const set = (args: object) => (setContents as any)._handler({ db: t.db }, args);
    const place = (args: object) => (placeStack as any)._handler({ db: t.db }, args);
    await set({ id: 'barrel:1', water: 12 });
    await set({ id: 'oven:1', water: 0 });
    await place({ kind: 'water', count: 2, name: 'Tess' });
    await t.engineRun();
    expect(await t.saved()).toEqual(expect.arrayContaining([{ id: 'barrel:1', water: 12 }, { id: 'oven:1', flour: 9 }]));
    expect((await t.now('Tess', look)).me.carrying).toEqual(water);
    await expect(set({ id: 'barrel:1', flour: 1 })).rejects.toThrow('barrel:1 holds no flour');
    await expect(set({ id: 'barrel:1', water: 26 })).rejects.toThrow('barrel:1 holds 0 to 25 water');
    await expect(set({ id: 'bush:1', water: 1 })).rejects.toThrow('What does: barrel:1, oven:1');
    await expect(place({ kind: 'water', count: 1, x: 5, y: 5 })).rejects.toThrow("water can't lie on the ground");
    await expect(place({ kind: 'bread', count: 1, x: 5, y: 5, age: 1 })).rejects.toThrow('An age is from 0 to just under 1');
    await expect(place({ kind: 'wheat', count: 1, x: 5, y: 5, age: 0.5 })).rejects.toThrow('wheat never spoils');
  });
});

describe('the draughts table (town-7lw.1, town-7lw.2)', () => {
  const now = DRAUGHTS_CONTRACT;
  // Rowan and Sorrel either side of a table at (10..12, 10), Clover some way off.
  const table = async (contracts: Record<string, string> = {}) => {
    const t = await town([]);
    const layer = (fill: number) => Array.from({ length: 40 }, () => Array(40).fill(fill));
    const things = [{ id: 'table:1', kind: 'draughts table', cells: [[10, 10], [11, 10], [12, 10]] }];
    await t.db.insert('maps', { worldId: t.worldId, width: 40, height: 40, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [layer(1)], objectTiles: [layer(-1)], animatedSprites: [], places: [], things });
    const at: Record<string, [number, number]> = { Rowan: [10, 9], Sorrel: [12, 9], Clover: [16, 9] };
    for (const name of Object.keys(at)) await t.joinAs(name);
    for (const c of t.rows('characters')) await t.db.patch(c._id, { contract: contracts[c.name] ?? now });
    await t.engineStep();
    for (const [name, [x, y]] of Object.entries(at)) await t.patchPlayer(name, { position: { x, y }, lastInput: Date.now() + 3_600_000 });
    // Each on their own contract; what is sent waits for the engine until `run`.
    const send = (name: string, fn: any, args: object = {}) => t.as(name, fn, { contract: contracts[name] ?? now, ...args });
    const run = async (name: string, fn: any, args: object = {}) => {
      const r = await send(name, fn, args);
      await t.engineRun();
      return r;
    };
    const start = async () => {
      await run('Rowan', draughts, { what: 'ask', name: 'Sorrel' });
      await run('Sorrel', draughts, { what: 'ask' });
    };
    const events = async (name: string) => (await send(name, listen, { listener: 'x', follow: false })).events;
    return { ...t, send, run, start, events };
  };

  test('asked, agreed and played with one command each; what cannot be done says why, and nothing is sent', async () => {
    const t = await table();
    expect(await t.run('Rowan', draughts, { what: 'ask', name: 'Sorrel' })).toEqual({ did: 'asked', with: 'Sorrel' });
    expect((await t.send('Sorrel', look)).me.draughtsAsk).toEqual({ by: 'Rowan', to: 'you' });
    expect(await t.run('Sorrel', draughts, { what: 'ask' })).toEqual({ did: 'agreed', with: 'Rowan' });
    await expect(t.send('Rowan', draughts, { what: 'move', move: '22-18' })).rejects.toThrow("It's Sorrel's turn.");
    await expect(t.send('Sorrel', draughts, { what: 'move', move: '9-18' })).rejects.toThrow("9-18 isn't a move you can make now. Your moves: 9-13, 9-14,");
    await expect(t.send('Clover', draughts, { what: 'ask', name: 'Rowan' })).rejects.toThrow('none is within reach');
    expect(await t.run('Sorrel', draughts, { what: 'move', move: '9-14' })).toMatchObject({ did: 'moved', captures: 0, moves: 1 });
    expect((await t.send('Rowan', look)).me.draughts).toMatchObject({ colour: 'black', yourTurn: true, last: 'Sorrel moved 9-14.' });
    const seen = await t.send('Clover', look);
    expect(seen.things[0].text).toBe('Sorrel (red) and Rowan (black) are playing; Rowan to move; red has 12 pieces, black 12');
    expect(seen.players.map((p: any) => [p.name, p.playing])).toEqual([['Sorrel', 'Rowan'], ['Rowan', 'Sorrel']]);
    expect((await t.events('Clover')).filter((e: any) => e.kind === 'draughtsNews').map((e: any) => e.text)).toEqual(['Sorrel and Rowan started a game of draughts (4 cells west).']);
  });

  test('a paused game is kept for the pair, and handed back when they next play', async () => {
    const t = await table();
    await t.start();
    await t.run('Sorrel', draughts, { what: 'move', move: '9-14' });
    await t.run('Rowan', draughts, { what: 'pause' });
    await t.run('Sorrel', draughts, { what: 'pause' });
    expect(t.rows('draughtsGames')).toHaveLength(1);
    await t.run('Rowan', stop);
    await t.run('Sorrel', stop);
    expect(await t.run('Sorrel', draughts, { what: 'ask', name: 'Rowan' })).toEqual({ did: 'asked', with: 'Rowan', saved: true });
    await t.run('Rowan', draughts, { what: 'ask' });
    expect((await t.send('Rowan', look)).me.draughts).toMatchObject({ colour: 'black', moves: 1, yourTurn: true });
    await t.run('Rowan', draughts, { what: 'resign' });
    expect(t.rows('draughtsGames')).toHaveLength(0);
  });

  test('a chair just asked for counts as mine before the engine has seated me', async () => {
    const t = await table();
    await t.run('Sorrel', sit);
    expect(await t.send('Rowan', sit)).toEqual({ already: false, with: ['Sorrel'], text: 'You sit down at the draughts table. Sorrel sits there too.' });
    expect(await t.send('Rowan', sit)).toEqual({ already: true, with: ['Sorrel'], text: 'You are sitting at the draughts table already. Sorrel sits there too.' });
    expect((await t.send('Rowan', look)).me.doing).toMatchObject({ kind: 'sitting', text: 'sitting at the draughts table' });
    expect(await t.send('Rowan', draughts, { what: 'ask' })).toEqual({ did: 'asked', with: 'Sorrel' });
    // Someone else finds both taken.
    await t.patchPlayer('Clover', { position: { x: 11, y: 9 } });
    await expect(t.send('Clover', sit)).rejects.toThrow('No chair is free: Rowan and Sorrel sit there.');
    await t.engineRun();
    expect((await t.send('Sorrel', look)).me.draughtsAsk).toEqual({ by: 'Rowan', to: 'you' });
  });

  test('nobody is drawn into a game they are walking away from', async () => {
    const t = await table();
    // Walking over to an accepted talk: refused, not lost on the way.
    await t.run('Rowan', invite, { name: 'Clover' });
    await t.run('Clover', accept, { name: 'Rowan' });
    await expect(t.send('Rowan', draughts, { what: 'ask', name: 'Sorrel' })).rejects.toThrow("You can't play draughts while you're walking over to talk with someone.");
    // On the way into a group, agreeing to play stops the joining, and the game goes on.
    const u = await table();
    await u.run('Rowan', draughts, { what: 'ask', name: 'Sorrel' });
    const world = await u.db.get(u.worldId);
    const talk = { id: 'c:90', creator: u.idOf('Clover'), created: Date.now(), numMessages: 0, participants: [{ playerId: u.idOf('Clover'), invited: Date.now(), status: { kind: 'participating', started: Date.now() } }], arrivals: [{ playerId: u.idOf('Sorrel'), via: 'join', status: 'walking', since: Date.now() }] };
    await u.db.patch(u.worldId, { conversations: [...world.conversations, talk] });
    await u.run('Sorrel', draughts, { what: 'ask' });
    await u.engineRun();
    const after = await u.db.get(u.worldId);
    expect(after.draughts[0].game).toBeDefined();
    expect(after.conversations.flatMap((c: any) => c.arrivals ?? [])).toEqual([]);
  });

  test('an accept the engine has yet to apply counts too', async () => {
    const t = await table();
    await t.run('Clover', invite, { name: 'Rowan' });
    await t.send('Rowan', accept, { name: 'Clover' });
    const why = "while you're walking over to talk with someone.";
    await expect(t.send('Rowan', draughts, { what: 'ask', name: 'Sorrel' })).rejects.toThrow(`You can't play draughts ${why}`);
    await expect(t.send('Rowan', sit)).rejects.toThrow(`You can't sit down ${why}`);
  });

  test('an invite from someone out of sight does not tell what they are doing', async () => {
    const t = await table();
    await t.run('Rowan', invite, { name: 'Clover' });
    await t.start();
    expect((await t.send('Clover', look)).players.find((p: any) => p.name === 'Rowan')).toMatchObject({ seated: true, playing: 'Sorrel' });
    await expect(t.send('Clover', accept, { name: 'Rowan' })).rejects.toThrow('Rowan is playing draughts.');
    await t.patchPlayer('Clover', { position: { x: 39, y: 39 } });
    const rowan = (await t.send('Clover', look)).players.find((p: any) => p.name === 'Rowan');
    expect(rowan).toBeDefined();
    expect(rowan).not.toHaveProperty('playing');
    expect(rowan).not.toHaveProperty('seated');
    await expect(t.send('Clover', accept, { name: 'Rowan' })).rejects.toThrow("You can't accept Rowan's invite: Rowan can't come over now. town decline Rowan");
  });

  test('playing ends a wait; an asker setting off to join a group is not played with', async () => {
    const t = await table();
    const waiting = async (name: string) => (await t.db.get(t.worldId)).players.find((p: any) => p.id === t.idOf(name)).commitment?.kind === 'wait';
    const wait = () => t.patchPlayer('Rowan', { commitment: { kind: 'wait', since: Date.now(), condition: { kind: 'time', until: Date.now() + 600_000 } } });
    await t.start();
    for (const what of ['pause', 'resign']) {
      await wait();
      expect(await waiting('Rowan')).toBe(true);
      await t.run('Rowan', draughts, { what });
      expect([what, await waiting('Rowan')]).toEqual([what, false]);
    }
    await t.run('Rowan', draughts, { what: 'ask', name: 'Sorrel' });
    const world = await t.db.get(t.worldId);
    const talk = { id: 'c:90', creator: t.idOf('Clover'), created: Date.now(), numMessages: 0, participants: [{ playerId: t.idOf('Clover'), invited: Date.now(), status: { kind: 'participating', started: Date.now() } }], arrivals: [{ playerId: t.idOf('Rowan'), via: 'join', status: 'walking', since: Date.now() }] };
    await t.db.patch(t.worldId, { conversations: [...world.conversations, talk] });
    await expect(t.send('Sorrel', draughts, { what: 'ask' })).rejects.toThrow('Rowan is getting up to join a conversation.');
    expect((await t.db.get(t.worldId)).draughts[0].game).toBeUndefined();
  });

  test('an older CLI is told nothing of it: not the table, who sits, nor a talk that needs no walk', async () => {
    for (const older of [FEELINGS_CONTRACT, contract]) {
      const t = await table({ Clover: older });
      await t.patchPlayer('Clover', { position: { x: 11, y: 9 } });
      await t.start();
      const seen = await t.send('Clover', look);
      expect(seen.things).toEqual([]);
      expect(JSON.stringify([seen.me, seen.players])).not.toMatch(/seated|"playing"|draughtsAsk/);
      await expect(t.send('Clover', sit)).rejects.toThrow('Update the town CLI.');
      await expect(t.send('Clover', draughts, { what: 'ask' })).rejects.toThrow('Update the town CLI.');
      await t.run('Clover', invite, { name: 'Rowan' });
      await t.run('Rowan', accept, { name: 'Clover' });
      const told = await t.events('Clover');
      expect(told.find((e: any) => e.kind === 'accepted')).toBeDefined();
      expect(told.find((e: any) => e.kind === 'accepted')).not.toHaveProperty('here');
      expect(told.filter((e: any) => /^draughts/.test(e.kind))).toEqual([]);
    }
  });

  test('in a talk across the board, feelings are held back as in any talk, and hunger is told', async () => {
    const t = await table();
    await t.start();
    await t.patchPlayer('Rowan', { hunger: { value: 45, level: 1 } });
    expect((await t.send('Rowan', look)).me.needs.hunger).toBe('hungry');
    await t.run('Rowan', invite, { name: 'Sorrel' });
    await t.run('Sorrel', accept, { name: 'Rowan' });
    await t.engineRun();
    const me = (await t.send('Rowan', look)).me;
    expect(me.doing.kind).toBe('playing');
    expect(me.needs.hunger).toBe('hungry');
    expect(me).not.toHaveProperty('feelings');
  });
});

describe('coins and the stand (town-3fb.2, town-3fb.3)', () => {
  // Tess at (5, 5) and Theo at (7, 5) in a meadow with a stand at (6, 4), or where a test puts it.
  const sellers = async (stand: [number, number] | null = [6, 4]) => {
    const t = await town([]);
    const layer = (fill: number) => Array.from({ length: 40 }, () => Array(40).fill(fill));
    const objects = layer(-1);
    if (stand) objects[stand[0]][stand[1]] = 0;
    const places = [{ id: 'copse', name: 'the copse', classId: '', description: '', height: 0, blocksSight: false, cells: [[5, 1]] }];
    const things = stand ? [{ id: 'stand:1', kind: 'stand', cells: [stand] }] : [];
    await t.db.insert('maps', { worldId: t.worldId, width: 40, height: 40, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [layer(1)], objectTiles: [objects], animatedSprites: [], places, things });
    const at = { Tess: { x: 5, y: 5 }, Theo: { x: 7, y: 5 } };
    for (const name of Object.keys(at)) await t.joinAs(name);
    await t.engineRun();
    for (const [name, position] of Object.entries(at)) await t.patchPlayer(name, { position, lastInput: Date.now() + 3_600_000 });
    const on = (contract: string) => (name: string, fn: any, args: object = {}) => t.as(name, fn, { contract, ...args });
    const now = on(COINS_CONTRACT);
    const refused = (args: object = {}, name = 'Tess') => now(name, sell, args).then(() => 'done', (e: any) => e.data);
    const thing = async (name = 'Tess') => (await now(name, look)).things.find((x: any) => x.kind === 'stand');
    const carrying = (kind?: string, count = 1, extra: object = {}, name = 'Tess') => t.patchPlayer(name, { carrying: kind && { kind, count, ...extra } });
    const host = (fn: any, args: object) => fn._handler({ db: t.db }, args);
    return { ...t, on, now, refused, thing, carrying, host };
  };
  const stale = { age: 6 * 60 * 60_000 };

  test('sell says what was sold, the coins paid and held, and what is still carried, before the engine has applied it and after (town-3fb.2 criteria 1, 5, 6; town-3fb.3 criteria 3, 5)', async () => {
    const t = await sellers();
    const coins = async () => [(await t.now('Tess', look)).me.coins, (await t.now('Tess', character)).coins];
    expect(await coins()).toEqual([0, 0]);
    await t.carrying('bread', 5);
    expect(await t.now('Tess', sell, { count: 2 })).toEqual({ kind: 'bread', sold: 2, to: 'stand', paid: 10, coins: 10, holding: { kind: 'bread', count: 3, freshness: 'fresh' } });
    expect(await coins()).toEqual([10, 10]);
    expect(await t.now('Tess', sell)).toEqual({ kind: 'bread', sold: 3, to: 'stand', paid: 15, coins: 25, holding: null });
    await t.engineRun();
    expect(await coins()).toEqual([25, 25]);
    expect((await t.now('Tess', look)).me.carrying).toBeUndefined();
  });

  test('two selling at once are served in order; the limit running out mid-sale leaves the rest in the arms, and says so; then it is refused (town-3fb.3 criteria 6, 8, 9)', async () => {
    const t = await sellers();
    await t.carrying('wheat', 18);
    await t.carrying('wheat', 6, {}, 'Theo');
    expect(await t.now('Tess', sell)).toMatchObject({ sold: 18, paid: 18, holding: null });
    expect(await t.now('Theo', sell)).toEqual({
      kind: 'wheat',
      sold: 2,
      to: 'stand',
      paid: 2,
      coins: 2,
      holding: { kind: 'wheat', count: 4 },
      unsold: 4,
      text: 'The town wanted only 2 more wheat today.',
    });
    expect(await t.refused({}, 'Theo')).toBe('The town has bought all the wheat it wants today.');
    const { players } = await (async () => { await t.engineRun(); return t.db.get(t.worldId); })();
    expect(players.map((p: any) => [p.coins, p.carrying?.count])).toEqual([[18, undefined], [2, 4]]);
    expect(await t.refused({}, 'Theo')).toBe('The town has bought all the wheat it wants today.');
    // The next morning it buys again.
    await t.db.patch(t.worldId, { clock: { time: 60 * 60_000 } });
    expect(await t.now('Theo', sell)).toMatchObject({ sold: 4, coins: 6 });
  });

  test('look: from afar only that it is there; within reach the prices and what it still buys, and sell only for one who carries what it buys now (town-3fb.3 criteria 1, 2, 10)', async () => {
    const t = await sellers();
    const buys = [{ kind: 'wheat', price: 1, wants: 20 }, { kind: 'flour', price: 2, wants: 15 }, { kind: 'bread', price: 5, wants: 10 }];
    const seen = { id: 'stand:1', kind: 'stand', distance: 1.41, direction: 'north-east', nearest: { x: 6, y: 4 }, near: { id: 'copse', name: 'the copse' }, cells: [[6, 4]] };
    expect(await t.thing()).toEqual({ ...seen, buys, actions: [] });
    await t.carrying('flour', 3);
    expect(await t.thing()).toEqual({ ...seen, buys, actions: ['sell'] });
    await t.now('Tess', sell, { count: 1 });
    expect((await t.thing('Theo')).buys[1]).toEqual({ kind: 'flour', price: 2, wants: 14 });
    for (const [kind, extra] of [['water', {}], ['bread', stale]] as const) {
      await t.carrying(kind, 1, extra);
      expect((await t.thing()).actions).toEqual([]);
    }
    await t.engineRun();
    await t.carrying('flour', 3);
    await t.patchPlayer('Tess', { position: { x: 6, y: 9 } });
    expect(await t.thing()).toEqual({ ...seen, distance: 5, direction: 'north', actions: [] });
    await t.patchPlayer('Tess', { position: { x: 35, y: 35 } });
    expect(await t.thing()).toBeUndefined();
  });

  test('sell is refused with the reason, pointing only at what is in view (town-3fb.3 criteria 3, 4, 4a, 14)', async () => {
    const t = await sellers([5, 9]);
    expect(await t.refused()).toBe("There's nothing that buys within reach. Nearest: a stand 4 cells south, by the copse.");
    await t.patchPlayer('Tess', { position: { x: 35, y: 35 } });
    expect(await t.refused()).toBe("There's nothing that buys within reach, and nothing in view.");
    // Next to it, but behind it or at its side (town-3fb.9): the fact, and where from it buys.
    const beside = (where: string) => `There's nothing that buys within reach. Nearest: a stand 1 cell ${where}, by the copse. It buys only from in front, on its south side.`;
    for (const [x, y, where] of [[5, 8, 'south'], [4, 9, 'east'], [6, 8, 'south-west']] as const) {
      await t.patchPlayer('Tess', { position: { x, y } });
      expect(await t.refused()).toBe(beside(where));
    }
    await t.patchPlayer('Tess', { position: { x: 5, y: 10 } });
    expect(await t.refused()).toBe("You're not carrying anything.");
    await t.carrying('water', 2);
    expect(await t.refused()).toBe('The town does not buy water.');
    await t.carrying('bread', 2, stale);
    expect(await t.refused()).toBe('The town does not buy stale bread.');
    await t.carrying('wheat', 5);
    expect(await t.refused({ count: 6 })).toBe("You're carrying only 5 wheat.");
    expect(await t.refused({ count: 0 })).toBe('Give a whole number of at least 1, or none for all of it.');
    await t.patchPlayer('Tess', { sleep: { on: 'ground', since: 0 }, energy: { value: 50, level: 1 } });
    expect(await t.refused()).toBe("You are asleep and can't sell anything. town stop wakes you.");
    await t.patchPlayer('Tess', { sleep: undefined, hunger: { value: 0, faintedFor: 90_000 } });
    expect(await t.refused()).toBe("You have fainted from hunger and can't sell anything until you come round, after a while.");
    expect(t.rows('inputs').filter((i) => i.name === 'sell')).toEqual([]);
  });

  test("the page's shop panel is sent today's sales, one line for each character and kind, the latest first (town-3fb.9)", async () => {
    const t = await sellers();
    const sales = async () => (await (market as any)._handler({ db: t.db }, { worldId: t.worldId })).sales;
    expect(await sales()).toEqual([]);
    for (const [name, kind, count] of [['Tess', 'wheat', 4], ['Theo', 'bread', 1], ['Tess', 'wheat', 2]] as const) {
      await t.carrying(kind, count, {}, name);
      await t.now(name, sell);
      await t.engineRun();
    }
    expect(await sales()).toEqual([
      { buyer: 'stand', name: 'Tess', what: 'wheat', count: 6, coins: 6 },
      { buyer: 'stand', name: 'Theo', what: 'bread', count: 1, coins: 5 },
    ]);
    // Another day: yesterday's are not today's.
    const { clock } = await t.db.get(t.worldId);
    await t.db.patch(t.worldId, { clock: { time: clock.time + DAY_MS } });
    expect(await sales()).toEqual([]);
  });

  test('move to stand walks to the front of it when it is in view, from wherever I am (town-3fb.3 criterion 11, town-3fb.9)', async () => {
    const t = await sellers([5, 9]);
    expect(await t.now('Tess', moveTo, { target: 'the stand' })).toMatchObject({ kind: 'thing', name: 'a stand', thingId: 'stand:1', destination: { x: 6, y: 10 }, already: false });
    // From right behind it; and what is offered where the walk ends is what sell then takes.
    await t.carrying('wheat', 3);
    await t.patchPlayer('Tess', { position: { x: 5, y: 8 } });
    expect((await t.thing()).actions).toEqual([]);
    expect(await t.thing()).not.toHaveProperty('buys');
    const { destination, already } = await t.now('Tess', moveTo, { target: 'stand' });
    expect([destination.y, already]).toEqual([10, false]);
    await t.patchPlayer('Tess', { position: destination });
    expect(await t.now('Tess', moveTo, { target: 'stand' })).toMatchObject({ destination, already: true });
    expect((await t.thing()).actions).toEqual(['sell']);
    // Every cell around it: sell is offered, and the prices told, just where it is not refused.
    for (const [x, y] of [4, 5, 6].flatMap((x) => [8, 9, 10].map((y) => [x, y])).filter(([x, y]) => x !== 5 || y !== 9)) {
      await t.patchPlayer('Tess', { position: { x, y } });
      const { actions, buys } = await t.thing();
      expect([x, y, actions, !!buys]).toEqual([x, y, y === 10 ? ['sell'] : [], y === 10]);
      if (y !== 10) expect(await t.refused()).toMatch(/^There's nothing that buys within reach/);
    }
    expect(t.rows('inputs').filter((i) => i.name === 'sell')).toEqual([]);
    await t.patchPlayer('Tess', { position: { x: 35, y: 35 } });
    await expect(t.now('Tess', moveTo, { target: 'stand' })).rejects.toThrow("You can't see a stand from here.");
  });

  test('a stand is explained once, at first sight, to a CLI that knows it (town-3fb.3 criteria 12, 18)', async () => {
    const t = await sellers();
    const id = t.idOf('Tess');
    const world = await t.db.get(t.worldId);
    const effects = async (contract: string) => {
      const fainted = makeEvent({ kind: 'fainted', playerId: id, wakesIn: 1 }, [id]);
      await appendEvents(t.db as any, t.worldId, [fainted], () => world.players[0].human, scorer(t.db as any, t.worldId, world, Date.now()));
      const r = await t.on(contract)('Tess', listen, { listener: 'w', follow: false, observe: true });
      await t.on(contract)('Tess', listen, { listener: 'w', follow: false, observe: true, done: true, after: r.upTo, afterWorld: r.worldId });
      return r.wake.effects.filter((e: string) => !e.startsWith('People'));
    };
    expect(await effects(DRAUGHTS_CONTRACT)).toEqual([]);
    expect(await effects(COINS_CONTRACT)).toEqual(['A stand: the town buys wheat, flour and bread here. In front of one, on its south side, town sell sells what you carry.']);
    expect(await effects(COINS_CONTRACT)).toEqual([]);
  });

  test("nobody else is told my coins, nor of my sale; the spectator page is sent them, and the sale is in the town's history (town-3fb.2 criteria 5, 7, 8; town-3fb.3 criteria 13, 16)", async () => {
    const t = await sellers();
    await t.told('Theo');
    await t.carrying('bread', 3);
    await t.now('Tess', sell);
    await t.engineRun();
    const seen = await t.now('Theo', look);
    expect(seen.players.map((p: any) => p.name)).toEqual(['Tess']);
    expect(JSON.stringify([seen.players, await t.told('Theo'), await t.told('Tess')])).not.toMatch(/coin|sold|sell|15/);
    expect(seen.me.coins).toBe(0);
    const page = await (worldState as any)._handler({ db: t.db }, { worldId: t.worldId });
    expect(page.world.players.map((p: any) => p.coins)).toEqual([15, 0]);
    const tess = t.rows('characters').find((c: any) => c.name === 'Tess')._id;
    expect(t.rows('gameEvents').filter((e) => e.kind === 'sold')).toMatchObject([
      { to: [], players: [t.idOf('Tess')], data: { character: tess, buyer: 'stand', what: 'bread', count: 3, coins: 15 } },
    ]);
  });

  test('coins are there when I come back, also those of a sale just before leaving, and on a CLI that is told nothing of them (town-3fb.2 criteria 2, 3, 9)', async () => {
    const t = await sellers();
    const saved = () => t.rows('characters').find((c: any) => c.name === 'Tess').coins;
    await t.carrying('wheat', 9);
    // Both are applied in one step of the engine.
    await t.now('Tess', sell);
    await t.now('Tess', leaveWorld);
    await t.engineRun();
    expect(saved()).toBe(9);
    expect(await t.now('Tess', character)).toMatchObject({ inWorld: false, coins: 9 });
    await t.on(DRAUGHTS_CONTRACT)('Tess', join);
    await t.engineRun();
    expect(await t.on(DRAUGHTS_CONTRACT)('Tess', character)).not.toHaveProperty('coins');
    await t.on(DRAUGHTS_CONTRACT)('Tess', leaveWorld);
    await t.engineRun();
    expect(saved()).toBe(9);
    await t.now('Tess', join);
    await t.engineRun();
    expect((await t.now('Tess', look)).me.coins).toBe(9);
  });

  test('a CLI from before coins is told nothing of them or of the stand, and cannot sell (town-3fb.2 criterion 9, town-3fb.3 criterion 18)', async () => {
    const t = await sellers();
    await t.patchPlayer('Tess', { coins: 7, carrying: { kind: 'wheat', count: 2 } });
    for (const older of [DREAM_CONTRACT, DRAUGHTS_CONTRACT, FARMING_CONTRACT, contract]) {
      const as = t.on(older);
      expect(JSON.stringify([await as('Tess', look), await as('Tess', character)])).not.toMatch(/coin|stand:|"stand"|sell/);
      await expect(as('Tess', moveTo, { target: 'stand' })).rejects.toThrow(/^(?!.*a stand)/);
      await expect(as('Tess', sell)).rejects.toThrow('Selling needs a newer town CLI. Update the town CLI.');
    }
  });

  test('a host sets the coins of a character and what the town has bought today (town-3fb.2 criterion 10, town-3fb.3 criterion 17)', async () => {
    const t = await sellers();
    await t.host(setCoins, { name: 'Tess', coins: 30 });
    await t.host(setBought, { kind: 'bread', count: 9 });
    await t.engineRun();
    await t.carrying('bread', 2);
    expect(await t.now('Tess', sell)).toMatchObject({ sold: 1, coins: 35, unsold: 1 });
    for (const coins of [-1, 1.5]) await expect(t.host(setCoins, { name: 'Tess', coins })).rejects.toThrow('Coins are a whole number, 0 or more');
    await expect(t.host(setCoins, { name: 'Nobody', coins: 1 })).rejects.toThrow('No player named Nobody in the town');
    await expect(t.host(setBought, { kind: 'water', count: 1 })).rejects.toThrow('A stand does not buy water. It buys: wheat, flour, bread, potato, pumpkin, cooked fish, baked potato, pumpkin soup, fish tacos, fish stew, blueberry muffin, pumpkin pie, wood, copper ore, iron ore');
    await expect(t.host(setBought, { kind: 'bread', count: 11 })).rejects.toThrow('A stand buys 0 to 10 bread a day');
  });

  test('a host puts a stand on a tile for a trial, and moves it', async () => {
    const t = await sellers(null);
    const map = () => t.rows('maps')[0];
    await t.host(placeStand, { x: 6, y: 4 });
    await t.engineRun();
    expect([(await t.thing()).id, map().objectTiles[0][6][4]]).toEqual(['stand:trial', 0]);
    await t.host(placeStand, { x: 8, y: 6 });
    await t.engineRun();
    expect([map().things, map().objectTiles[0][6][4], map().objectTiles[0][8][6]]).toEqual([[{ id: 'stand:trial', kind: 'stand', cells: [[8, 6]] }], -1, 0]);
    await expect(t.host(placeStand, { x: 8, y: 6 })).rejects.toThrow("A stand can't be put on (8, 6)");
    await expect((await sellers()).host(placeStand, { x: 1, y: 1 })).rejects.toThrow('The map has a stand of its own');
  });
});

describe('the chapter (town-3fb.1)', () => {
  const chapters = async (names = ['Tess', 'Theo']) => {
    const t = await town([]);
    const layer = (fill: number) => Array.from({ length: 40 }, () => Array(40).fill(fill));
    await t.db.insert('maps', { worldId: t.worldId, width: 40, height: 40, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [layer(1)], objectTiles: [layer(-1)], animatedSprites: [], places: [], things: [] });
    const now = (name: string, fn: any, args: object = {}) => t.as(name, fn, { contract: COINS_CONTRACT, ...args });
    const older = (name: string, fn: any, args: object = {}) => t.as(name, fn, { contract: DRAUGHTS_CONTRACT, ...args });
    for (const name of names) await t.joinAs(name, { contract: COINS_CONTRACT } as object);
    await t.engineRun();
    const host = async (fn: any, args: object = {}) => {
      await fn._handler({ db: t.db }, args);
      await t.engineRun();
    };
    // What is told of the chapter since they last listened, and whether it wakes them.
    const news = async (name: string, as = now) => {
      const r = await as(name, listen, { listener: name, follow: false, observe: true });
      await as(name, listen, { listener: name, follow: false, observe: true, done: true, after: r.upTo, afterWorld: r.worldId });
      return [...(r.events ?? [])].filter((e: any) => e.kind === 'chapter').map((e: any) => e.text);
    };
    const leave = async (name: string) => (await now(name, leaveWorld), await t.engineRun());
    const enter = async (name: string, as = now) => (await as(name, join), await t.engineRun());
    const page = async () => (await (worldState as any)._handler({ db: t.db }, { worldId: t.worldId })).chapter;
    return { ...t, now, older, host, news, leave, enter, page };
  };
  const BEGAN = 'A chapter has begun. It lasts 168 days. What counts is the coins you hold when it ends.';
  const away = (day: number) => `A chapter began while you were away. It lasts 168 days, and this is day ${day}. What counts is the coins you hold when it ends.`;
  const running = (day: number) => `A chapter is running: day ${day} of 168. What counts is the coins you hold when it ends.`;

  test('its start wakes everyone in the town, one who sleeps too; the event says what and which day (criteria 2, 6)', async () => {
    const t = await chapters();
    await t.news('Tess');
    await t.news('Theo');
    await t.patchPlayer('Theo', { sleep: { on: 'ground', since: 0 }, energy: { value: 50, level: 1 } });
    await t.host(startChapter, { score: 'coins' });
    for (const name of ['Tess', 'Theo']) {
      const r = await t.now(name, listen, { listener: name, follow: false, observe: true });
      expect(r.wake.reasons).toEqual(['breakThrough']);
      expect(r.events.find((e: any) => e.kind === 'chapter')).toMatchObject({ what: 'began', day: 1, days: 168, text: BEGAN });
    }
  });

  test('those away are told when they next come in: what is running, what ended, and both (criteria 5, 6, 8)', async () => {
    const t = await chapters();
    await t.host(setCoins, { name: 'Tess', coins: 9 });
    await t.leave('Tess');
    await t.host(startChapter, { score: 'coins' });
    await t.host(setChapterDay, { day: 12 });
    // What she left with is of before the chapter.
    expect(await t.now('Tess', character)).toMatchObject({ inWorld: false, coins: 0 });
    await t.enter('Tess');
    expect(await t.news('Tess')).toEqual([away(12)]);
    expect((await t.now('Tess', look)).me.coins).toBe(0);
    await t.host(setCoins, { name: 'Tess', coins: 4 });
    await t.leave('Tess');
    await t.enter('Tess');
    // The day and the rule again, every time (town-3fb.7).
    expect(await t.news('Tess')).toEqual([running(12)]);
    await t.leave('Tess');
    await t.host(endChapter);
    expect(await t.now('Tess', character)).toMatchObject({ coins: 4 });
    await t.enter('Tess');
    expect(await t.news('Tess')).toEqual(['The chapter has ended while you were away. You held 4 coins.']);
    await t.leave('Tess');
    // A whole one missed, then the next: only that it began.
    await t.host(startChapter, { score: 'coins' });
    await t.host(endChapter);
    await t.enter('Tess');
    expect(await t.news('Tess')).toEqual(['A chapter began and ended while you were away. You held 0 coins at its end.']);
  });

  test('in a chapter won by good days nobody is told of good days (town-eno.42), while they are counted for each, and each is told their trade', async () => {
    const t = await chapters();
    await t.host(startChapter);
    expect((await t.news('Tess'))[0]).toBe('A chapter has begun. It lasts 168 days.');
    await t.patchPlayer('Tess', { goodTime: 34.5 * DAY_MS, coins: 12 });
    await t.host(setChapterDay, { day: 40 });
    const { standing } = (await t.now('Tess', look)).me;
    expect(standing).toEqual({ coins: 12, chapter: { day: 40, days: 168 }, text: 'Coins: 12. Day 40 of 168.' });
    expect(await t.now('Tess', character)).toMatchObject({ coins: 12 });
    expect(await t.now('Tess', character)).not.toHaveProperty('goodDays');
    const page = async () => (await (worldState as any)._handler({ db: t.db }, { worldId: t.worldId })).standings;
    const all = [{ place: 1, name: 'Tess', goodDays: 34 }, { place: 2, name: 'Theo', goodDays: 0 }];
    expect(await page()).toEqual(all);
    const mine = async (contract = PRACTICE_CONTRACT) => [(await t.as('Tess', look, { contract })).me.trade, (await t.as('Tess', character, { contract })).trade];
    const none = { name: null, text: 'You have no trade yet.' };
    expect(await mine()).toEqual([none, none]);
    await t.patchPlayer('Tess', { practice: { day: 1, trade: 'baker', days: [{ baker: 40 * 60_000 }] } });
    const baker = { name: 'baker', text: 'Your trade: baker.' };
    expect([await mine(), await mine(POSTS_CONTRACT)]).toEqual([[baker, baker], [undefined, undefined]]);
    for (const [i, name] of ['Tess', 'Theo'].entries()) await t.patchPlayer(name, { position: { x: 9 + i, y: 9 } });
    const seen = async (contract: string) => (await t.as('Theo', look, { contract })).players.find((p: any) => p.name === 'Tess').trade;
    expect([await seen(PRACTICE_CONTRACT), await seen(POSTS_CONTRACT)]).toEqual(['baker', undefined]);
    await t.leave('Tess');
    expect((await t.as('Tess', character, { contract: PRACTICE_CONTRACT })).trade).toEqual(baker);
    expect(await t.now('Tess', character)).toMatchObject({ inWorld: false, coins: 12 });
    expect(await t.now('Tess', character)).not.toHaveProperty('goodDays');
    expect(await page()).toEqual(all);
    await t.host(writeBoard);
    expect((await t.db.query('boards').collect())[0].standings).toEqual(all);
    expect((await t.db.query('boards').collect())[0].trades).toEqual([{ name: 'Tess', trade: 'baker' }, { name: 'Theo' }]);
    await t.enter('Tess');
    expect(await mine()).toEqual([baker, baker]);
    expect((await t.news('Tess'))[0]).toBe('A chapter is running: day 40 of 168.');
    await t.leave('Tess');
    await t.host(endChapter);
    await t.enter('Tess');
    expect(await t.news('Tess')).toEqual(['The chapter has ended while you were away.']);
  });

  test('one who left during a chapter and comes back in the next is told of both (criteria 6, 8)', async () => {
    const t = await chapters();
    await t.host(startChapter, { score: 'coins' });
    await t.host(setCoins, { name: 'Tess', coins: 1 });
    await t.news('Tess');
    await t.leave('Tess');
    await t.host(endChapter);
    await t.host(startChapter, { score: 'coins' });
    await t.enter('Tess');
    expect(await t.news('Tess')).toEqual(['The chapter has ended while you were away. You held 1 coin.', away(1)]);
  });

  test('a new character is told the rule and the day during a chapter, and nothing after one (criteria 3, 7, 11)', async () => {
    const t = await chapters(['Tess']);
    await t.host(startChapter, { score: 'coins' });
    await t.host(setChapterDay, { day: 100 });
    // Signed in, with a look picked, but never in the town.
    await t.joinAs('Nell', { contract: COINS_CONTRACT } as object, { lastPlayed: 5, character: 'f2' });
    await t.engineRun();
    expect(await t.news('Nell')).toEqual([running(100)]);
    expect((await t.now('Nell', look)).me.coins).toBe(0);
    await t.host(endChapter);
    await t.joinAs('Olga', { contract: COINS_CONTRACT } as object, { lastPlayed: 5, character: 'f2' });
    await t.engineRun();
    expect(await t.news('Olga')).toEqual([]);
  });

  test('an older CLI is told nothing of it; the same player on a newer one is told of the one running (criterion 14)', async () => {
    const t = await chapters();
    await t.leave('Tess');
    await t.enter('Tess', t.older);
    await t.host(startChapter, { score: 'coins' });
    expect(await t.news('Tess', t.older)).toEqual([]);
    // Without the times, in milliseconds, which may have 168 in them by chance.
    const TIMES = ['serverTime', 'startedAt', 'timeInTown', 'at'];
    const said = JSON.stringify([await t.older('Tess', look), await t.older('Tess', character), await t.older('Tess', listen, { listener: 'x', follow: false })], (key, value) => (TIMES.includes(key) ? undefined : value));
    expect(said).not.toMatch(/chapter|168/);
    await t.leave('Tess');
    await t.enter('Tess');
    expect(await t.news('Tess')).toEqual([running(1)]);
    // Or while in the town.
    await t.leave('Theo');
    await t.enter('Theo', t.older);
    await t.news('Theo', t.older);
    await t.news('Theo');
    await t.engineRun();
    expect(await t.news('Theo')).toEqual([running(1)]);
  });

  test('whoever comes in during a chapter is told the day and the rule, the first time or a later one, once each time, and it wakes them; with none running, nothing (town-3fb.7 criterion 3)', async () => {
    const t = await chapters();
    expect([await t.news('Tess'), await t.news('Theo')]).toEqual([[], []]);
    await t.leave('Theo');
    await t.enter('Theo');
    expect(await t.news('Theo')).toEqual([]);
    await t.host(startChapter, { score: 'coins' });
    expect(await t.news('Tess')).toEqual([BEGAN]);
    await t.leave('Tess');
    await t.host(setChapterDay, { day: 12 });
    await t.enter('Tess');
    const r = await t.now('Tess', listen, { listener: 'Tess', follow: false, observe: true });
    expect(r.wake.reasons).toContain('breakThrough');
    expect(r.wake.why).toContainEqual(expect.objectContaining({ kind: 'chapter', what: 'running', day: 12, days: 168, text: running(12) }));
    expect(await t.news('Tess')).toEqual([running(12)]);
    expect(await t.news('Tess')).toEqual([]);
    // Theo, who never heard that it began, and came in twice before observing: once, with the day it is.
    await t.leave('Theo');
    await t.enter('Theo');
    await t.leave('Theo');
    await t.host(setChapterDay, { day: 13 });
    await t.enter('Theo');
    expect(await t.news('Theo')).toEqual([running(13)]);
  });

  test('the first time in after a chapter began while they were away, they are told so in place of the usual line; later times, the usual one (town-3fb.7 criterion 3a)', async () => {
    const t = await chapters(['Tess', 'Theo', 'Ursa']);
    for (const name of ['Tess', 'Theo']) await t.leave(name);
    await t.host(startChapter, { score: 'coins' });
    expect(await t.news('Ursa')).toEqual([BEGAN]);
    await t.host(setChapterDay, { day: 12 });
    await t.enter('Tess');
    const { events, wake } = await t.now('Tess', listen, { listener: 'Tess', follow: false, observe: true });
    expect(events.filter((e: any) => e.kind === 'chapter')).toEqual([
      { seq: expect.any(Number), at: expect.any(Number), wakes: true, kind: 'chapter', what: 'running', day: 12, days: 168, onEntering: true, beganAway: true, text: away(12) },
    ]);
    expect(wake.reasons).toContain('breakThrough');
    expect(await t.news('Tess')).toEqual([away(12)]);
    // There as it began: never.
    await t.leave('Ursa');
    await t.enter('Ursa');
    expect(await t.news('Ursa')).toEqual([running(12)]);
    for (const day of [12, 13]) {
      await t.leave('Tess');
      await t.host(setChapterDay, { day });
      await t.enter('Tess');
      const again = (await t.now('Tess', listen, { listener: 'Tess', follow: false, observe: true })).events.find((e: any) => e.kind === 'chapter');
      expect(again).toMatchObject({ what: 'running', text: running(day) });
      expect(again.beganAway).toBeUndefined();
      await t.news('Tess');
    }
    // Theo comes in twice before observing: still told, once, with the day it is.
    await t.enter('Theo');
    await t.leave('Theo');
    await t.host(setChapterDay, { day: 14 });
    await t.enter('Theo');
    expect(await t.news('Theo')).toEqual([away(14)]);
    expect(await t.news('Theo')).toEqual([]);
    // Away again as the next one begins: told so again.
    await t.leave('Tess');
    await t.host(endChapter);
    await t.host(startChapter, { score: 'coins' });
    await t.enter('Tess');
    expect(await t.news('Tess')).toEqual(['The chapter has ended while you were away. You held 0 coins.', away(1)]);
  });

  test('in with an older CLI after it began while they were away, and then on a newer one: told so once (town-3fb.7 criteria 3a, 12)', async () => {
    const t = await chapters(['Tess', 'Theo']);
    await t.leave('Tess');
    await t.leave('Theo');
    await t.enter('Theo', t.older);
    await t.host(startChapter, { score: 'coins' });
    // Joining and starting in one millisecond can't be told apart; in the town they never are.
    await t.db.patch(t.worldId, { chapter: { ...(await t.db.get(t.worldId)).chapter, id: Date.now() - 1 } });
    await t.enter('Tess', t.older);
    // Theo was in the town as it began, on the older CLI.
    for (const [name, text] of [['Tess', away(1)], ['Theo', running(1)]] as const) {
      expect(await t.news(name, t.older)).toEqual([]);
      const told = await t.news(name);
      await t.engineRun();
      expect([...told, ...(await t.news(name)), ...(await t.news(name))]).toEqual([text]);
    }
  });

  test('one who comes in with an older CLI and then uses a newer one is told once (town-3fb.7 criteria 3, 12)', async () => {
    const t = await chapters(['Tess']);
    await t.host(startChapter, { score: 'coins' });
    await t.news('Tess');
    await t.leave('Tess');
    await t.enter('Tess', t.older);
    const told = await t.news('Tess');
    await t.engineRun();
    expect([...told, ...(await t.news('Tess')), ...(await t.news('Tess'))]).toEqual([running(1)]);
  });

  test('a wake tells their own coins and the day, the ten-minute one too, but not in a conversation; look does at any time (town-3fb.7 criteria 4 to 12)', async () => {
    const t = await chapters();
    const wake = async (as = t.now) => {
      const r = await as('Tess', listen, { listener: 'Tess', follow: false, observe: true });
      await as('Tess', listen, { listener: 'Tess', follow: false, observe: true, done: true, after: r.upTo, afterWorld: r.worldId });
      return r.wake;
    };
    const mine = async () => (await t.now('Tess', look)).me.standing;
    await t.host(setCoins, { name: 'Tess', coins: 14 });
    await t.host(setCoins, { name: 'Theo', coins: 77 });
    // Not taken out as idle while the clock below moves on.
    for (const [x, name] of ['Tess', 'Theo'].entries()) await t.patchPlayer(name, { position: { x: 5 + 2 * x, y: 5 }, lastInput: Date.now() + 3_600_000 });
    const alone = { coins: 14, chapter: null, text: 'Coins: 14.' };
    expect([(await wake()).standing, await mine()]).toEqual([alone, alone]);

    await t.host(startChapter, { score: 'coins' });
    await wake();
    // Neither coins nor the day changing is an event or a wake.
    await t.host(setCoins, { name: 'Tess', coins: 14 });
    await t.host(setCoins, { name: 'Theo', coins: 77 });
    await t.host(setChapterDay, { day: 11 });
    await t.db.patch(t.worldId, { clock: { time: ((await t.db.get(t.worldId)).clock?.time ?? 0) + 30 * 60_000 } });
    expect((await mine()).chapter.day).toBe(11);
    await t.host(startDay);
    expect((await mine()).chapter.day).toBe(12);
    expect(t.rows('gameEvents').filter((e: any) => e.data.kind === 'chapter').map((e: any) => e.data.what)).toEqual(['began', 'began']);
    expect(t.rows('gameEvents').filter((e: any) => e.to.length && /coins/.test(JSON.stringify(e.data)))).toEqual([]);
    while (await wake());

    const day12 = { coins: 14, chapter: { day: 12, days: 168 }, text: 'Coins: 14. Day 12 of 168.' };
    const clock = jest.spyOn(Date, 'now');
    try {
      clock.mockReturnValue(Date.now() + 11 * 60_000);
      const quiet = await wake();
      expect([quiet.reasons, quiet.standing, await mine()]).toEqual([['heartbeat'], day12, day12]);
      expect(JSON.stringify([quiet, await t.now('Tess', look), await t.now('Tess', character)])).not.toMatch(/\b77\b/);

      await t.host(setChapterDay, { day: 168 });
      const last = { coins: 14, chapter: { day: 168, days: 168, last: true }, text: 'Coins: 14. Day 168 of 168, the last.' };
      clock.mockReturnValue(Date.now() + 11 * 60_000);
      expect([(await wake()).standing, await mine()]).toEqual([last, last]);

      // In a conversation: not in the wake, still in look.
      const world = await t.db.get(t.worldId);
      const participants = ['Tess', 'Theo'].map((n) => ({ playerId: t.idOf(n), invited: 0, status: { kind: 'participating', started: 0 } }));
      await t.db.patch(t.worldId, { conversations: [{ id: 'c:900', creator: t.idOf('Tess'), created: 0, numMessages: 0, participants }] });
      clock.mockReturnValue(Date.now() + 11 * 60_000);
      const talking = await wake();
      expect([talking.reasons, 'standing' in talking, talking.needs.mood, await mine()]).toEqual([['heartbeat'], false, undefined, last]);
      await t.db.patch(t.worldId, { conversations: world.conversations });

      // An older CLI is told none of it.
      clock.mockReturnValue(Date.now() + 11 * 60_000);
      const old = await wake(t.older);
      expect(old.reasons).toEqual(['heartbeat']);
      expect(JSON.stringify([old, await t.older('Tess', look)])).not.toMatch(/\"standing\":|chapter|coins|of 168/i);
    } finally {
      clock.mockRestore();
    }
  });

  test('coins sold for right after a chapter is started count, before the engine has caught up too (criterion 5)', async () => {
    const t = await chapters(['Tess']);
    await t.host(setCoins, { name: 'Tess', coins: 9 });
    await (startChapter as any)._handler({ db: t.db }, { score: 'coins' });
    expect((await t.now('Tess', look)).me.coins).toBe(0);
  });

  test('the page is sent the day and the length, or that none runs; a host starts, ends and sets the day of one (criteria 12, 13)', async () => {
    const t = await chapters(['Tess']);
    expect(await t.page()).toBeNull();
    await expect(t.host(endChapter)).rejects.toThrow('No chapter is running');
    await expect(t.host(setChapterDay, { day: 3 })).rejects.toThrow('No chapter is running');
    await t.host(startChapter, { score: 'coins' });
    expect(await t.page()).toEqual({ day: 1, days: 168 });
    await expect(t.host(startChapter, { score: 'coins' })).rejects.toThrow('A chapter is running: day 1 of 168. testing:endChapter ends it');
    for (const day of [0, 169, 1.5]) await expect(t.host(setChapterDay, { day })).rejects.toThrow('A day of the chapter is 1 to 168');
    await t.host(setChapterDay, { day: 168 });
    expect(await t.page()).toEqual({ day: 168, days: 168 });
    await t.host(endChapter);
    expect(await t.page()).toBeNull();
  });
});

// A meadow of 40 by 40 with things of one tile each, the copse at (5, 1), Tess at (5, 5) and Theo at
// (7, 5), and more players where a test puts them, for the stories of epic town-3fb.
async function meadow(objects: Record<string, [number, number]>, at: Record<string, { x: number; y: number }> = { Tess: { x: 5, y: 5 }, Theo: { x: 7, y: 5 } }, contract = COINS_CONTRACT) {
  const t = await town([]);
  const layer = (fill: number) => Array.from({ length: 40 }, () => Array(40).fill(fill));
  const tiles = layer(-1);
  for (const [x, y] of Object.values(objects)) tiles[x][y] = 0;
  const places = [{ id: 'copse', name: 'the copse', classId: '', description: '', height: 0, blocksSight: false, cells: [[5, 1]] }];
  const things = Object.entries(objects).map(([kind, cell]) => ({ id: `${kind}:1`, kind, cells: [cell] }));
  await t.db.insert('maps', { worldId: t.worldId, width: 40, height: 40, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16, bgTiles: [layer(1)], objectTiles: [tiles], animatedSprites: [], places, things });
  for (const name of Object.keys(at)) await t.joinAs(name, { contract } as object);
  await t.engineRun();
  for (const [name, position] of Object.entries(at)) await t.patchPlayer(name, { position, lastInput: Date.now() + 3_600_000 });
  // The tests are not of fees, but for those of town-0jt.3.
  await t.db.patch(t.worldId, { rents: feesPaid(t.rows('characters').map((c) => c._id as string)) });
  const on = (contract: string) => (name: string, fn: any, args: object = {}) => t.as(name, fn, { contract, ...args });
  const now = on(contract);
  // What the page's panels are sent (town-3fb.9).
  const panels = () => (market as any)._handler({ db: t.db }, { worldId: t.worldId });
  // What it was refused with, or 'done'.
  const refused = (fn: any, args: object = {}, name = 'Tess') => now(name, fn, args).then(() => 'done', (e: any) => e.data);
  const thing = async (kind: string, name = 'Tess') => (await now(name, look)).things.find((x: any) => x.kind === kind);
  /** Their store is full of a kind. */
  const fill = async (name: string, kind: string) =>
    t.db.patch(t.worldId, { stores: [{ store: 'chest', character: t.rows('characters').find((c) => c.name === name)!._id, items: [{ kind, count: storeHolds('chest', kind) }] }] });
  const carrying = (kind?: string, count = 1, extra: object = {}, name = 'Tess') => t.patchPlayer(name, { carrying: kind && { kind, count, ...extra } });
  // A host's call, and the engine taking it in.
  const host = async (fn: any, args: object = {}) => {
    await fn._handler({ db: t.db }, args);
    await t.engineRun();
  };
  const page = () => (worldState as any)._handler({ db: t.db }, { worldId: t.worldId });
  // Everything told since they last listened.
  const heard = async (name: string, as = contract) => {
    const r = await on(as)(name, listen, { listener: name, follow: false, observe: true });
    await on(as)(name, listen, { listener: name, follow: false, observe: true, done: true, after: r.upTo, afterWorld: r.worldId });
    return r;
  };
  return { ...t, on, now, refused, thing, carrying, fill, host, page, panels, heard };
}
const STALE = { age: 6 * 60 * 60_000 };

describe('the store (town-3fb.4)', () => {
  const chest = (at: [number, number] = [6, 4]) => meadow({ chest: at });

  // `town store`, as a player reads it: "wheat 40 of 75".
  const lists = async (t: Awaited<ReturnType<typeof chest>>, name = 'Tess') =>
    (await t.now(name, store)).items.map((i: any) => `${i.kind} ${i.count} of ${i.holds}${i.freshness ? ` (${i.freshness})` : ''}`).join(', ');

  test('deposit and withdraw next to the chest move goods between the arms and my own store, answered before the engine has caught up and after; nobody else sees any of it (criteria 2, 4 to 7, 12, 15)', async () => {
    const t = await chest();
    await t.carrying('wheat', 20);
    expect(await t.now('Tess', deposit, { count: 15 })).toEqual({ kind: 'wheat', deposited: 15, into: 'chest', store: { kind: 'wheat', count: 15, holds: 75 }, holding: { kind: 'wheat', count: 5 } });
    expect(await t.now('Tess', deposit)).toEqual({ kind: 'wheat', deposited: 5, into: 'chest', store: { kind: 'wheat', count: 20, holds: 75 }, holding: null });
    for (const _ of [1, 2]) {
      expect(await t.now('Tess', store)).toEqual({ kind: 'chest', items: [{ kind: 'wheat', count: 20, holds: 75 }, { kind: 'flour', count: 0, holds: 75 }, { kind: 'bread', count: 0, holds: 15 }] });
      await t.engineRun();
    }
    expect(await lists(t, 'Theo')).toBe('wheat 0 of 75, flour 0 of 75, bread 0 of 15');
    expect(await t.refused(withdraw, { kind: 'wheat' }, 'Theo')).toBe("There's no wheat in your store.");
    expect(await t.now('Tess', withdraw, { kind: 'wheat', count: 3 })).toEqual({ kind: 'wheat', withdrawn: 3, from: 'chest', store: { kind: 'wheat', count: 17, holds: 75 }, holding: { kind: 'wheat', count: 3 } });
    await t.engineRun();
    expect((await t.db.get(t.worldId)).stores).toEqual([{ store: 'chest', character: t.rows('characters')[0]._id, items: [{ kind: 'wheat', count: 17 }] }]);
    expect((await t.now('Tess', look)).me.carrying).toMatchObject({ kind: 'wheat', count: 3 });
    // Nobody is told of anyone at it.
    expect((await t.heard('Theo')).events.filter((e: any) => !['inView', 'joined', 'chapter'].includes(e.kind))).toEqual([]);
  });

  test('store lists all it holds and changes nothing; what does not fit either way stays where it is (criteria 3, 4, 5, 5a, 16)', async () => {
    const t = await chest();
    await t.host(setStore, { name: 'Tess', wheat: 70, bread: 3 });
    const before = t.rows('inputs').length;
    expect(await lists(t)).toBe('wheat 70 of 75, flour 0 of 75, bread 3 of 15 (fresh)');
    expect(t.rows('inputs')).toHaveLength(before);
    await t.carrying('wheat', 20);
    expect(await t.now('Tess', deposit, { count: 10 })).toEqual({
      kind: 'wheat', deposited: 5, into: 'chest', store: { kind: 'wheat', count: 75, holds: 75 }, holding: { kind: 'wheat', count: 15 }, unstored: 5,
    });
    expect(await t.refused(deposit)).toBe('Your store is full of wheat: 75 is as much as it holds.');
    expect(await t.now('Tess', withdraw, { kind: 'wheat' })).toEqual({ kind: 'wheat', withdrawn: 10, from: 'chest', store: { kind: 'wheat', count: 65, holds: 75 }, holding: { kind: 'wheat', count: 25 } });
    await t.engineRun();
    await t.carrying('bread', 1, STALE);
    // One stale bread among three just baked: their average age is still that of fresh bread (town-8lk.8 criteria 1, 4).
    expect(await t.now('Tess', deposit)).toMatchObject({ store: { kind: 'bread', count: 4, holds: 15, freshness: 'fresh' }, holding: null });
    await t.engineRun();
    expect(await lists(t)).toBe('wheat 65 of 75, flour 0 of 75, bread 4 of 15 (fresh)');
  });

  test('every refusal says why, and points only at what is in view (criteria 7a, 16)', async () => {
    const t = await chest([5, 9]);
    const all: Array<[any, object]> = [[store, {}], [deposit, {}], [withdraw, { kind: 'wheat' }]];
    const each = async (text: string) => {
      for (const [fn, args] of all) expect(await t.refused(fn, args)).toBe(text);
    };
    await t.carrying('wheat', 5);
    await each("There's no store within reach. Nearest: a chest 4 cells south, by the copse.");
    await t.patchPlayer('Tess', { position: { x: 35, y: 35 } });
    await each("There's no store within reach, and none in view.");
    await t.patchPlayer('Tess', { position: { x: 5, y: 8 } });
    expect(await t.refused(deposit, { count: 6 })).toBe("You're carrying only 5 wheat.");
    expect(await t.refused(deposit, { count: 0 })).toBe('Give a whole number of at least 1, or none for all of it.');
    await t.carrying('water', 2);
    expect(await t.refused(deposit)).toBe("A chest takes only wheat, flour and bread, and you're carrying 2 water.");
    await t.carrying();
    expect(await t.refused(deposit)).toBe("You're not carrying anything.");
    expect(await t.refused(withdraw, { kind: 'wheat' })).toBe("There's no wheat in your store.");
    for (const kind of ['water', 'gold']) expect(await t.refused(withdraw, { kind })).toBe(`You can't withdraw "${kind}". What can be withdrawn: wheat, flour, bread.`);
    await t.host(setStore, { name: 'Tess', wheat: 40 });
    expect(await t.refused(withdraw, { kind: 'wheat', count: 41 })).toBe('Your store has only 40 wheat.');
    await t.carrying('flour', 1);
    expect(await t.refused(withdraw, { kind: 'wheat' })).toBe("You're carrying 1 flour, and you can carry only one kind of thing at a time.");
    await t.carrying('wheat', 25);
    expect(await t.refused(withdraw, { kind: 'wheat' })).toBe('Your arms are full: 25 wheat is as much as you can carry.');
    await t.patchPlayer('Tess', { sleep: { on: 'ground', since: 0 }, energy: { value: 50, level: 1 } });
    expect(await t.refused(store)).toBe("You are asleep and can't look into your store. town stop wakes you.");
    expect(await t.refused(deposit)).toBe("You are asleep and can't deposit anything. town stop wakes you.");
    expect(await t.refused(withdraw, { kind: 'wheat' })).toBe("You are asleep and can't withdraw anything. town stop wakes you.");
    expect((await t.thing('chest')).actions).toEqual([]);
    await t.patchPlayer('Tess', { sleep: undefined, hunger: { value: 0, faintedFor: 90_000 } });
    for (const [fn, args] of all) expect(await t.refused(fn, args)).toMatch(/fainted/);
  });

  test('put and grab do not reach the store: they refuse as with no chest there, and take from the ground and load the oven as before (criterion 5b)', async () => {
    const t = await meadow({ chest: [6, 4], oven: [4, 4] });
    await t.host(setStore, { name: 'Tess', wheat: 10 });
    expect(await t.refused(grab, { kind: 'wheat' })).toBe("There's no wheat within reach, and none in view.");
    expect(await t.refused(put, { kind: 'chest' })).toBe('"chest" is nothing you can put things into.');
    await t.db.patch(t.worldId, { stacks: [{ id: 'stack:1', kind: 'wheat', count: 4, x: 5, y: 5 }] });
    expect(await t.now('Tess', grab, { kind: 'wheat' })).toEqual({ kind: 'wheat', taken: 4, left: 0, holding: { kind: 'wheat', count: 4 } });
    expect(await t.refused(put)).toBe("An oven takes only flour and water, and you're carrying 4 wheat. town drop puts it down.");
    await t.engineRun();
    await t.carrying('flour', 3);
    expect((await t.now('Tess', look)).things.map((x: any) => [x.kind, x.actions]).sort()).toEqual([['chest', ['store', 'deposit', 'withdraw']], ['oven', ['put']]]);
    expect(await t.now('Tess', put)).toMatchObject({ into: 'oven', put: 3, holding: null });
    await t.engineRun();
    expect(await lists(t)).toBe('wheat 10 of 75, flour 0 of 75, bread 0 of 15');
    // Out of reach of all that takes it, a chest in view is not pointed at.
    await t.patchPlayer('Tess', { position: { x: 5, y: 9 } });
    await t.carrying('wheat', 5);
    expect(await t.refused(put)).toBe("There's nothing that takes wheat within reach. town drop puts it down.");
  });

  test('the chest is seen from afar, walked to, and explained once (criteria 11, 13, 14)', async () => {
    const t = await chest([5, 9]);
    expect((await t.thing('chest')).actions).toEqual([]);
    expect(await t.now('Tess', moveTo, { target: 'chest' })).toMatchObject({ kind: 'thing', name: 'a chest', destination: { x: 5, y: 8 } });
    const id = t.idOf('Tess');
    const effects = async () => {
      const world = await t.db.get(t.worldId);
      await appendEvents(t.db as any, t.worldId, [makeEvent({ kind: 'fainted', playerId: id, wakesIn: 1 }, [id])], () => world.players[0].human, scorer(t.db as any, t.worldId, world, Date.now()));
      return (await t.heard('Tess')).wake.effects.filter((e: string) => !e.startsWith('People'));
    };
    expect(await effects()).toEqual([
      'A chest: you have a store of your own in it, for up to 75 wheat, 75 flour and 15 bread. Next to one, town store lists what is in yours, town deposit puts in what you carry, and town withdraw <kind> takes it out.',
    ]);
    expect(await effects()).toEqual([]);
    await t.patchPlayer('Tess', { position: { x: 35, y: 35 } });
    await expect(t.now('Tess', moveTo, { target: 'chest' })).rejects.toThrow("You can't see a chest from here.");
  });

  // Each by itself: a wake, a look and more, nine times over, is much for one.
  test.each([['next to it', { x: 5, y: 5 }], ['away from it', { x: 5, y: 9 }]])('look, a wake, the log and character are the same whatever is in the store, %s (criteria 11, 12)', async (_where, position) => {
    const t = await chest();
    const seen = { id: 'chest:1', kind: 'chest', distance: 1.41, direction: 'north-east', nearest: { x: 6, y: 4 }, near: { id: 'copse', name: 'the copse' }, cells: [[6, 4]] };
    await t.heard('Tess');
    const clock = jest.spyOn(Date, 'now');
    try {
      let time = Date.now();
      // All that tells them anything, a wake after a quiet while in it.
      const told = async () => {
        clock.mockReturnValue((time += 11 * 60_000));
        await t.patchPlayer('Tess', { lastInput: time });
        const heard = await t.heard('Tess');
        expect(heard.wake.reasons).toEqual(['heartbeat']);
        // What a chest is, told now and then, names what one holds, and is the same for everyone.
        delete heard.wake.effects;
        return [heard, await t.now('Tess', look), await t.now('Tess', character), await t.now('Tess', log)];
      };
      await t.patchPlayer('Tess', { position });
      const near = position.y === 5;
      for (const held of [undefined, 'wheat', 'water']) {
        await t.carrying(held, 1);
        const actions = !near ? [] : held === 'wheat' ? ['store', 'deposit', 'withdraw'] : ['store', 'withdraw'];
        // Empty, part full, and full of all it holds.
        for (const [wheat, flour, bread] of [[0, 0, 0], [43, 37, 13], [75, 75, 15]]) {
          await t.host(setStore, { name: 'Tess', wheat, flour, bread });
          const all = await told();
          expect(JSON.stringify(all)).not.toMatch(/"count":(43|37|13|75|15)\b|\b(43|37|13|75|15) (wheat|flour|bread)|"holds"|"items"|"stores?":/);
          const thing = all[1].things.find(({ kind }: { kind: string }) => kind === 'chest');
          if (near) expect(thing).toEqual({ ...seen, actions });
          else expect(thing).toEqual({ ...seen, distance: expect.any(Number), direction: expect.any(String), actions });
        }
      }
    } finally {
      clock.mockRestore();
    }
  });

  test('a store stays when its character leaves, and nothing goes in by itself (criterion 8)', async () => {
    const t = await chest();
    await t.host(setStore, { name: 'Tess', wheat: 40 });
    await t.carrying('wheat', 3);
    await t.now('Tess', leaveWorld);
    await t.engineRun();
    const { stores, stacks } = await t.db.get(t.worldId);
    expect([stores[0].items, stacks[0]]).toMatchObject([[{ kind: 'wheat', count: 40 }], { kind: 'wheat', count: 3, x: 5, y: 5 }]);
    await t.now('Tess', join);
    await t.engineRun();
    // A new player of the same character.
    const { players } = await t.db.get(t.worldId);
    await t.db.patch(t.worldId, { players: players.map((p: any) => (p.id === t.idOf('Theo') ? p : { ...p, position: { x: 5, y: 5 } })) });
    expect(await lists(t)).toBe('wheat 40 of 75, flour 0 of 75, bread 0 of 15');
  });

  test('an older CLI is told nothing of the chest, its store or its spoiled bread (criteria 19, 20)', async () => {
    const t = await chest();
    await t.host(setStore, { name: 'Tess', bread: 3 });
    const older = t.on(DRAUGHTS_CONTRACT);
    await t.carrying('wheat', 5);
    expect((await older('Tess', look)).things).toEqual([]);
    for (const [fn, args] of [[store, {}], [deposit, {}], [withdraw, { kind: 'bread' }]] as Array<[any, object]>) {
      await expect(older('Tess', fn, args)).rejects.toThrow('The store needs a newer town CLI. Update the town CLI.');
    }
    await expect(older('Tess', moveTo, { target: 'chest' })).rejects.toThrow('chest');
  });

  test('the page is sent each store, of those away too; a host sets one and places a chest (criteria 17, 18)', async () => {
    const t = await meadow({});
    await expect(t.host(placeChest, { x: 99, y: 5 })).rejects.toThrow("A chest can't be put on (99, 5)");
    await t.host(placeChest, { x: 6, y: 4 });
    expect(await t.thing('chest')).toMatchObject({ id: 'chest:trial', actions: ['store', 'withdraw'] });
    await t.host(placeChest, { x: 4, y: 4 });
    expect((await t.thing('chest')).cells).toEqual([[4, 4]]);
    for (const args of [{ wheat: 251 }, { bread: 51 }, { flour: -1 }]) await expect(t.host(setStore, { name: 'Tess', ...args })).rejects.toThrow('A store holds 0 to');
    await expect(t.host(setStore, { name: 'Nobody', wheat: 1 })).rejects.toThrow('No character named Nobody');
    await t.host(setStore, { name: 'Tess', wheat: 40, bread: 2, ...STALE });
    await t.host(setStore, { name: 'Theo', flour: 1 });
    await t.now('Theo', leaveWorld);
    await t.engineRun();
    expect((await t.page()).stores).toEqual([
      { store: 'chest', name: 'Tess', look: expect.any(String), playerId: t.idOf('Tess'), items: [{ kind: 'wheat', count: 40 }, { kind: 'bread', count: 2, freshness: 'stale' }] },
      { store: 'chest', name: 'Theo', look: expect.any(String), playerId: null, items: [{ kind: 'flour', count: 1 }] },
    ]);
    await t.host(setStore, { name: 'Theo', flour: 0 });
    expect((await t.page()).stores).toHaveLength(1);
  });
});

describe('the board (town-3fb.6)', () => {
  const board = async (at: [number, number] = [6, 4]) => {
    const t = await meadow({ board: at });
    const reads = async (name = 'Tess') => {
      const { kind, sections } = await t.now(name, read);
      const standings = sections.filter((s: any) => s.kind !== 'goal');
      expect([kind, standings.length, standings[0].kind]).toEqual(['board', 1, 'standings']);
      return standings[0];
    };
    const brief = async (name = 'Tess') => {
      const { text, lines } = await reads(name);
      return [text, ...lines];
    };
    // From an hour that is no morning's first, which would be the morning already.
    const morning = async () => {
      const { clock } = await t.db.get(t.worldId);
      await t.db.patch(t.worldId, { clock: { time: (clock?.time ?? 0) + 60_000 } });
      await t.host(startDay);
    };
    const leave = async (name: string) => (await t.now(name, leaveWorld), await t.engineRun());
    return { ...t, reads, brief, morning, leave };
  };

  test('with no chapter yet it lists the coins as of this morning, of those away too, and says nothing of a chapter (criteria 3, 4, 7)', async () => {
    const t = await board();
    expect(await t.brief()).toEqual(['Nothing is written up yet. The town writes up the coins when morning comes.']);
    await t.host(setCoins, { name: 'Theo', coins: 1 });
    await t.leave('Theo');
    await t.host(setCoins, { name: 'Tess', coins: 12 });
    // Signed in, and never in the town.
    await t.db.insert('characters', { owner: 'x', name: 'Nell', lastPlayed: 5 });
    await t.morning();
    expect(await t.now('Tess', read)).toEqual({
      kind: 'board',
      sections: [
        {
          kind: 'standings',
          text: 'Coins as of this morning:',
          lines: ['1. Tess: 12 coins', '2. Theo: 1 coin'],
          asOf: 'morning',
          standings: [{ place: 1, name: 'Tess', coins: 12 }, { place: 2, name: 'Theo', coins: 1 }],
        },
      ],
    });
    // Coins gained later are not on it until the next morning.
    await t.host(setCoins, { name: 'Tess', coins: 0 });
    expect((await t.brief())[1]).toBe('1. Tess: 12 coins');
    await t.morning();
    expect(await t.brief()).toEqual(['Coins as of this morning:', '1. Theo: 1 coin', '2. Tess: 0 coins']);
  });

  test('during a chapter: the day, and whoever has been in the town in it; equal coins share a place; its end stays up until another starts (criteria 3, 5, 6)', async () => {
    const t = await board();
    await t.leave('Theo');
    await t.host(startChapter, { score: 'coins' });
    expect(await t.brief()).toEqual(['Day 1 of 168. Coins as of the start of the chapter:', '1. Tess: 0 coins']);
    await t.joinAs('Nell', { contract: COINS_CONTRACT } as object);
    await t.joinAs('Bo', { contract: COINS_CONTRACT } as object);
    await t.engineRun();
    for (const [name, coins] of [['Tess', 5], ['Nell', 8], ['Bo', 5]] as const) await t.host(setCoins, { name, coins });
    await t.leave('Nell');
    await t.host(setChapterDay, { day: 11 });
    await t.morning();
    expect(await t.reads()).toMatchObject({ day: 12, days: 168 });
    expect(await t.brief()).toEqual(['Day 12 of 168. Coins as of this morning:', '1. Nell: 8 coins', '2. Bo: 5 coins', '2. Tess: 5 coins']);
    await t.host(setCoins, { name: 'Tess', coins: 9 });
    await t.host(endChapter);
    const final = ['The chapter has ended. Coins at its end:', '1. Tess: 9 coins', '2. Nell: 8 coins', '3. Bo: 5 coins'];
    expect(await t.brief()).toEqual(final);
    await t.host(setCoins, { name: 'Bo', coins: 100 });
    await t.morning();
    expect(await t.brief()).toEqual(final);
    await expect(t.host(writeBoard)).rejects.toThrow('stay up until another starts');
    await t.host(startChapter, { score: 'coins' });
    expect(await t.brief()).toEqual(['Day 1 of 168. Coins as of the start of the chapter:', '1. Bo: 0 coins', '1. Tess: 0 coins']);
  });

  test('look says only that it is there, with read when next to it; move to walks to it; it is explained once (criteria 8, 9, 11, 12)', async () => {
    const t = await board([5, 9]);
    await t.morning();
    const seen = { id: 'board:1', kind: 'board', distance: 4, direction: 'south', nearest: { x: 5, y: 9 }, near: { id: 'copse', name: 'the copse' }, cells: [[5, 9]] };
    expect(await t.thing('board')).toEqual({ ...seen, actions: [] });
    expect(await t.now('Tess', moveTo, { target: 'the board' })).toMatchObject({ kind: 'thing', name: 'a board', destination: { x: 5, y: 8 } });
    const id = t.idOf('Tess');
    const world = await t.db.get(t.worldId);
    await appendEvents(t.db as any, t.worldId, [makeEvent({ kind: 'fainted', playerId: id, wakesIn: 1 }, [id])], () => world.players[0].human, scorer(t.db as any, t.worldId, world, Date.now()));
    expect((await t.heard('Tess')).wake.effects).toContain('A board: the town writes up here how many coins each character has. Next to one, town read reads it.');
    await t.engineRun();
    await t.patchPlayer('Tess', { position: { x: 5, y: 8 }, pathfinding: undefined });
    expect(await t.thing('board')).toEqual({ ...seen, distance: 1, actions: ['read'] });
    await t.patchPlayer('Tess', { position: { x: 35, y: 35 } });
    await expect(t.now('Tess', moveTo, { target: 'board' })).rejects.toThrow("You can't see a board from here.");
  });

  test('read is refused with the reason, and needs a newer CLI, which alone is told of a board (criteria 2, 10, 18)', async () => {
    const t = await board([5, 9]);
    expect(await t.refused(read)).toBe("There's nothing to read within reach. Nearest: a board 4 cells south, by the copse.");
    await t.patchPlayer('Tess', { position: { x: 35, y: 35 } });
    expect(await t.refused(read)).toBe("There's nothing to read within reach, and nothing in view.");
    await t.patchPlayer('Tess', { position: { x: 5, y: 8 }, sleep: { on: 'ground', since: 0 }, energy: { value: 50, level: 1 } });
    expect(await t.refused(read)).toBe("You are asleep and can't read anything. town stop wakes you.");
    await t.patchPlayer('Tess', { sleep: undefined });
    const older = t.on(DRAUGHTS_CONTRACT);
    await expect(older('Tess', read)).rejects.toThrow('Reading needs a newer town CLI. Update the town CLI.');
    expect((await older('Tess', look)).things).toEqual([]);
  });

  test('each morning of a chapter everyone is pointed to the board, asleep ones as they wake, and it says the day, and no goal (town-eno.38)', async () => {
    const t = await board();
    const pointed = async (name: string) => (await t.heard(name, ECONOMY_CONTRACT)).events.filter((e: any) => /The notice board has the town's news\. Knowledge is power, and books hold knowledge\./.test(e.text)).map((e: any) => e.kind);
    await t.db.patch(t.worldId, { clock: { time: 0.8 * DAY_MS } });
    await t.host(startDay);
    expect([await pointed('Tess'), await pointed('Theo')]).toEqual([[], []]);
    await t.host(startChapter);
    expect((await t.now('Tess', read)).sections[0]).toEqual({ kind: 'day', text: 'Day 1 of 168 of the chapter.', lines: [], day: 1, days: 168 });
    // One who gets up by choice, too.
    const asleep = { sleep: { on: 'ground' as const, since: 0 }, energy: { value: 50, level: 1 } };
    await t.patchPlayer('Theo', asleep);
    await t.db.patch(t.worldId, { clock: { time: 1.8 * DAY_MS } });
    await t.host(startDay);
    expect([await pointed('Tess'), await pointed('Theo')]).toEqual([['timeOfDay'], []]);
    await t.now('Theo', stop);
    await t.engineRun();
    expect([await pointed('Tess'), await pointed('Theo')]).toEqual([[], ['timeOfDay']]);
  });

  test('a winter that a host announces is on the board right after the day, with what the town has as it was written up, and in the pointer of each morning until its day', async () => {
    const t = await board();
    const current = t.on(HOMES_CONTRACT);
    const first = async () => (await current('Tess', read)).sections[1];
    const pointer = async () => (await t.heard('Tess', HOMES_CONTRACT)).events.find((e: any) => e.kind === 'timeOfDay' && /notice board/.test(e.text))?.text;
    const chapterDay = async (day: number) => (await t.host(setChapterDay, { day }), await t.db.patch(t.worldId, { clock: { time: (await t.db.get(t.worldId)).clock.time + 0.8 * DAY_MS } }), await t.host(startDay));
    await expect(t.host(announceWinter, { day: 45, people: 6 })).rejects.toThrow('No chapter is running');
    await t.host(startChapter);
    await expect(t.host(announceWinter, { day: 1, people: 6 })).rejects.toThrow('Today is day 1');
    expect((await first())?.kind).not.toBe('winter');
    await t.carrying('wood', 12);
    await t.host(setStore, { name: 'Theo', wheat: 20, bread: 3 });
    await t.host(announceWinter, { day: 45, people: 6 });
    expect(await first()).toEqual({
      kind: 'winter',
      text: 'A hard winter comes on day 45, and lasts 14 days. A lean-to will not be warm enough.',
      lines: [
        'While it lasts nothing grows and nothing can be sown, the lake is frozen and nobody can fish, and the berry bushes are bare. Ripe crops can still be harvested, and trees felled.',
        'The cold can kill, and so can hunger. Whoever dies in the winter is gone until the next chapter.',
        'The town will need: 140 food, 200 firewood, a warm bed for each of 6. The firewood is for a fire by each bed at night, and one fire for all by day.',
        'The town has, as of earlier today: 23 food, 12 firewood, 0 warm beds.',
        'A warm bed: a house (30 planks, 5 nails), a bed (6 planks), a fire.',
        'From sowing to ripe, while watered: wheat 7 days, potatoes 4 days, pumpkins 10 days, beans 7 days, cabbages 6 days.',
        'Food counts meals, and wheat, flour, potatoes, pumpkins, cabbages and fish as one meal each.',
      ],
      day: 45,
      stock: { food: 23, wood: 12, warmBeds: 0 },
      need: { food: 140, wood: 200, warmBeds: 6 },
      asOf: 'now',
    });
    expect((await t.now('Tess', read)).sections.map((s: any) => s.kind)).toEqual(['day']);
    expect((await t.page()).world).not.toHaveProperty('winter');
    // What is gathered later is counted the next morning.
    await t.carrying('wood', 15);
    expect((await first()).stock.wood).toBe(12);
    await chapterDay(43);
    expect((await first()).lines[3]).toBe('The town has, as of this morning: 23 food, 15 firewood, 0 warm beds.');
    expect(await pointer()).toBe("It is morning. The notice board says what the hard winter that comes on day 45 will bring, and what the town will need. Knowledge is power, and books hold knowledge.");
    // Moved, it says for which day it was first announced.
    await t.host(announceWinter, { day: 55, people: 6 });
    expect((await first()).text).toBe('A hard winter comes on day 55, and lasts 14 days. A lean-to will not be warm enough. It was first announced for day 45.');
    await t.host(announceWinter, { day: 45, people: 6 });
    expect((await first()).text).not.toContain('first announced');
    await t.host(callOffWinter);
    expect((await first())?.kind).not.toBe('winter');
  });

  test('a winter set as the chapter starts is told of nowhere until the morning of the merchant\u2019s first visit, and then on the board and in that morning\u2019s message, for as many as are in the town (town-eno.42)', async () => {
    const t = await board();
    const current = t.on(HOMES_CONTRACT);
    const kinds = async () => (await current('Tess', read)).sections.map((s: any) => s.kind);
    const heard = async () => (await t.heard('Tess', HOMES_CONTRACT)).events.map((e: any) => e.text).join(' ');
    const morning = async (day: number) => (await t.host(setChapterDay, { day }), await t.db.patch(t.worldId, { clock: { time: (await t.db.get(t.worldId)).clock.time + 0.8 * DAY_MS } }), await t.host(startDay), await t.engineRun(), await heard());
    for (const winter of [7, 169, 20.5]) await expect(t.host(startChapter, { winter })).rejects.toThrow('can come on day 8 to 168');
    await expect(t.host(startChapter, { winter: 45, score: 'coins' })).rejects.toThrow('announceWinter');
    await t.host(startChapter, { winter: 45 });
    await t.engineRun();
    expect(await heard()).not.toMatch(/winter/);
    expect((await t.db.get(t.worldId)).winterSet).toBe(45);
    expect((await t.page()).world).not.toHaveProperty('winterSet');
    // Up to the day before nothing speaks of it.
    expect(await morning(5)).not.toMatch(/winter/);
    expect(await kinds()).not.toContain('winter');
    expect(JSON.stringify([await current('Tess', look), await current('Tess', character)])).not.toMatch(/winter/);
    expect(await morning(6)).toContain('The notice board says what the hard winter that comes on day 45 will bring, and what the town will need.');
    const winter = (await current('Tess', read)).sections.find((s: any) => s.kind === 'winter');
    expect(winter).toMatchObject({ day: 45, need: { warmBeds: 2 }, asOf: 'morning' });
    const world = await t.db.get(t.worldId);
    expect([world.winter, world.winterSet]).toEqual([{ day: 45, people: 2 }, undefined]);
    // It is announced once.
    await morning(7);
    expect((await t.db.get(t.worldId)).winter).toEqual({ day: 45, people: 2 });
  });

  test('a host who announces a winter before that, or calls it off, takes away the one that was set', async () => {
    const t = await board();
    await t.host(startChapter, { winter: 45 });
    await t.host(announceWinter, { day: 30, people: 3 });
    expect(await t.db.get(t.worldId)).toMatchObject({ winter: { day: 30, people: 3 } });
    expect((await t.db.get(t.worldId)).winterSet).toBeUndefined();
    await t.host(endChapter);
    await t.host(startChapter, { winter: 45 });
    await t.host(callOffWinter);
    const world = await t.db.get(t.worldId);
    expect([world.winter, world.winterSet]).toEqual([undefined, undefined]);
  });

  test('while a winter is on, the board says how long and what is left, they are told how cold it is, and nothing can be worked at that the frost stops', async () => {
    const t = await board();
    const current = t.on(HOMES_CONTRACT);
    const first = async () => (await current('Tess', read)).sections[1];
    const morning = async (day: number) => (await t.host(setChapterDay, { day }), await t.db.patch(t.worldId, { clock: { time: (await t.db.get(t.worldId)).clock.time + 0.8 * DAY_MS } }), await t.host(startDay), await t.engineRun(), (await t.heard('Tess', HOMES_CONTRACT)).events);
    await t.host(startChapter);
    // Their CLI knows of health from now on.
    await t.heard('Tess', HOMES_CONTRACT);
    await t.host(announceWinter, { day: 45, people: 2 });
    expect([(await current('Tess', look)).me.temperature, (await current('Tess', character)).warmth, (await t.page()).world.winter]).toEqual([undefined, undefined, undefined]);
    expect((await t.on(FEWER_REQUESTS_CONTRACT)('Tess', look)).me.temperature).toEqual({ here: 24, outside: 24, text: 'It is 24 °C here, out in the open.' });
    expect((await morning(44)).map((e: any) => e.text)).toContain('The hard winter has come, and lasts 14 days. Out in the open it is 0 °C by day and -15 °C at night. The ground and the lake are frozen, nothing grows, and the berry bushes are bare.');
    expect(await first()).toEqual({
      kind: 'winter',
      text: 'The hard winter: day 1 of 14. It ends on the morning of day 59.',
      lines: [
        'While it lasts nothing grows and nothing can be sown, the lake is frozen and nobody can fish, and the berry bushes are bare. Ripe crops can still be harvested, and trees felled.',
        'The cold can kill, and so can hunger. Whoever dies in the winter is gone until the next chapter.',
        'The town has, as of this morning: 0 food, 0 firewood, 0 warm beds.',
        '2 people need, for the days left with today: 50 food, 90 firewood, a warm bed each.',
        'Food counts meals, and wheat, flour, potatoes, pumpkins, cabbages and fish as one meal each.',
      ],
      day: 45,
      stock: { food: 0, wood: 0, warmBeds: 0 },
      need: { food: 50, wood: 90, warmBeds: 2 },
      asOf: 'morning',
    });
    const me = (await current('Tess', look)).me;
    expect([me.temperature, me.needs.warmth, (await current('Tess', character)).warmth]).toEqual([{ here: 0, outside: 0, text: 'It is 0 °C here, out in the open.' }, 'warm', { state: 'warm' }]);
    // The page is sent that it is on, for the temperatures, and nothing more of it.
    expect((await t.page()).world.winter).toEqual({ day: 45, people: 2, begun: true });
    await expect(current('Tess', till)).rejects.toThrow('The ground is frozen: nothing can be tilled until the hard winter is over.');
    expect((await morning(47)).find((e: any) => e.kind === 'timeOfDay').text).toBe("It is morning. It is day 4 of the hard winter, which lasts 14 days. The notice board says what the town has left for it. Knowledge is power, and books hold knowledge.");
  });

  test('whoever died in a winter is told so whatever they try, and can come back in the next chapter, or when a host lets them; the board says who died', async () => {
    const t = await board();
    const current = t.on(HOMES_CONTRACT);
    await t.host(startChapter);
    for (const name of ['Tess', 'Theo']) await t.heard(name, HOMES_CONTRACT);
    await t.host(announceWinter, { day: 2, people: 2 });
    await t.morning();
    await t.patchPlayer('Tess', { warmth: { value: 0, level: 2 }, body: { conditions: [conditionAt('hypothermia', 99.99999)] } });
    await elapse(t, 1000);
    const gone = 'You died in the hard winter, on day 2, of the cold. You can come back to the town when the next chapter starts.';
    expect([(await current('Tess', look)).me, (await current('Tess', character)).gone]).toEqual([expect.objectContaining({ inWorld: false, gone }), gone]);
    await expect(current('Tess', join)).rejects.toThrow(gone);
    await expect(current('Tess', read)).rejects.toThrow(gone);
    await expect(current('Tess', till)).rejects.toThrow(gone);
    const sections = async () => (await current('Theo', read)).sections;
    expect((await sections())[1].lines.at(-1)).toBe('Died in the winter: Tess, on day 2, of the cold.');
    expect((await sections())[1].dead).toEqual([{ name: 'Tess', day: 2, of: 'cold' }]);
    await t.host(letBack, { name: 'Tess' });
    await current('Tess', join);
    await t.engineRun();
    await t.patchPlayer('Tess', { warmth: { value: 0, level: 2 }, body: { conditions: [conditionAt('hypothermia', 99.99999)] } });
    await elapse(t, 1000);
    await expect(current('Tess', join)).rejects.toThrow(gone);
    await t.host(callOffWinter);
    await t.host(endChapter);
    await expect(current('Tess', join)).rejects.toThrow(gone);
    await t.host(startChapter);
    await current('Tess', join);
  });

  test("reading, and a new day's writing, tell nobody anything, and nobody else's coins are told anywhere else (criteria 10, 13)", async () => {
    const t = await board();
    await t.host(setCoins, { name: 'Theo', coins: 77 });
    await t.heard('Tess');
    await t.heard('Theo');
    await t.morning();
    await t.now('Tess', read);
    for (const name of ['Tess', 'Theo']) expect((await t.heard(name)).events.map((e: any) => e.kind).filter((k: string) => !['timeOfDay', 'inView'].includes(k))).toEqual([]);
    expect(JSON.stringify([await t.now('Tess', look), await t.now('Tess', character)])).not.toMatch(/\b77\b/);
    expect(await t.brief()).toContain('1. Theo: 77 coins');
  });

  test('the page is sent the standings as they are now; a host writes the board up and places one (criteria 16, 17)', async () => {
    const t = await meadow({});
    await expect(t.host(placeBoard, { x: 99, y: 5 })).rejects.toThrow("A board can't be put on (99, 5)");
    await t.host(placeBoard, { x: 6, y: 4 });
    await t.host(setCoins, { name: 'Theo', coins: 3 });
    const page = async () => (await t.page()).standings;
    expect(await page()).toEqual([{ place: 1, name: 'Theo', coins: 3 }, { place: 2, name: 'Tess', coins: 0 }]);
    await t.host(writeBoard);
    const { sections } = await t.now('Tess', read);
    expect([sections[0].text, ...sections[0].lines]).toEqual(['Coins as of earlier today:', '1. Theo: 3 coins', '2. Tess: 0 coins']);
    await t.now('Theo', leaveWorld);
    await t.engineRun();
    expect(await page()).toHaveLength(2);
    // During a chapter only those who have been in it; after it, everyone again.
    await t.host(startChapter, { score: 'coins' });
    expect(await page()).toEqual([{ place: 1, name: 'Tess', coins: 0 }]);
    await t.host(endChapter);
    expect((await page()).map((r: any) => r.name)).toEqual(['Tess', 'Theo']);
  });
});

describe('trades (town-3fb.5)', () => {
  const [BREAD, PRICE] = [[{ what: 'bread', count: 3 }], [{ what: 'coins', count: 10 }]];
  const nowItems = (side: Array<{ what: string; count: number }>, extra = {}) => side.map((i) => ({ ...i, when: 'now', ...extra }));
  // Rosa at (5, 5) with 5 bread, Bo next to them with 12 coins, and Cy on Bo's other side.
  const market = async () => {
    const t = await meadow({}, { Rosa: { x: 5, y: 5 }, Bo: { x: 6, y: 5 }, Cy: { x: 7, y: 5 } });
    await t.patchPlayer('Rosa', { carrying: { kind: 'bread', count: 5 } });
    await t.patchPlayer('Bo', { coins: 12 });
    for (const name of ['Rosa', 'Bo', 'Cy']) await t.heard(name);
    const offer = (from = 'Rosa', name = 'Bo', give: object[] = BREAD, want: object[] = PRICE) => t.now(from, trade, { what: 'offer', name, give, want });
    const no = (args: object, name = 'Rosa') => t.refused(trade, args, name);
    const me = async (name: string) => (await t.now(name, look)).me;
    const news = async (name: string, contract = COINS_CONTRACT) => {
      const r = await t.heard(name, contract);
      return { ...r, trades: (r.events ?? []).filter((e: any) => e.kind.startsWith('trade')) };
    };
    const talk = async (...names: string[]) => {
      const world = await t.db.get(t.worldId);
      const participants = names.map((name) => ({ playerId: t.idOf(name), invited: 1, status: { kind: 'participating' as const, started: Date.now() } }));
      await t.db.patch(t.worldId, { conversations: [...world.conversations, { id: 'c:900', creator: t.idOf(names[0]), created: Date.now(), numMessages: 0, participants }] });
    };
    return { ...t, offer, no, me, news, talk };
  };

  test('an offer is told at once, wakes the other, stands in the status of both, and is agreed to: what changed hands, and the coins (criteria 1, 3, 8, 12, 16)', async () => {
    const t = await market();
    const terms = { give: nowItems(BREAD, { freshness: 'fresh' }), want: nowItems(PRICE) };
    expect(await t.offer()).toEqual({ did: 'offered', offer: expect.any(String), with: 'Bo', ...terms, secondsLeft: 60, text: 'You offer Bo 3 fresh bread for 10 coins.' });
    const id = expect.any(String);
    for (const _ of [1, 2]) {
      expect((await t.me('Rosa')).myOffer).toEqual({ id, ...terms, secondsLeft: 60, with: { playerId: t.idOf('Bo'), name: 'Bo' }, text: 'You offer Bo 3 fresh bread for 10 coins.', actions: ['trade cancel'] });
      expect((await t.me('Bo')).offers).toEqual([{ id, ...terms, secondsLeft: 60, with: { playerId: t.idOf('Rosa'), name: 'Rosa' }, text: 'Rosa offers you 3 fresh bread for 10 coins.', actions: ['trade accept', 'trade decline'] }]);
      await t.engineRun();
    }
    const { trades, wake } = await t.news('Bo');
    expect(trades).toMatchObject([{ kind: 'tradeOffer', with: { name: 'Rosa' }, ...terms, text: 'Rosa offers you 3 fresh bread for 10 coins.' }]);
    expect(wake.reasons.length).toBeGreaterThan(0);
    expect(await t.now('Bo', trade, { what: 'accept' })).toEqual({
      did: 'traded', with: 'Rosa', gave: terms.want, got: terms.give, coins: 2, holding: { kind: 'bread', count: 3, freshness: 'fresh' }, text: 'You gave Rosa 10 coins and got 3 fresh bread. You hold 2 coins.',
    });
    for (const _ of [1, 2]) {
      expect(await t.me('Rosa')).toMatchObject({ coins: 10, carrying: { kind: 'bread', count: 2 } });
      expect(await t.me('Bo')).toMatchObject({ coins: 2, carrying: { kind: 'bread', count: 3 } });
      expect([(await t.me('Rosa')).myOffer, (await t.me('Bo')).offers]).toEqual([undefined, undefined]);
      await t.engineRun();
    }
    expect((await t.news('Rosa')).trades).toMatchObject([{ kind: 'tradeDone', with: { name: 'Bo' }, coins: 10, text: 'You gave Bo 3 fresh bread and got 10 coins. You hold 10 coins.' }]);
    // The one who agreed was answered; nobody else is told of any of it (criterion 13).
    expect((await t.news('Bo')).trades).toEqual([]);
    expect((await t.news('Cy')).trades).toEqual([]);
    expect(JSON.stringify(await t.now('Cy', look))).not.toMatch(/offer|coins":(2|10)/);
  });

  test('it is logged with both characters and what each gave, and told to nobody there (criterion 17)', async () => {
    const t = await market();
    await t.offer();
    await t.now('Bo', trade, { what: 'accept' });
    await t.offer('Bo', 'Rosa', [{ what: 'coins', count: 1 }], []);
    await t.now('Rosa', trade, { what: 'decline' });
    await t.engineRun();
    const [rosa, bo] = t.rows('characters').map((c) => c._id);
    const log = t.rows('gameEvents').filter((e) => ['traded', 'offerEnded'].includes(e.kind));
    expect(log).toMatchObject([
      { to: [], data: { kind: 'traded', characters: [rosa, bo], gave: [{ what: 'bread', count: 3 }], got: [{ what: 'coins', count: 10 }] } },
      { to: [], data: { kind: 'offerEnded', characters: [bo, rosa], give: [{ what: 'coins', count: 1 }], want: [], end: { how: 'declined' } } },
    ]);
  });

  test('decline and cancel answer who does it and tell the other; an offer back replaces the one it answers (criteria 4, 6)', async () => {
    const t = await market();
    await t.offer();
    expect(await t.now('Bo', trade, { what: 'decline', name: 'rosa' })).toMatchObject({ did: 'declined', with: 'Rosa', text: "You declined Rosa's offer of 3 fresh bread for 10 coins." });
    await t.offer();
    expect(await t.now('Rosa', trade, { what: 'cancel' })).toMatchObject({ did: 'cancelled', with: 'Bo', text: 'You no longer offer Bo 3 fresh bread for 10 coins.' });
    await t.offer();
    expect(await t.offer('Bo', 'Rosa', [{ what: 'coins', count: 7 }], BREAD)).toMatchObject({
      replaced: [{ mine: false, with: 'Rosa', want: nowItems(PRICE) }],
      text: "You offer Rosa 7 coins for 3 bread. Rosa's offer of 3 fresh bread for 10 coins is over.",
    });
    expect([(await t.me('Rosa')).myOffer, (await t.me('Rosa')).offers.length]).toEqual([undefined, 1]);
    await t.engineRun();
    expect((await t.news('Rosa')).trades.map((e: any) => e.text)).toEqual([
      'Bo declined your offer of 3 fresh bread for 10 coins.',
      'Bo offers you 7 coins for 3 bread, in place of your offer of 3 fresh bread for 10 coins.',
    ]);
    expect((await t.news('Bo')).trades.map((e: any) => e.text)).toEqual([
      'Rosa offers you 3 fresh bread for 10 coins.',
      'Rosa offers you 3 fresh bread for 10 coins.',
      'Rosa no longer offers you 3 fresh bread for 10 coins.',
      'Rosa offers you 3 fresh bread for 10 coins.',
    ]);
  });

  test('with offers from more than one, accept and decline are refused with each command, and take a name (criteria 6, 12)', async () => {
    const t = await market();
    await t.patchPlayer('Cy', { carrying: { kind: 'wheat', count: 1 } });
    expect(await t.no({ what: 'accept' }, 'Bo')).toBe('No offer waits for your answer.');
    expect(await t.no({ what: 'cancel' }, 'Bo')).toBe('You have no offer out.');
    await t.offer();
    await t.offer('Cy', 'Bo', [{ what: 'wheat', count: 1 }], []);
    expect(await t.no({ what: 'accept' }, 'Bo')).toBe('More than one offer waits for your answer. Say whose: town trade accept Rosa, town trade accept Cy.');
    expect(await t.no({ what: 'accept', name: 'Dee' }, 'Bo')).toBe('No offer from Dee waits for your answer.');
    expect((await t.me('Bo')).offers.map((o: any) => o.actions)).toEqual([['trade accept Rosa', 'trade decline Rosa'], ['trade accept Cy', 'trade decline Cy']]);
    expect(await t.now('Bo', trade, { what: 'accept', name: 'Cy' })).toMatchObject({ did: 'traded', gave: [], coins: 12, text: 'You gave Cy nothing and got 1 wheat. You hold 12 coins.' });
    // Rosa's still stands, and comes to nothing on what Bo now has.
    await t.fill('Bo', 'bread');
    expect(await t.now('Bo', trade, { what: 'accept' })).toMatchObject({ did: 'over', how: 'failed', with: 'Rosa', text: "Rosa's offer of 3 fresh bread for 10 coins came to nothing: you have no room for 3 bread, in your arms and your store together." });
    await t.engineRun();
    expect((await t.news('Rosa')).trades.map((e: any) => e.text)).toEqual(['Your offer to Bo of 3 fresh bread for 10 coins came to nothing: Bo cannot take what was agreed.']);
    expect(await t.me('Bo')).toMatchObject({ coins: 12, carrying: { kind: 'wheat', count: 1 } });
  });

  describe('a check that fails at agreement: exactly why to the one whose side it was; to the other, no reason, amount or field that tells one (criterion 9)', () => {
    const [CANT_GIVE, CANT_TAKE] = ['give', 'take'].map((what) => (name: string) => `${name} cannot ${what} what was agreed.`);
    const [WHEAT, FLOUR] = [[{ what: 'wheat', count: 20 }], [{ what: 'flour', count: 4 }]];
    type Side = Array<{ what: string; count: number }>;
    // Rosa offers Bo `give` for `want`, each having it; then `rosa` or `bo` changes, and Bo accepts.
    const cases: Array<[string, { give?: Side; want?: Side; rosa?: object; bo?: object; full?: string }, 'Rosa' | 'Bo', string, (name: string) => string]> = [
      ["the maker's coins", { give: PRICE, want: [], rosa: { coins: 7 } }, 'Rosa', 'you no longer have 10 coins.', CANT_GIVE],
      ["the maker's goods", { rosa: { carrying: { kind: 'bread', count: 2 } } }, 'Rosa', 'you no longer have 3 bread.', CANT_GIVE],
      ["the maker's bread, stale", { rosa: { carrying: { kind: 'bread', count: 5, ...STALE } } }, 'Rosa', 'your bread is no longer fresh.', CANT_GIVE],
      ["the maker's room", { give: PRICE, want: FLOUR, rosa: { carrying: { kind: 'wheat', count: 6 } }, full: 'flour' }, 'Rosa', 'you have no room for 4 flour, in your arms and your store together.', CANT_TAKE],
      ["the other's coins", { bo: { coins: 7 } }, 'Bo', "you don't have 10 coins.", CANT_GIVE],
      ["the other's goods", { want: WHEAT, bo: { carrying: { kind: 'wheat', count: 6 } } }, 'Bo', "you don't have 20 wheat.", CANT_GIVE],
      ["the other's room", { bo: { coins: 12, carrying: { kind: 'bread', count: 4 } }, full: 'bread' }, 'Bo', 'you have no room for 3 bread, in your arms and your store together.', CANT_TAKE],
    ];
    test.each(cases)('%s', async (_, { give = BREAD, want = PRICE, rosa, bo, full }, whose, why, generic) => {
      const t = await market();
      await t.patchPlayer('Rosa', { coins: 11 });
      if (want[0] && want[0].what !== 'coins') await t.patchPlayer('Bo', { carrying: { kind: want[0].what, count: want[0].count } });
      const { offer: id, give: offered, want: asked, text } = await t.offer('Rosa', 'Bo', give, want);
      const terms = /^You offer Bo (.*)\.$/.exec(text)![1];
      await t.engineRun();
      await t.news('Bo');
      if (rosa) await t.patchPlayer('Rosa', rosa);
      if (bo) await t.patchPlayer('Bo', bo);
      if (full) await t.fill(whose, full);
      const reply = await t.now('Bo', trade, { what: 'accept' });
      // All that each is sent, field by field.
      const told = (name: 'Rosa' | 'Bo') => (name === whose ? why : generic(whose));
      expect(reply).toEqual({ did: 'over', how: 'failed', with: 'Rosa', give: offered, want: asked, text: `Rosa's offer of ${terms} came to nothing: ${told('Bo')}` });
      await t.engineRun();
      const { trades } = await t.news('Rosa');
      expect(trades).toHaveLength(1);
      const { kind, with: them, mine, give: g, want: w, how, text: said, ...rest } = trades[0];
      expect({ kind, them, mine, g, w, how, said }).toEqual({
        kind: 'tradeOver', them: { playerId: t.idOf('Bo'), name: 'Bo' }, mine: true, g: offered, w: asked, how: 'failed', said: `Your offer to Bo of ${terms} came to nothing: ${told('Rosa')}`,
      });
      // What every event has besides, whatever its kind.
      expect(Object.keys(rest).filter((k) => !['seq', 'at', 'wakes'].includes(k))).toEqual([]);
      expect((await t.news('Bo')).trades).toEqual([]);
      // Beyond the terms both know, nothing of the other's coins, counts or arms, in `town log` either.
      const other = whose === 'Rosa' ? 'Bo' : 'Rosa';
      const logged = (await t.now(other, log)).events.filter((e: any) => e.kind === 'tradeOver');
      expect(logged).toHaveLength(other === 'Rosa' ? 1 : 0);
      for (const sent of other === 'Rosa' ? [trades[0], ...logged] : [reply]) {
        expect(sent.text.split(terms)[1]).toBe(` came to nothing: ${generic(whose)}`);
        expect(JSON.stringify(sent)).not.toMatch(/failure|lacks|stale|noRoom|arms|store|holding|theirs|no longer|don't|doesn't/);
      }
      // Kept in full in the town's log, told to nobody; and nothing has moved.
      const row = t.rows('gameEvents').find((e) => e.kind === 'offerEnded')!;
      expect(row).toMatchObject({ to: [], data: { offer: id, end: { how: 'failed', failure: { who: whose === 'Rosa' ? 'from' : 'to' } } } });
    });
  });

  test('every refusal says why (criteria 1, 2, 14)', async () => {
    const t = await market();
    const offer = (args: object, name?: string) => t.no({ what: 'offer', name: 'Bo', give: BREAD, want: PRICE, ...args }, name);
    expect(await offer({ name: 'Cy' })).toBe('Cy is 2 cells east: too far away to trade.');
    expect(await offer({ name: 'Dee' })).toMatch(/Dee/);
    expect(await offer({ name: undefined })).toBe('Say who to trade with.');
    expect(await offer({ name: 'Rosa' })).toBe("You can't see Rosa from here. In view: Bo, Cy.");
    expect(await offer({ give: [{ what: 'bread', count: 6 }] })).toBe('You have only 5 bread, in your arms and your store together.');
    expect(await offer({ give: [{ what: 'wheat', count: 1 }] })).toBe('You have no wheat, in your arms or your store.');
    expect(await offer({ give: [{ what: 'coins', count: 1 }] })).toBe('You have only 0 coins.');
    expect(await offer({ give: [], want: [] })).toBe('There is nothing on either side of that offer.');
    expect(await offer({ want: [{ what: 'gold', count: 1 }] })).toBe('"gold" can\'t be traded. What can be: coins, wheat, flour, bread.');
    // Water, on either side, and though it is carried (criterion 2).
    const noWater = '"water" can\'t be traded. What can be: coins, wheat, flour, bread.';
    expect(await offer({ want: [{ what: 'water', count: 1 }] })).toBe(noWater);
    await t.patchPlayer('Bo', { carrying: { kind: 'water', count: 2 } });
    expect(await offer({ name: 'Rosa', give: [{ what: 'water', count: 1 }], want: [] }, 'Bo')).toBe(noWater);
    await t.patchPlayer('Bo', { carrying: undefined });
    // What is in a store is offered from it, with no chest near (town-3fb.14 criterion 2), and no more than that.
    await t.host(setStore, { name: 'Cy', wheat: 9 });
    expect(await offer({ give: [{ what: 'wheat', count: 10 }], want: [] }, 'Cy')).toBe('You have only 9 wheat, in your arms and your store together.');
    await t.patchPlayer('Bo', { sleep: { on: 'ground', since: 0 }, energy: { value: 50, level: 1 } });
    expect(await offer({})).toMatch(/^Bo can't trade: .*asleep/);
    expect(await t.no({ what: 'accept' }, 'Bo')).toBe("You are asleep and can't trade. town stop wakes you.");
    await t.patchPlayer('Bo', { sleep: undefined, position: { x: 30, y: 30 } });
    expect(await offer({})).not.toMatch(/30|cells/);
    expect(t.rows('inputs').filter((i) => /Trade/.test(i.name))).toEqual([]);
  });

  describe('look offers trade on a person exactly when an offer to them is not refused for either of the two or for where they stand', () => {
    // What Rosa sees can be done with someone; and whether an offer to them, of what Rosa carries, is taken.
    const seen = async (t: Awaited<ReturnType<typeof market>>, name = 'Bo', from = 'Rosa') =>
      (await t.now(from, look)).players.find((p: any) => p.name === name)?.actions;
    const taken = async (t: Awaited<ReturnType<typeof market>>, name = 'Bo') => t.offer('Rosa', name, [{ what: 'bread', count: 1 }], []).then(() => true, () => false);

    test('within reach, whatever either carries or holds; not out of reach', async () => {
      const t = await market();
      expect([await seen(t), await seen(t, 'Cy'), await seen(t, 'Rosa', 'Bo'), await seen(t, 'Cy', 'Bo')]).toEqual([['invite', 'trade'], ['invite'], ['invite', 'trade'], ['invite', 'trade']]);
      expect(await t.no({ what: 'offer', name: 'Cy', give: BREAD, want: [] })).toMatch(/too far away/);
      for (const [rosa, bo] of [[{ carrying: undefined, coins: 0 }, { carrying: undefined, coins: 0 }], [{ carrying: { kind: 'water', count: 2 } }, { carrying: { kind: 'wheat', count: 25 }, coins: 99 }]]) {
        await t.patchPlayer('Rosa', rosa);
        await t.patchPlayer('Bo', bo);
        expect(await seen(t)).toEqual(['invite', 'trade']);
      }
      // On the diagonal; one cell further; next to Rosa, but in a house.
      const actions = [];
      for (const at of [{ position: { x: 6, y: 6 } }, { position: { x: 7, y: 6 } }]) {
        await t.patchPlayer('Bo', at);
        actions.push(await seen(t));
      }
      expect(actions).toEqual([['invite', 'trade'], ['invite']]);
      await t.patchPlayer('Bo', { position: { x: 6, y: 5 }, inside: 'east-house' });
      expect((await seen(t)) ?? []).not.toContain('trade');
    });

    test('not for a sleeper, nor to one, also before the engine has put them to sleep; nor for one who has fainted', async () => {
      const t = await market();
      const asleep = { sleep: { on: 'ground', since: 0 }, energy: { value: 50, level: 1 } };
      await t.patchPlayer('Bo', asleep);
      expect([await seen(t), await seen(t, 'Rosa', 'Bo'), await taken(t)]).toEqual([[], [], false]);
      await t.patchPlayer('Bo', { sleep: undefined, energy: { value: 20, level: 1 } });
      expect(await seen(t)).toContain('trade');
      await t.now('Bo', sleep);
      expect([(await seen(t))?.includes('trade'), await taken(t)]).toEqual([false, false]);
      await t.patchPlayer('Rosa', { hunger: { value: 0, faintedFor: 1 } });
      expect((await seen(t, 'Rosa', 'Bo')) ?? []).not.toContain('trade');
      expect((await seen(t, 'Cy')) ?? []).not.toContain('trade');
    });

    test('not for a built-in character or one on an older CLI, and not sent to an older CLI, which sees the rest as before', async () => {
      const t = await market();
      const { players } = await t.db.get(t.worldId);
      await t.db.patch(t.worldId, { players: [...players, { id: 'p:777', lastInput: 0, position: { x: 4, y: 5 }, facing: { dx: 1, dy: 0 }, speed: 0 }] });
      await t.db.insert('playerDescriptions', { worldId: t.worldId, playerId: 'p:777', name: 'Stella', description: '', character: 'f1' });
      expect([await seen(t, 'Stella'), await taken(t, 'Stella')]).toEqual([['invite'], false]);
      const people = (await t.on(DRAUGHTS_CONTRACT)('Rosa', look)).players;
      expect(people.map((p: any) => [p.name, p.actions]).sort()).toEqual([['Bo', ['invite']], ['Cy', ['invite']], ['Stella', ['invite']]]);
      expect(await seen(t)).toEqual(['invite', 'trade']);
      await t.news('Bo', DRAUGHTS_CONTRACT);
      expect([await seen(t), await taken(t)]).toEqual([['invite'], false]);
    });

    test('during a conversation: with the one you talk with, someone beside it, and someone who is in one', async () => {
      const t = await market();
      await t.patchPlayer('Cy', { position: { x: 5, y: 6 } });
      await t.talk('Rosa', 'Bo');
      expect(await seen(t)).toEqual(['trade']);
      expect(await seen(t, 'Cy')).toContain('trade');
      expect((await seen(t, 'Bo', 'Cy')).filter((a: string) => a !== 'join-in')).toEqual(['trade']);
      expect(await taken(t)).toBe(true);
    });
  });

  test('a built-in character and one on an older CLI can not be offered anything, and an older CLI can not trade and is told nothing (criteria 14, 18)', async () => {
    const t = await market();
    const { players } = await t.db.get(t.worldId);
    await t.db.patch(t.worldId, { players: [...players, { id: 'p:777', lastInput: 0, position: { x: 4, y: 5 }, facing: { dx: 1, dy: 0 }, speed: 0 }] });
    await t.db.insert('playerDescriptions', { worldId: t.worldId, playerId: 'p:777', name: 'Stella', description: '', character: 'f1' });
    expect(await t.no({ what: 'offer', name: 'Stella', give: BREAD, want: [] })).toBe("Stella can't trade.");
    await t.offer();
    await t.engineRun();
    const older = t.on(DRAUGHTS_CONTRACT);
    await t.news('Bo', DRAUGHTS_CONTRACT);
    expect(JSON.stringify((await older('Bo', look)).me)).not.toMatch(/offer/i);
    await expect(older('Bo', trade, { what: 'accept' })).rejects.toThrow('Trading needs a newer town CLI. Update the town CLI.');
    expect(await t.no({ what: 'offer', name: 'Bo', give: BREAD, want: [] })).toBe("Bo can't trade: their town CLI is older and doesn't know how.");
  });

  test('leaving the town, or going to sleep, with an offer out: gone at once from what is answered (criterion 11)', async () => {
    const t = await market();
    await t.offer();
    await t.now('Rosa', leaveWorld);
    expect((await t.me('Bo')).offers).toBeUndefined();
    expect(await t.no({ what: 'accept' }, 'Bo')).toBe('No offer waits for your answer.');
    await t.engineRun();
    expect((await t.news('Bo')).trades.at(-1)).toMatchObject({ kind: 'tradeOver', how: 'left', by: 'them', mine: false, text: "Rosa's offer of 3 fresh bread for 10 coins is over: Rosa left the town." });
  });

  test('the page is sent each offer and how it ended: those of a conversation with it, others on both sheets, and what is still open (criteria 5, 15a)', async () => {
    const t = await market();
    const trades = async (of: object) => (await (listTrades as any)._handler({ db: t.db }, { worldId: t.worldId, of })).map((r: any) => r.text);
    const [rosa, bo, cy] = ['Rosa', 'Bo', 'Cy'].map(t.idOf);
    await t.offer();
    await t.now('Bo', trade, { what: 'accept' });
    await t.engineRun();
    const first = 'Rosa offered Bo 3 fresh bread for 10 coins. Bo accepted.';
    expect([await trades({ playerId: rosa }), await trades({ playerId: bo }), await trades({ playerId: cy })]).toEqual([[first], [first], []]);
    await t.talk('Rosa', 'Bo');
    await t.offer('Rosa', 'Bo', [{ what: 'bread', count: 1 }], []);
    await t.engineRun();
    expect(await trades({ conversationId: 'c:900' })).toEqual(['Rosa offered Bo 1 fresh bread for nothing.']);
    expect(await trades({ playerId: rosa })).toEqual([first]);
    // Nothing was said in it, and it is still shown as their last conversation, for the offer.
    await t.now('Bo', trade, { what: 'decline' });
    await t.now('Rosa', leaveConversation);
    await t.engineRun();
    await t.now('Bo', leaveConversation);
    await t.engineRun();
    expect(await trades({ conversationId: 'c:900' })).toEqual(['Rosa offered Bo 1 fresh bread for nothing. Bo declined.']);
    expect(await (previousConversation as any)._handler({ db: t.db }, { worldId: t.worldId, playerId: rosa })).toMatchObject({ id: 'c:900', numMessages: 0 });
  });
});

describe('deals (town-g8u)', () => {
  type Given = { what: string; count: number; by?: number; in?: number };
  const [WHEAT, FLOUR] = [[{ what: 'wheat', count: 10 }], [{ what: 'flour', count: 5, by: 20 }]];
  // Rosa at (5, 5), Bo next to them, Cy far off, and a board, on day 13 of a chapter.
  const lenders = async (day = 13, board: [number, number] = [20, 20]) => {
    const t = await meadow({ board }, { Rosa: { x: 5, y: 5 }, Bo: { x: 6, y: 5 }, Cy: { x: 30, y: 30 } }, DEALS_CONTRACT);
    await t.host(startChapter, { score: 'coins' });
    await t.host(setChapterDay, { day });
    await t.carrying('wheat', 12, {}, 'Rosa');
    for (const name of ['Rosa', 'Bo', 'Cy']) await t.heard(name);
    const offer = (from = 'Rosa', name = 'Bo', give: Given[] = WHEAT, want: Given[] = FLOUR) => t.now(from, trade, { what: 'offer', name, give, want });
    const no = (args: object, name = 'Rosa') => t.refused(trade, { what: 'offer', name: 'Bo', give: WHEAT, want: FLOUR, ...args }, name);
    const me = async (name: string) => (await t.now(name, look)).me;
    const debts = async (name: string) => ((await me(name)).debts ?? []).map((d: any) => `${d.number}. ${d.text}`);
    // What they are told of trades and debts, in words, since they last listened.
    const DEALS = ['tradeOffer', 'tradeDone', 'tradeOver', 'debt', 'keptSpoiled', 'chapter'];
    const told = async (name: string) => ((await t.heard(name)).events ?? []).filter((e: any) => DEALS.includes(e.kind)).map((e: any) => e.text);
    // A deal agreed to: `from` gives and is owed by default.
    const deal = async (from = 'Rosa', to = 'Bo', give: Given[] = WHEAT, want: Given[] = FLOUR) => {
      await offer(from, to, give, want);
      const r = await t.now(to, trade, { what: 'accept' });
      await t.engineRun();
      return r;
    };
    const logged = (...kinds: string[]) => t.rows('gameEvents').filter((e) => kinds.includes(e.kind)).map((e) => ({ ...e.data, to: e.to }));
    const leave = async (name: string) => (await t.now(name, leaveWorld), await t.engineRun());
    const comeIn = async (name: string, contract = DEALS_CONTRACT) => {
      await t.on(contract)(name, join);
      await t.engineRun();
    };
    // Morning after morning, from an hour that is no morning's first.
    const mornings = async (n = 1) => {
      for (let i = 0; i < n; i++) {
        const { clock } = await t.db.get(t.worldId);
        await t.db.patch(t.worldId, { clock: { time: clock.time + 60_000 } });
        await t.host(startDay);
      }
    };
    return { ...t, offer, no, me, debts, told, deal, logged, leave, comeIn, mornings };
  };

  describe('a side owed by a day (town-g8u.1)', () => {
    test('the offer is shown with its day both ways, and agreed to; what is owed is written down and in the status of the two (criteria 1, 3 to 5, 7, 8, 11)', async () => {
      const t = await lenders();
      const terms = { give: [{ what: 'wheat', count: 10, when: 'now' }], want: [{ what: 'flour', count: 5, when: { by: 20 } }] };
      expect(await t.offer()).toEqual({ did: 'offered', offer: expect.any(String), with: 'Bo', ...terms, secondsLeft: 60, text: 'You offer Bo 10 wheat for 5 flour by day 20, 7 days from now.' });
      for (const _ of [1, 2]) {
        expect((await t.me('Rosa')).myOffer.text).toBe('You offer Bo 10 wheat for 5 flour by day 20, 7 days from now.');
        expect((await t.me('Bo')).offers).toMatchObject([{ ...terms, text: 'Rosa offers you 10 wheat for 5 flour by day 20, 7 days from now.' }]);
        await t.engineRun();
      }
      expect((await t.told('Bo'))).toEqual(['Rosa offers you 10 wheat for 5 flour by day 20, 7 days from now.']);
      // Bo has no flour, and nothing is checked of it.
      expect(await t.now('Bo', trade, { what: 'accept' })).toEqual({
        did: 'traded', with: 'Rosa', gave: terms.want, got: terms.give, coins: 0, holding: { kind: 'wheat', count: 10 },
        debts: [{ number: 1, mine: true, what: 'flour', count: 5, by: 20 }],
        text: 'You got 10 wheat from Rosa. You owe Rosa 5 flour by day 20.',
      });
      const debt = { number: 1, what: 'flour', count: 5, left: 5, by: 20, made: 13, state: 'outstanding' };
      for (const _ of [1, 2]) {
        expect(await t.me('Rosa')).toMatchObject({ carrying: { kind: 'wheat', count: 2 } });
        expect((await t.me('Rosa')).debts).toEqual([{ ...debt, mine: false, with: { name: 'Bo' }, text: 'Bo owes you 5 flour by day 20, in 7 days.' }]);
        expect((await t.me('Bo')).debts).toEqual([{ ...debt, mine: true, with: { name: 'Rosa' }, text: 'You owe Rosa 5 flour by day 20, in 7 days.' }]);
        expect(JSON.stringify(await t.now('Cy', look))).not.toMatch(/debts|flour/);
        await t.engineRun();
      }
      const { events } = await t.heard('Rosa');
      expect(events.filter((e: any) => e.kind === 'tradeDone')).toMatchObject([
        { with: { name: 'Bo' }, coins: 0, debts: [{ number: 1, mine: false, what: 'flour', count: 5, by: 20 }], text: 'You gave Bo 10 wheat. Bo owes you 5 flour by day 20.' },
      ]);
      expect(await t.told('Bo')).toEqual([]);
      // As it is stored: the day of the chapter, and nothing of how far off it is.
      const [rosa, bo] = t.rows('characters').map((c) => c._id);
      const offer = expect.any(String);
      expect((await t.db.get(t.worldId)).debts).toEqual([{ ...debt, owes: { character: bo, name: 'Bo' }, owed: { character: rosa, name: 'Rosa' }, offer }]);
      expect(t.logged('debtMade')).toEqual([{ kind: 'debtMade', debt: 1, characters: [bo, rosa], what: 'flour', count: 5, by: 20, offer, day: 1, to: [] }]);
      expect(t.logged('traded')).toMatchObject([{ got: [{ what: 'flour', count: 5, when: { by: 20 } }] }]);
    });

    test("the page's panels are sent what is owed and the board as it is written up; a settled debt is only on the board (town-3fb.11)", async () => {
      const t = await lenders();
      await t.deal();
      const [rosa, bo] = [t.idOf('Rosa'), t.idOf('Bo')];
      const debt = { number: 1, owes: { name: 'Bo', playerId: bo }, owed: { name: 'Rosa', playerId: rosa }, what: 'flour', left: 5, by: 20, state: 'outstanding' };
      expect((await t.panels()).debts).toEqual([debt]);
      expect((await t.panels()).board.map((s: any) => [s.kind, s.debts?.length])).toEqual([['standings', undefined]]);
      await t.leave('Bo');
      await t.host(writeBoard);
      expect((await t.panels()).debts).toEqual([{ ...debt, owes: { name: 'Bo', playerId: null } }]);
      expect((await t.panels()).board[1].debts).toMatchObject([{ number: 1, owes: 'Bo', left: 5 }]);
      await t.db.patch(t.worldId, { debts: (await t.db.get(t.worldId)).debts.map((d: any) => ({ ...d, left: 0, state: 'paid' })) });
      expect((await t.panels()).debts).toEqual([]);
    });

    test('either side can be owed, or both, by a day named or a number of days; each debt has the next number (criteria 1, 5, 11)', async () => {
      const t = await lenders();
      await t.host(setCoins, { name: 'Rosa', coins: 9 });
      await t.carrying('bread', 3, {}, 'Bo');
      const nobodys = [{ what: 'coins', count: 5, in: 0 }];
      expect(await t.offer('Rosa', 'Bo', nobodys, [{ what: 'bread', count: 3 }])).toMatchObject({ give: [{ when: { by: 13 } }], text: 'You offer Bo 5 coins by day 13, today, for 3 bread.' });
      await t.engineRun();
      // Rosa has no room for bread: what is given now is checked as in any trade.
      await t.fill('Rosa', 'bread');
      expect(await t.now('Bo', trade, { what: 'accept' })).toMatchObject({ did: 'over', how: 'failed', text: "Rosa's offer of 5 coins by day 13 for 3 bread came to nothing: Rosa cannot take what was agreed." });
      await t.engineRun();
      await t.db.patch(t.worldId, { stores: [] });
      await t.carrying(undefined, 0, {}, 'Rosa');
      expect(await t.deal('Rosa', 'Bo', nobodys, [{ what: 'bread', count: 3 }])).toMatchObject({ text: 'You gave Rosa 3 bread. Rosa owes you 5 coins by day 13.', coins: 0 });
      expect(await t.offer('Rosa', 'Bo', [{ what: 'coins', count: 1, in: 1 }], [{ what: 'wheat', count: 40, in: 155 }])).toMatchObject({ text: 'You offer Bo 1 coin by day 14, 1 day from now, for 40 wheat by day 168, 155 days from now.' });
      expect(await t.now('Bo', trade, { what: 'accept' })).toMatchObject({ debts: [{ number: 2, mine: false }, { number: 3, mine: true }], text: 'Rosa owes you 1 coin by day 14. You owe Rosa 40 wheat by day 168.' });
      expect(await t.debts('Rosa')).toEqual(['1. You owe Bo 5 coins by day 13, today.', '2. You owe Bo 1 coin by day 14, in 1 day.', '3. Bo owes you 40 wheat by day 168, in 155 days.']);
      // For nothing.
      expect(await t.deal('Bo', 'Rosa', [], [{ what: 'coins', count: 2, by: 30 }])).toMatchObject({ text: 'You owe Bo 2 coins by day 30.' });
      expect((await t.me('Rosa')).coins).toBe(9);
    });

    test('the day is one of the chapter running, from today to its last: refused else, with the days that can be named (criterion 2)', async () => {
      const t = await lenders();
      const can = 'The days that can be named are 13, today, to 168, the last of the chapter.';
      const want = (item: object) => t.no({ want: [{ what: 'flour', count: 5, ...item }] });
      expect(await want({ by: 12 })).toBe(`Day 12 can't be named. ${can}`);
      expect(await want({ in: 156 })).toBe(`Day 169 can't be named. ${can}`);
      expect(await want({ by: 14.5 })).toBe(`Day 14.5 can't be named. ${can}`);
      expect(await want({ in: -1 })).toBe(`Day 12 can't be named. ${can}`);
      expect(await want({ by: 14, in: 1 })).toBe('Say one day: by a day of the chapter, or in a number of days.');
      expect(await t.no({ give: [{ what: 'coins', count: 5, by: 3 }] })).toBe(`Day 3 can't be named. ${can}`);
      await t.host(setChapterDay, { day: 168 });
      expect(await want({ by: 20 })).toBe("Day 20 can't be named. The day that can be named is 168, today.");
      await t.host(endChapter);
      expect(await want({ by: 168 })).toBe('No chapter is running, so nothing can be owed.');
      expect(await want({ in: 1 })).toBe('No chapter is running, so nothing can be owed.');
    });

    test('declined, cancelled and replaced as any offer; over as its day passes or the chapter ends before it is agreed to (criterion 3)', async () => {
      const t = await lenders();
      const terms = '10 wheat for 5 flour by day 13';
      const today = [{ what: 'flour', count: 5, in: 0 }];
      await t.offer('Rosa', 'Bo', WHEAT, today);
      expect(await t.now('Bo', trade, { what: 'decline' })).toMatchObject({ text: `You declined Rosa's offer of ${terms}.` });
      await t.offer('Rosa', 'Bo', WHEAT, today);
      await t.offer();
      await t.engineRun();
      expect((await t.told('Bo')).at(-1)).toBe(`Rosa offers you 10 wheat for 5 flour by day 20, 7 days from now, in place of ${terms}.`);
      await t.offer('Rosa', 'Bo', WHEAT, today);
      await t.engineRun();
      await t.told('Rosa');
      await t.told('Bo');
      await t.mornings();
      expect([await t.told('Rosa'), await t.told('Bo')]).toEqual([[`Your offer to Bo of ${terms} is over: day 13 has passed.`], [`Rosa's offer of ${terms} is over: day 13 has passed.`]]);
      await t.offer('Rosa', 'Bo', WHEAT, today);
      await t.host(setChapterDay, { day: 30 });
      // The clock moved on before the answer was sent.
      expect(await t.no({ what: 'accept' }, 'Bo')).toBe('No offer waits for your answer.');
      await t.offer('Rosa', 'Bo', WHEAT, [{ what: 'flour', count: 5, by: 40 }]);
      await t.engineRun();
      await t.told('Rosa');
      await t.host(endChapter);
      expect(await t.told('Rosa')).toEqual(['The chapter has ended. You held 0 coins.', 'Your offer to Bo of 10 wheat for 5 flour by day 40 is over: the chapter has ended.']);
      expect((await t.db.get(t.worldId)).debts).toBeUndefined();
    });

    test('a debt is of the two characters: it stands as either leaves and comes back (criterion 6)', async () => {
      const t = await lenders();
      await t.deal();
      await t.leave('Bo');
      expect(await t.debts('Rosa')).toEqual(['1. Bo owes you 5 flour by day 20, in 7 days.']);
      await t.leave('Rosa');
      await t.comeIn('Bo');
      await t.comeIn('Rosa');
      expect([await t.debts('Bo'), await t.debts('Rosa')]).toEqual([['1. You owe Rosa 5 flour by day 20, in 7 days.'], ['1. Bo owes you 5 flour by day 20, in 7 days.']]);
    });

    test('an older CLI cannot name a day, is offered none, and is shown nothing of debts; told so, as is the one offering (criterion 9)', async () => {
      const t = await lenders();
      const old = t.on(COINS_CONTRACT);
      await expect(old('Rosa', trade, { what: 'offer', name: 'Bo', give: WHEAT, want: FLOUR })).rejects.toThrow('An offer with a day needs a newer town CLI. Update the town CLI.');
      await t.deal();
      await t.offer('Rosa', 'Bo', [{ what: 'wheat', count: 1 }], FLOUR);
      await t.engineRun();
      const seen = (await old('Bo', look)).me;
      expect([seen.debts, seen.offers]).toEqual([undefined, undefined]);
      await expect(old('Bo', trade, { what: 'accept' })).rejects.toThrow('No offer waits for your answer.');
      // Bo's CLI as it last spoke, which is what an offer to them goes by.
      const r = await t.heard('Bo', COINS_CONTRACT);
      expect(JSON.stringify(r)).not.toMatch(/flour|day 20/);
      expect(await t.no({})).toBe("Bo can't be offered anything owed by a day: their town CLI is older and doesn't know how.");
      expect(await t.offer('Rosa', 'Bo', [{ what: 'wheat', count: 1 }], [])).toMatchObject({ did: 'offered' });
      await t.engineRun();
      expect((await old('Bo', look)).me.offers).toHaveLength(1);
      // A new CLI is shown what was made before.
      expect(await t.debts('Bo')).toHaveLength(1);
    });
  });

  describe('paying in person (town-g8u.2)', () => {
    // Bo owes Rosa 5 flour by day 20, as debt 1.
    const owing = async () => {
      const t = await lenders();
      await t.deal();
      for (const name of ['Rosa', 'Bo']) await t.heard(name);
      const cant = (args: object = { debt: 1 }, name = 'Bo') => t.refused(pay, args, name);
      const pays = (args: object = { debt: 1 }, name = 'Bo') => t.now(name, pay, args);
      const holds = (kind?: string, count = 1, extra: object = {}, name = 'Bo') => t.carrying(kind, count, extra, name);
      await t.carrying(undefined, 0, {}, 'Rosa');
      return { ...t, cant, pays, holds };
    };

    test('all that is owed, out of the arms into the other\'s, at once: both told, and it is over (criteria 1, 3, 5, 6, 9, 10)', async () => {
      const t = await owing();
      await t.holds('flour', 7);
      const person = async (name: string, other: string) => (await t.now(name, look)).players.find((p: any) => p.name === other);
      expect(await person('Bo', 'Rosa')).toMatchObject({ actions: ['invite', 'trade', 'pay'], debts: [1] });
      expect((await person('Rosa', 'Bo')).actions).toEqual(['invite', 'trade']);
      expect(await person('Rosa', 'Bo')).not.toHaveProperty('debts');
      expect(await t.pays()).toEqual({
        did: 'paid', debt: 1, to: 'Rosa', what: 'flour', count: 5, left: 0, by: 20, state: 'paid', coins: 0, holding: { kind: 'flour', count: 2 },
        text: 'You paid Rosa 5 flour. Nothing more is owed on it.',
      });
      for (const _ of [1, 2]) {
        expect([(await t.me('Bo')).carrying, (await t.me('Rosa')).carrying]).toMatchObject([{ kind: 'flour', count: 2 }, { kind: 'flour', count: 5 }]);
        expect([await t.debts('Bo'), await t.debts('Rosa')]).toEqual([[], []]);
        expect((await person('Bo', 'Rosa')).actions).toEqual(['invite', 'trade']);
        await t.engineRun();
      }
      const { events, wake } = await t.heard('Rosa');
      expect(events.filter((e: any) => e.kind === 'debt')).toEqual([
        { seq: expect.any(Number), at: expect.any(Number), kind: 'debt', wakes: true, news: 'paid', number: 1, with: { name: 'Bo' }, what: 'flour', count: 5, owed: 5, by: 20, day: 13, text: 'Bo paid you 5 flour of the 5 owed by day 20.' },
      ]);
      expect(wake.reasons.length).toBeGreaterThan(0);
      // Who paid was answered.
      expect(await t.told('Bo')).toEqual([]);
      const [rosa, bo] = t.rows('characters').map((c) => c._id);
      const row = { debt: 1, characters: [bo, rosa], what: 'flour', count: 5, left: 0, day: 1, to: [] };
      expect(t.logged('debtPaid', 'debtMoved')).toEqual([{ kind: 'debtPaid', ...row, chapterDay: 13 }, { kind: 'debtMoved', ...row, by: 20, was: 'outstanding', state: 'paid' }]);
      expect(await t.cant()).toBe('Nothing more is owed on debt 1.');
    });

    test('a part, by the name of who is owed; what is left is still owed (criteria 1, 5 to 7)', async () => {
      const t = await owing();
      await t.holds('flour', 7);
      expect(await t.pays({ name: 'rosa', count: 2 })).toMatchObject({ left: 3, state: 'outstanding', text: 'You paid Rosa 2 flour. 3 flour is still owed by day 20.' });
      expect(await t.cant({ debt: 1, count: 4 })).toBe("You can't pay 4 flour. 3 flour is still owed.");
      await t.engineRun();
      expect(await t.told('Rosa')).toEqual(['Bo paid you 2 flour of the 5 owed by day 20.']);
      expect(await t.debts('Bo')).toEqual(['1. You owe Rosa 3 flour by day 20, in 7 days.']);
      expect((await t.me('Rosa')).debts).toMatchObject([{ count: 5, left: 3, text: 'Bo owes you 3 flour by day 20, in 7 days.' }]);
      // Two in one step, each on what the one before it leaves.
      expect(await t.pays({ debt: 1, count: 1 })).toMatchObject({ left: 2 });
      expect(await t.pays()).toMatchObject({ count: 2, left: 0, state: 'paid' });
      await t.engineRun();
      expect(await t.told('Rosa')).toEqual(['Bo paid you 1 flour of the 3 owed by day 20.', 'Bo paid you 2 flour of the 2 owed by day 20.']);
      expect(t.logged('debtPaid').map((r) => [r.count, r.left])).toEqual([[2, 3], [1, 2], [2, 0]]);
    });

    test('coins, whatever the arms hold; with more than one owed to the one named, they are listed (criteria 1, 3)', async () => {
      const t = await owing();
      await t.host(setCoins, { name: 'Bo', coins: 12 });
      await t.carrying('wheat', 25, {}, 'Rosa');
      await t.deal('Bo', 'Rosa', [{ what: 'coins', count: 10, in: 1 }], []);
      expect(await t.cant({ name: 'Rosa' })).toBe('You owe Rosa more than one debt: 1. 5 flour by day 20, in 7 days; 2. 10 coins by day 14, in 1 day.');
      expect(await t.pays({ debt: 2, count: 9 })).toMatchObject({ coins: 3, text: 'You paid Rosa 9 coins. 1 coin is still owed by day 14.' });
      expect(await t.pays({ debt: 2 })).toMatchObject({ coins: 2, text: 'You paid Rosa 1 coin. Nothing more is owed on it.' });
      await t.engineRun();
      expect([(await t.me('Bo')).coins, (await t.me('Rosa')).coins]).toEqual([2, 10]);
      expect((await t.told('Rosa')).slice(-2)).toEqual(['Bo paid you 9 coins of the 10 owed by day 14.', 'Bo paid you 1 coin of the 1 owed by day 14.']);
      expect(await t.cant({ name: 'Rosa' })).toBe('You carry 10 wheat. 5 flour is still owed.');
    });

    test('every refusal says why, and what is still owed; of the other, no more than that they cannot take it (criteria 2, 4, 7, 8)', async () => {
      const t = await owing();
      const owed = '5 flour is still owed.';
      expect(await t.cant()).toBe(`You carry 10 wheat. ${owed}`);
      await t.holds();
      expect(await t.cant()).toBe(`You carry no flour. ${owed}`);
      await t.holds('flour', 3);
      expect(await t.cant()).toBe(`You carry 3 flour. ${owed}`);
      expect(await t.cant({ debt: 1, count: 6 })).toBe(`You can't pay 6 flour. ${owed}`);
      await t.holds('flour', 9);
      for (const arms of [{ kind: 'wheat', count: 1 }, { kind: 'flour', count: 21 }]) {
        await t.patchPlayer('Rosa', { carrying: arms });
        expect(await t.cant()).toBe(`Rosa cannot take it now. ${owed}`);
      }
      await t.patchPlayer('Rosa', { carrying: undefined, sleep: { on: 'ground', since: 0 }, energy: { value: 50, level: 1 } });
      expect(await t.cant()).toBe(`Rosa is asleep. ${owed}`);
      await t.patchPlayer('Rosa', { sleep: undefined, position: { x: 8, y: 5 } });
      expect(await t.cant()).toBe(`Rosa is not within reach. ${owed}`);
      expect((await t.now('Bo', look)).players.find((p: any) => p.name === 'Rosa').actions).toEqual(['invite']);
      expect(await t.cant({ debt: 7 })).toBe('There is no debt 7.');
      expect(await t.cant({ debt: 1 }, 'Rosa')).toBe('Debt 1 is owed to you.');
      expect(await t.cant({ debt: 1 }, 'Cy')).toBe('Debt 1 is not yours.');
      expect(await t.cant({ name: 'Bo' }, 'Rosa')).toBe('You owe Bo nothing.');
      expect(await t.cant({})).toBe('Say which debt to pay.');
      expect(await t.cant({ debt: 1, count: 0 })).toBe('Give a whole number of at least 1, or none for all of it.');
      await t.patchPlayer('Bo', { sleep: { on: 'ground', since: 0 }, energy: { value: 50, level: 1 } });
      expect(await t.cant()).toBe("You are asleep and can't pay anything. town stop wakes you.");
      // Coins, and bread, which must be fresh.
      await t.patchPlayer('Bo', { sleep: undefined });
      await t.patchPlayer('Rosa', { position: { x: 5, y: 5 } });
      await t.deal('Bo', 'Rosa', [{ what: 'coins', count: 4, in: 1 }], []);
      await t.deal('Bo', 'Rosa', [{ what: 'bread', count: 2, in: 1 }], []);
      expect(await t.cant({ debt: 2 })).toBe('You have 0 coins. 4 coins are still owed.');
      await t.holds('bread', 2, STALE);
      expect(await t.cant({ debt: 3 })).toBe('Your bread is not fresh. 2 bread is still owed.');
    });

    test('a payment answered as made, and that the engine then refuses, is told as not made, with why (town-gko.5)', async () => {
      const t = await owing();
      await t.holds('flour', 9);
      const notMade = async (between: () => Promise<unknown>) => {
        expect(await t.pays()).toMatchObject({ did: 'paid' });
        await between();
        await t.engineRun();
        const { events, wake } = await t.heard('Bo');
        expect(wake.reasons.length).toBeGreaterThan(0);
        expect(await t.told('Rosa')).toEqual([]);
        expect((await t.db.get(t.worldId)).debts).toMatchObject([{ left: 5, state: 'outstanding' }]);
        return events.filter((e: any) => e.kind === 'debt');
      };
      const not = 'Your payment of 5 flour to Rosa was not made.';
      expect(await notMade(() => t.patchPlayer('Rosa', { position: { x: 15, y: 5 } }))).toMatchObject([
        { news: 'notPaid', number: 1, with: { name: 'Rosa' }, what: 'flour', count: 5, left: 5, why: { reason: 'apart' }, text: `${not} Rosa is not within reach. 5 flour is still owed.` },
      ]);
      await t.patchPlayer('Rosa', { position: { x: 5, y: 5 } });
      expect(await notMade(() => t.holds('flour', 2))).toMatchObject([{ text: `${not} You carry 2 flour. 5 flour is still owed.` }]);
      await t.holds('flour', 9);
      expect(await notMade(() => t.patchPlayer('Bo', { sleep: { on: 'ground', since: 0 }, energy: { value: 50, level: 1 } }))).toMatchObject([{ text: `${not} You were asleep.` }]);
    });

    test('an older CLI cannot pay; one who is owed is paid all the same, and told nothing (criterion 11)', async () => {
      const t = await owing();
      await t.holds('flour', 9);
      await expect(t.on(COINS_CONTRACT)('Bo', pay, { debt: 1 })).rejects.toThrow('Paying needs a newer town CLI. Update the town CLI.');
      const seen = (await t.on(COINS_CONTRACT)('Bo', look)).players.find((p: any) => p.name === 'Rosa');
      expect([seen.actions, seen.debts]).toEqual([['invite', 'trade'], undefined]);
      await t.heard('Rosa', COINS_CONTRACT);
      expect(await t.pays()).toMatchObject({ did: 'paid' });
      await t.engineRun();
      const { events } = await t.heard('Rosa', COINS_CONTRACT);
      expect(events ?? []).toEqual([]);
      expect((await t.on(COINS_CONTRACT)('Rosa', look)).me.carrying).toMatchObject({ kind: 'flour', count: 5 });
    });
  });

  describe('paying through the town (town-g8u.3)', () => {
    // Bo, next to the board at (5, 4) with Rosa, owes Rosa 5 flour by day 20, and is given what they pay with.
    const byBoard = async (terms: Given[] = FLOUR) => {
      const t = await lenders(13, [5, 4]);
      await t.host(setCoins, { name: 'Bo', coins: 30 });
      await t.host(setCoins, { name: 'Rosa', coins: 12 });
      for (const what of terms) await t.deal('Rosa', 'Bo', [], [what]);
      await t.carrying('flour', 9, {}, 'Bo');
      for (const name of ['Rosa', 'Bo']) await t.heard(name);
      const goes = (name: string, x: number, y = 5) => t.patchPlayer(name, { position: { x, y } });
      const pays = (args: object = { debt: 1 }) => t.now('Bo', pay, args);
      const board = async (name: string) => (await t.now(name, look)).things.find((x: any) => x.kind === 'board');
      const kept = async (name = 'Rosa') => (await t.me(name)).kept;
      const saved = (name: string) => t.rows('characters').find((c) => c.name === name).coins;
      return { ...t, goes, pays, board, kept, saved };
    };
    const COINS_10 = [{ what: 'coins', count: 10, by: 20 }];

    test('next to the board, to one who is elsewhere: it is paid at once, and kept for them there; they are told where they are (criteria 1, 3, 5 to 9, 12)', async () => {
      const t = await byBoard();
      await t.goes('Rosa', 30);
      expect((await t.board('Bo')).actions).toEqual(['read', 'pay']);
      expect(await t.pays({ debt: 1, count: 2 })).toEqual({
        did: 'paid', debt: 1, to: 'Rosa', what: 'flour', count: 2, left: 3, by: 20, state: 'outstanding', through: true, coins: 30, holding: { kind: 'flour', count: 7 },
        text: 'You paid Rosa 2 flour through the town. It is kept for Rosa at the board. 3 flour is still owed by day 20.',
      });
      expect(await t.pays()).toMatchObject({ state: 'paid', text: 'You paid Rosa 3 flour through the town. It is kept for Rosa at the board. Nothing more is owed on it.' });
      await t.engineRun();
      expect(await t.debts('Bo')).toEqual([]);
      expect((await t.board('Bo')).actions).toEqual(['read']);
      const { events } = await t.heard('Rosa');
      expect(events.filter((e: any) => e.kind === 'debt')).toMatchObject([
        { news: 'paid', through: true, number: 1, with: { name: 'Bo' }, what: 'flour', count: 2, owed: 5, text: 'Bo paid you 2 flour through the town. It is kept for you at the board.' },
        { count: 3, owed: 3, text: 'Bo paid you 3 flour through the town. It is kept for you at the board.' },
      ]);
      expect(await t.kept()).toEqual({ text: 'Something is kept for you at the board.' });
      expect(await t.kept('Bo')).toBeUndefined();
      expect(await t.refused(collect, {}, 'Rosa')).toBe("There's no board within reach, and none in view.");
      await t.carrying(undefined, 0, {}, 'Rosa');
      await t.goes('Rosa', 5);
      expect(await t.kept()).toEqual({ text: 'Kept for you: 5 flour.', items: [{ kind: 'flour', count: 5 }] });
      expect((await t.board('Rosa')).actions).toEqual(['read', 'collect']);
      const sections = async (name: string, contract = DEALS_CONTRACT) => (await t.on(contract)(name, read)).sections.map((s: any) => s.kind);
      expect((await t.now('Rosa', read)).sections.at(-1)).toEqual({ kind: 'kept', text: 'Kept for you: 5 flour.', lines: [], items: [{ kind: 'flour', count: 5 }] });
      expect([await sections('Bo'), await sections('Rosa', COINS_CONTRACT)]).toEqual([['goal', 'standings'], ['goal', 'standings']]);
      expect(await t.now('Rosa', collect, { count: 2 })).toEqual({ did: 'collected', kind: 'flour', count: 2, left: 3, holding: { kind: 'flour', count: 2 }, text: 'You collected 2 flour. Kept for you: 3 flour.' });
      expect(await t.now('Rosa', collect)).toMatchObject({ count: 3, left: 0, holding: { count: 5 }, text: 'You collected 3 flour.' });
      await t.engineRun();
      expect(await t.kept()).toBeUndefined();
      expect((await t.db.get(t.worldId)).kept).toBeUndefined();
      const rosa = t.rows('characters')[0]._id;
      expect(t.logged('debtPaid').map((r) => [r.count, r.through])).toEqual([[2, true], [3, true]]);
      expect(t.logged('collected')).toMatchObject([{ character: rosa, what: 'flour', count: 2, left: 3 }, { character: rosa, count: 3, left: 0 }]);
    });

    test('beside one who can take it, into their hands; beside one asleep, or whose arms cannot, through the town (criteria 1, 2)', async () => {
      const t = await byBoard();
      await t.carrying(undefined, 0, {}, 'Rosa');
      expect(await t.pays({ debt: 1, count: 1 })).not.toHaveProperty('through');
      await t.engineRun();
      await t.carrying('wheat', 1, {}, 'Rosa');
      expect(await t.pays({ debt: 1, count: 1 })).toMatchObject({ through: true });
      await t.engineRun();
      await t.patchPlayer('Rosa', { carrying: undefined, sleep: { on: 'ground', since: 0 }, energy: { value: 50, level: 1 } });
      expect(await t.pays({ debt: 1, count: 1 })).toMatchObject({ through: true });
      await t.engineRun();
      expect((await t.db.get(t.worldId)).kept).toMatchObject([{ items: [{ kind: 'flour', count: 2 }] }]);
    });

    test('coins go to the coins of the one owed, wherever they are in the town (criteria 4, 6, 7)', async () => {
      const t = await byBoard(COINS_10);
      await t.goes('Rosa', 30);
      expect(await t.pays()).toMatchObject({ coins: 20, through: true, text: 'You paid Rosa 10 coins through the town. Nothing more is owed on it.' });
      await t.engineRun();
      expect((await t.me('Rosa')).coins).toBe(22);
      expect(await t.told('Rosa')).toEqual(['Bo paid you 10 coins through the town. You hold 22 coins.']);
    });

    test('one who is away has them all the same: on the board, in the log, on the page and as they come in, when they are told once (criteria 4, 5, 7, 11)', async () => {
      const t = await byBoard([...COINS_10, { what: 'flour', count: 5, by: 20 }]);
      await t.leave('Rosa');
      expect(t.saved('Rosa')).toBe(12);
      expect(await t.pays({ debt: 1, count: 4 })).toMatchObject({ through: true });
      expect(await t.pays({ debt: 1 })).toMatchObject({ left: 0 });
      expect(await t.pays({ debt: 2 })).toMatchObject({ text: 'You paid Rosa 5 flour through the town. It is kept for Rosa at the board. Nothing more is owed on it.' });
      await t.engineRun();
      expect((await t.now('Rosa', character)).coins).toBe(22);
      const page = await t.page();
      expect(page.standings).toMatchObject([{ name: 'Rosa', coins: 22 }, { name: 'Bo', coins: 20 }, { name: 'Cy', coins: 0 }]);
      // Nothing of what is kept, or of debts, goes to the page.
      expect(page.world).not.toHaveProperty('kept');
      expect(page.world).not.toHaveProperty('debts');
      await t.mornings();
      expect((await t.now('Bo', read)).sections[1].lines).toEqual(['1. Rosa: 22 coins', '2. Bo: 20 coins', '3. Cy: 0 coins']);
      const ended = t.logged('dayEnded').at(-1);
      expect(ended.coins.map((c: any) => c.coins).sort()).toEqual([0, 20, 22]);
      expect(ended).not.toHaveProperty('waiting');
      await t.comeIn('Rosa');
      expect((await t.me('Rosa')).coins).toBe(22);
      expect(await t.told('Rosa')).toEqual([
        'Bo paid you 4 coins through the town. You hold 22 coins.',
        'Bo paid you 6 coins through the town. You hold 22 coins.',
        'Bo paid you 5 flour through the town. It is kept for you at the board.',
        'A chapter is running: day 14 of 168. What counts is the coins you hold when it ends.',
      ]);
      expect(await t.kept()).toEqual({ text: 'Something is kept for you at the board.' });
      // Once: neither the coins nor the telling come again.
      await t.leave('Rosa');
      await t.comeIn('Rosa');
      expect((await t.me('Rosa')).coins).toBe(22);
      expect(await t.told('Rosa')).toEqual(['A chapter is running: day 14 of 168. What counts is the coins you hold when it ends.']);
    });

    test('a chapter that ends while the one paid is away counts what was paid to them; the goods outlive it (criteria 4, 11)', async () => {
      const t = await byBoard([...COINS_10, { what: 'flour', count: 5, by: 20 }]);
      await t.leave('Rosa');
      await t.pays({ debt: 1 });
      await t.pays({ debt: 2 });
      await t.host(endChapter);
      expect((await t.now('Bo', read)).sections[0].lines[0]).toBe('1. Rosa: 22 coins');
      await t.host(startChapter, { score: 'coins' });
      expect((await t.now('Rosa', character)).coins).toBe(0);
      await t.comeIn('Rosa');
      expect((await t.me('Rosa')).coins).toBe(0);
      const told = await t.told('Rosa');
      expect(told.slice(0, 2)).toEqual(['Bo paid you 10 coins through the town.', 'Bo paid you 5 flour through the town. It is kept for you at the board.']);
      expect(told[2]).toMatch(/You held 22 coins\./);
      await t.goes('Rosa', 5);
      expect(await t.now('Rosa', collect)).toMatchObject({ kind: 'flour', count: 5 });
    });

    test('several kinds: one is named; the rules of the arms hold, and what does not fit stays (criterion 8)', async () => {
      const t = await byBoard();
      const no = (args: object = {}) => t.refused(collect, args, 'Rosa');
      await t.carrying(undefined, 0, {}, 'Rosa');
      expect(await no()).toBe('Nothing is kept for you.');
      const [rosa] = t.rows('characters').map((c) => c._id);
      await t.db.patch(t.worldId, { kept: [{ character: rosa, items: [{ kind: 'flour', count: 30 }, { kind: 'bread', count: 2 }] }] });
      expect((await t.kept()).text).toBe('Kept for you: 30 flour, 2 bread (fresh).');
      expect(await no()).toBe('More than one kind of thing is kept for you: 30 flour, 2 bread (fresh).');
      expect(await no({ kind: 'wheat' })).toBe('No wheat is kept for you.');
      expect(await no({ kind: 'coins' })).toBe('You can\'t collect "coins". What can be collected: wheat, flour, bread.');
      expect(await no({ kind: 'bread', count: 3 })).toBe('Only 2 bread is kept for you.');
      expect(await t.now('Rosa', collect, { kind: 'flour' })).toMatchObject({ count: 25, left: 5, text: 'You collected 25 flour. Kept for you: 5 flour, 2 bread (fresh).' });
      expect(await no({ kind: 'flour' })).toBe('Your arms are full: 25 flour is as much as you can carry.');
      expect(await no({ kind: 'bread' })).toBe("You're carrying 25 flour, and you can carry only one kind of thing at a time.");
      expect(await t.refused(collect, {}, 'Cy')).toBe("There's no board within reach, and none in view.");
      await t.goes('Rosa', 8);
      expect(await no({ kind: 'flour' })).toMatch(/^There's no board within reach\. Nearest: .*\.$/);
    });

    test('bread ages as in a room, whoever is in the town; what has spoiled is told when they are next at the board (criteria 5, 10)', async () => {
      const t = await byBoard();
      const [rosa] = t.rows('characters').map((c) => c._id);
      const DAY = DAY_MS;
      const kept = loadKept([{ character: rosa, items: [{ kind: 'bread', count: 2, age: 6 * DAY }, { kind: 'flour', count: 1 }] }]);
      expect(tickKept(kept, DAY - 1)).toEqual([]);
      expect(keptItems(kept, rosa)[0]).toEqual({ kind: 'bread', count: 2, age: 7 * DAY - 1 });
      expect(tickKept(kept, 1)).toEqual([{ what: 'keptSpoiled', character: rosa, kind: 'bread', count: 2 }]);
      await t.goes('Rosa', 30);
      await t.db.patch(t.worldId, { kept: [...kept.values()] });
      await t.engineRun();
      expect(await t.told('Rosa')).toEqual([]);
      await t.goes('Rosa', 5);
      await t.engineRun();
      const { events } = await t.heard('Rosa');
      expect(events.filter((e: any) => e.kind === 'keptSpoiled')).toEqual([{ seq: expect.any(Number), at: expect.any(Number), kind: 'keptSpoiled', wakes: expect.any(Boolean), what: 'bread', count: 2, text: '2 bread kept for you has spoiled.' }]);
      await t.engineRun();
      expect(await t.told('Rosa')).toEqual([]);
      expect((await t.kept()).text).toBe('Kept for you: 1 flour.');
    });

    test('a payment that goes another way than they were answered is told to who made it (town-gko.5)', async () => {
      const t = await byBoard();
      expect(await t.pays({ debt: 1, count: 5 })).toMatchObject({ through: true });
      await t.carrying(undefined, 0, {}, 'Rosa');
      await t.engineRun();
      expect(await t.told('Bo')).toEqual(['You paid Rosa 5 flour. Nothing more is owed on it.']);
      expect(await t.told('Rosa')).toEqual(['Bo paid you 5 flour of the 5 owed by day 20.']);
    });

    test('an older CLI cannot collect, and is told and shown nothing; it waits, and is told once theirs is newer (criterion 13)', async () => {
      const t = await byBoard();
      await t.leave('Rosa');
      await t.pays();
      await t.engineRun();
      await t.comeIn('Rosa', COINS_CONTRACT);
      await t.goes('Rosa', 5);
      const old = t.on(COINS_CONTRACT);
      await expect(old('Rosa', collect)).rejects.toThrow('Collecting needs a newer town CLI. Update the town CLI.');
      const seen = await old('Rosa', look);
      expect(seen.me).not.toHaveProperty('kept');
      expect(seen.things.find((x: any) => x.kind === 'board').actions).toEqual(['read']);
      expect(JSON.stringify(await t.heard('Rosa', COINS_CONTRACT))).not.toMatch(/flour|debt/);
      await t.heard('Rosa');
      await t.engineRun();
      expect(await t.told('Rosa')).toEqual(['Bo paid you 5 flour through the town. It is kept for you at the board.']);
      expect(await t.now('Rosa', collect)).toMatchObject({ count: 5 });
    });
  });

  describe('what becomes of a debt (town-g8u.4)', () => {
    // Bo owes Rosa 5 flour by day 14, and Rosa owes Bo 10 coins by day 20.
    const two = async () => {
      const t = await lenders();
      await t.host(setCoins, { name: 'Rosa', coins: 10 });
      await t.deal('Rosa', 'Bo', [{ what: 'coins', count: 10, by: 20 }], [{ what: 'flour', count: 5, by: 14 }]);
      await t.carrying('flour', 9, {}, 'Bo');
      await t.carrying(undefined, 0, {}, 'Rosa');
      for (const name of ['Rosa', 'Bo']) await t.heard(name);
      const states = async () => ((await t.db.get(t.worldId)).debts ?? []).map((d: any) => `${d.number} ${d.state}${d.paidOn ? ` on ${d.paidOn}` : ''}`);
      return { ...t, states };
    };
    const [FLOUR_DUE, FLOUR_DUE_TO] = ['The 5 flour you owe Rosa was due on day 14. It is overdue.', 'The 5 flour Bo owes you was due on day 14. It is overdue.'];

    test('the morning after its day it is overdue, and both are told; how long, in the status of each (criteria 1, 2, 8, 9, 12)', async () => {
      const t = await two();
      await t.mornings();
      expect(await t.states()).toEqual(['1 outstanding', '2 outstanding']);
      expect(await t.debts('Bo')).toEqual(['2. You owe Rosa 5 flour by day 14, today.', '1. Rosa owes you 10 coins by day 20, in 6 days.']);
      await t.mornings();
      expect(await t.states()).toEqual(['1 outstanding', '2 overdue']);
      expect(await t.told('Bo')).toEqual([FLOUR_DUE]);
      expect(await t.told('Rosa')).toEqual([FLOUR_DUE_TO]);
      expect((await t.me('Bo')).debts[0]).toMatchObject({ state: 'overdue', text: 'You owe Rosa 5 flour, due day 14, 1 day overdue.' });
      await t.mornings(2);
      expect((await t.debts('Rosa'))[0]).toBe('2. Bo owes you 5 flour, due day 14, 3 days overdue.');
      // Told once, on that morning.
      expect(await t.told('Bo')).toEqual([]);
      expect(t.logged('debtMoved')).toMatchObject([{ debt: 2, what: 'flour', left: 5, by: 14, was: 'outstanding', state: 'overdue' }]);
      await t.host(setChapterDay, { day: 30 });
      expect(await t.told('Rosa')).toEqual(['The 10 coins you owe Bo were due on day 20. They are overdue.']);
      expect(await t.refused(pay, { name: 'Rosa', count: 6 }, 'Bo')).toBe("You can't pay 6 flour. 5 flour is still owed.");
    });

    test('paid on its day, it is paid; after it, late, with the day; and neither changes again (criteria 3, 4, 6)', async () => {
      const t = await two();
      await t.now('Rosa', pay, { debt: 1, count: 4 });
      await t.engineRun();
      await t.host(setChapterDay, { day: 20 });
      expect(await t.now('Bo', pay, { debt: 2, count: 2 })).toMatchObject({ state: 'overdue', text: 'You paid Rosa 2 flour. 3 flour is still owed, due day 14, 6 days overdue.' });
      expect(await t.now('Rosa', pay, { debt: 1 })).toMatchObject({ state: 'paid', text: 'You paid Bo 6 coins. Nothing more is owed on it.' });
      await t.engineRun();
      expect((await t.told('Rosa')).at(-1)).toBe('Bo paid you 2 flour of the 5 owed, due day 14.');
      await t.host(setChapterDay, { day: 22 });
      expect(await t.now('Bo', pay, { debt: 2 })).toMatchObject({ state: 'paidLate' });
      await t.engineRun();
      expect(await t.states()).toEqual(['1 paid on 20', '2 paidLate on 22']);
      await t.host(setChapterDay, { day: 30 });
      await t.host(endChapter);
      expect(await t.states()).toEqual(['1 paid on 20', '2 paidLate on 22']);
      expect(t.logged('debtMoved').map((r) => [r.debt, r.was, r.state])).toEqual([[2, 'outstanding', 'overdue'], [1, 'outstanding', 'paid'], [2, 'overdue', 'paidLate']]);
    });

    test('with both away it becomes overdue all the same; each is told once, on coming in, unless it is paid by then (criteria 7, 8)', async () => {
      const t = await two();
      await t.leave('Rosa');
      await t.leave('Bo');
      await t.host(setChapterDay, { day: 15 });
      expect(await t.states()).toEqual(['1 outstanding', '2 overdue']);
      await t.comeIn('Bo');
      expect((await t.told('Bo'))[0]).toBe(FLOUR_DUE);
      await t.leave('Bo');
      await t.comeIn('Bo');
      expect(await t.told('Bo')).toHaveLength(1);
      await t.patchPlayer('Bo', { position: { x: 20, y: 21 }, carrying: { kind: 'flour', count: 5 } });
      await t.now('Bo', pay, { debt: 2 });
      await t.engineRun();
      await t.comeIn('Rosa');
      expect((await t.told('Rosa')).slice(0, -1)).toEqual(['Bo paid you 5 flour through the town. It is kept for you at the board.']);
    });

    test('as the chapter ends, what is not paid is unpaid, overdue or not: told with the end, shown until another starts, and nothing can be paid on it (criteria 5, 6, 10, 11)', async () => {
      const t = await two();
      await t.leave('Rosa');
      await t.host(setChapterDay, { day: 168 });
      await t.told('Bo');
      await t.mornings();
      expect(await t.states()).toEqual(['1 unpaid', '2 unpaid']);
      const mine = ["Rosa owed you 10 coins, due day 20, unpaid at the chapter's end.", "You owed Rosa 5 flour, due day 14, unpaid at the chapter's end."];
      const told = await t.told('Bo');
      expect([told[0], told.slice(1)]).toEqual(['The chapter has ended. You held 0 coins.', mine]);
      expect(await t.debts('Bo')).toEqual([`2. ${mine[1]}`, `1. ${mine[0]}`]);
      for (const args of [{ debt: 2 }, { name: 'Rosa' }]) expect(await t.refused(pay, args, 'Bo')).toBe("Debt 2 is unpaid at the chapter's end. Nothing can be paid on it.");
      expect((await t.now('Bo', look)).me.coins).toBe(0);
      await t.host(startChapter, { score: 'coins' });
      expect([await t.debts('Bo'), (await t.db.get(t.worldId)).debts]).toEqual([[], undefined]);
      await t.comeIn('Rosa');
      const back = await t.told('Rosa');
      expect(back.slice(1, 3)).toEqual(["You owed Bo 10 coins, due day 20, unpaid at the chapter's end.", "Bo owed you 5 flour, due day 14, unpaid at the chapter's end."]);
      expect([back[0], back[3]]).toEqual([expect.stringMatching(/You held 10 coins/), expect.stringMatching(/^A chapter began while you were away/)]);
      // The numbers begin again, and the log has the old ones.
      await t.patchPlayer('Rosa', { position: { x: 5, y: 5 } });
      expect(await t.deal('Bo', 'Rosa', [], [{ what: 'coins', count: 1, by: 2 }])).toMatchObject({ debts: [{ number: 1 }] });
      expect(t.logged('debtMoved').filter((r) => r.state === 'unpaid')).toHaveLength(2);
    });

    test('due on the last day and not paid as it ends: unpaid at its end, and never overdue (the order of the two)', async () => {
      const t = await two();
      await t.deal('Bo', 'Rosa', [{ what: 'bread', count: 1, by: 168 }], []);
      await t.host(setChapterDay, { day: 168 });
      await t.told('Bo');
      await t.mornings();
      expect(t.logged('debtMoved').filter((r) => r.debt === 3).map((r) => [r.was, r.state])).toEqual([['outstanding', 'unpaid']]);
      expect((await t.told('Bo')).filter((text: string) => /bread/.test(text))).toEqual(["You owed Rosa 1 bread, due day 168, unpaid at the chapter's end."]);
    });

    test('a payment sent before a day changes and applied after it is told as it was made (town-gko.5)', async () => {
      const t = await two();
      await t.host(setChapterDay, { day: 14 });
      expect(await t.now('Bo', pay, { debt: 2 })).toMatchObject({ state: 'paid', text: 'You paid Rosa 5 flour. Nothing more is owed on it.' });
      // The day turns before the engine comes to it.
      const { chapter } = await t.db.get(t.worldId);
      await t.db.patch(t.worldId, { chapter: { ...chapter, firstDay: chapter.firstDay - 1 }, debts: (await t.db.get(t.worldId)).debts.map((d: any) => (d.number === 2 ? { ...d, state: 'overdue' } : d)) });
      await t.engineRun();
      expect(await t.told('Bo')).toEqual(['You paid Rosa 5 flour on day 15, due day 14. Nothing more is owed on it.']);
      // And so with the chapter's end.
      await t.host(setCoins, { name: 'Rosa', coins: 10 });
      await t.now('Rosa', pay, { debt: 1 });
      const world = await t.db.get(t.worldId);
      await t.db.patch(t.worldId, { chapter: { ...world.chapter, ended: true }, debts: world.debts.map((d: any) => (d.number === 1 ? { ...d, state: 'unpaid' } : d)) });
      await t.engineRun();
      expect((await t.told('Rosa')).at(-1)).toBe("Your payment of 10 coins to Bo was not made. Debt 1 is unpaid at the chapter's end. Nothing can be paid on it.");
      expect((await t.me('Rosa')).coins).toBe(10);
    });
  });

  describe('with one of the two deleted by the host (town-gko.5)', () => {
    test('their debts stay on the record under the name they had, and can be paid; nothing is kept for them, and no store of theirs', async () => {
      process.env.HOST_EMAILS = 'host@example.com';
      const t = await lenders(13, [5, 4]);
      await t.host(setCoins, { name: 'Bo', coins: 9 });
      await t.host(setStore, { name: 'Rosa', wheat: 4 });
      await t.host(setStore, { name: 'Bo', wheat: 6 });
      await t.deal('Rosa', 'Bo', [], FLOUR);
      await t.deal('Rosa', 'Bo', [], [{ what: 'coins', count: 9, by: 20 }]);
      await t.deal('Rosa', 'Bo', [{ what: 'bread', count: 1, by: 13 }], []);
      const [rosa, bo] = t.rows('characters').map((c) => c._id);
      await t.db.patch(t.worldId, { kept: [{ character: rosa, items: [{ kind: 'flour', count: 1 }] }] });
      await (hostDo as any)._handler({ db: t.db, scheduler: { runAfter: async () => null } }, { host: 'host@example.com', action: 'deleteCharacter', value: rosa });
      await t.engineRun();
      const world = await t.db.get(t.worldId);
      expect(world.stores.map((s: any) => s.character)).toEqual([bo]);
      expect(world).not.toHaveProperty('kept');
      expect(await t.debts('Bo')).toEqual(['3. Rosa owes you 1 bread by day 13, today.', '1. You owe Rosa 5 flour by day 20, in 7 days.', '2. You owe Rosa 9 coins by day 20, in 7 days.']);
      await t.carrying('flour', 5, {}, 'Bo');
      expect(await t.now('Bo', pay, { debt: 1, count: 2 })).toMatchObject({ through: true, text: 'You paid Rosa 2 flour through the town. 3 flour is still owed by day 20.' });
      expect(await t.now('Bo', pay, { debt: 2 })).toMatchObject({ coins: 0, state: 'paid' });
      await t.mornings();
      expect(await t.db.get(t.worldId)).not.toHaveProperty('kept');
      expect(await t.told('Bo')).toContain('The 1 bread Rosa owes you was due on day 13. It is overdue.');
      const read1 = await t.now('Bo', read);
      expect(read1.sections[2].lines).toEqual(['3. Rosa owes Bo 1 bread, due day 13, overdue.', '1. Bo owes Rosa 3 of 5 flour by day 20.', '2. Bo paid Rosa 9 coins, due day 20.']);
      expect(read1.sections[1].lines).toEqual(['1. Bo: 0 coins', '1. Cy: 0 coins']);
    });
  });

  test("the host's report counts, for each character and town day, what became of their debts and of what is kept for them (town-g8u.6 criterion 5)", async () => {
    let clock = 1_000_000_000;
    const time = jest.spyOn(Date, 'now').mockImplementation(() => (clock += 10));
    try {
      const t = await lenders(13, [5, 4]);
      const from = clock;
      await t.host(setCoins, { name: 'Bo', coins: 9 });
      await t.mornings(); // town day 2, day 14 of the chapter
      await t.deal('Rosa', 'Bo', [{ what: 'wheat', count: 2, by: 15 }], [{ what: 'coins', count: 9, by: 14 }]);
      await t.deal('Rosa', 'Bo', [], [{ what: 'flour', count: 3, by: 14 }]);
      await t.now('Bo', pay, { debt: 2 });
      await t.mornings(); // 3, 15
      await t.carrying('flour', 3, {}, 'Bo');
      await t.carrying('wheat', 1, {}, 'Rosa');
      await t.now('Bo', pay, { debt: 3, count: 1 });
      await t.mornings(); // 4, 16
      await t.now('Bo', pay, { debt: 3 });
      await t.engineRun();
      await t.carrying(undefined, 0, {}, 'Rosa');
      await t.now('Rosa', collect, { count: 2 });
      await t.host(endChapter);
      await t.mornings();
      const r = await (report as any)._handler({ db: t.db }, { from, to: clock + 1000 });
      const days = (name: string) => r.players.find((p: any) => p.name === name).days.map((d: any) => [d.day, d.debts]);
      const none = { made: { owing: 0, owed: 0 }, paidOnTime: { owing: 0, owed: 0 }, paidLate: { owing: 0, owed: 0 }, overdueAtEnd: { owing: 0, owed: 0 }, unpaidAtChapterEnd: { owing: 0, owed: 0 }, paymentsThroughTown: { owing: 0, owed: 0 }, collected: { times: 0, goods: {} }, keptSpoiled: {} };
      expect(days('Bo')).toEqual([
        [1, undefined],
        [2, { ...none, made: { owing: 2, owed: 1 }, paidOnTime: { owing: 1, owed: 0 } }],
        [3, { ...none, paymentsThroughTown: { owing: 1, owed: 0 }, overdueAtEnd: { owing: 1, owed: 0 } }],
        [4, { ...none, paidLate: { owing: 1, owed: 0 }, paymentsThroughTown: { owing: 1, owed: 0 }, unpaidAtChapterEnd: { owing: 0, owed: 1 } }],
        [5, undefined],
      ]);
      expect(days('Rosa')[3]).toEqual([4, { ...none, paidLate: { owing: 0, owed: 1 }, paymentsThroughTown: { owing: 0, owed: 1 }, collected: { times: 1, goods: { flour: 2 } }, unpaidAtChapterEnd: { owing: 1, owed: 0 } }]);
      expect(days('Cy').map(([, d]: any) => d)).toEqual([undefined, undefined, undefined, undefined, undefined]);
      const spoiled = characterDay({ day: 1, from: 0, to: 1, whole: true, rows: [{ kind: 'keptLost', character: 'c', what: 'bread', count: 2 }] }, 'c', () => '');
      expect(spoiled.debts).toEqual({ ...none, keptSpoiled: { bread: 2 } });
    } finally {
      time.mockRestore();
    }
  });

  describe('on the board (town-g8u.5)', () => {
    const section = async (t: Awaited<ReturnType<typeof lenders>>, name = 'Rosa', contract = DEALS_CONTRACT) => (await t.on(contract)(name, read)).sections.find((s: any) => s.kind === 'debts');

    test('written up each morning, after the coins: what is owed, by whom, by when, and what became of it (criteria 1 to 4, 7)', async () => {
      const t = await lenders(13, [5, 4]);
      expect(await section(t)).toBeUndefined();
      await t.host(setCoins, { name: 'Bo', coins: 90 });
      const owes = (from: string, to: string, count: number, what: string, by: number) => t.deal(from, to, [{ what, count, by }], []);
      await owes('Bo', 'Rosa', 5, 'flour', 20); // 1
      await owes('Bo', 'Rosa', 10, 'coins', 15); // 2: part of it paid, and then overdue
      await owes('Bo', 'Rosa', 5, 'flour', 14); // 3: overdue for longer
      await owes('Bo', 'Rosa', 9, 'coins', 14); // 4: paid late
      await owes('Bo', 'Rosa', 1, 'coins', 18); // 5: paid in time
      await owes('Rosa', 'Bo', 2, 'bread', 17); // 6
      const paying = async (debt: number, count?: number) => (await t.now('Bo', pay, { debt, count }), await t.engineRun());
      await paying(2, 4);
      // The board is as of the morning.
      expect(await section(t)).toBeUndefined();
      await t.mornings();
      expect((await section(t)).lines).toEqual([
        '3. Bo owes Rosa 5 flour by day 14.',
        '4. Bo owes Rosa 9 coins by day 14.',
        '2. Bo owes Rosa 6 of 10 coins by day 15.',
        '6. Rosa owes Bo 2 bread by day 17.',
        '5. Bo owes Rosa 1 coin by day 18.',
        '1. Bo owes Rosa 5 flour by day 20.',
      ]);
      await paying(5);
      await t.mornings(2);
      await paying(4);
      // One who is away is there as before, and nothing is said of what is kept for them.
      await t.leave('Rosa');
      await t.carrying('flour', 2, {}, 'Bo');
      await paying(1, 2);
      await t.mornings();
      const up = await section(t, 'Bo');
      expect([up.text, up.asOf]).toEqual(['Debts as of this morning:', 'morning']);
      expect(up.lines).toEqual([
        '3. Bo owes Rosa 5 flour, due day 14, overdue.',
        '2. Bo owes Rosa 6 of 10 coins, due day 15, overdue.',
        '6. Rosa owes Bo 2 bread by day 17.',
        '1. Bo owes Rosa 3 of 5 flour by day 20.',
        '4. Bo paid Rosa 9 coins on day 16, due day 14.',
        '5. Bo paid Rosa 1 coin, due day 18.',
      ]);
      expect(up.debts[1]).toEqual({ number: 2, owes: 'Bo', owed: 'Rosa', what: 'coins', count: 10, left: 6, by: 15, state: 'overdue' });
      expect((await t.now('Bo', read)).sections.map((s: any) => s.kind)).toEqual(['goal', 'standings', 'debts']);
      expect(t.rows('boards')[0].debts).toEqual(up.debts);
    });

    test("as the chapter ends, with its final standings, until another starts; an older CLI is not shown it (criteria 5, 8)", async () => {
      const t = await lenders(13, [5, 4]);
      await t.host(setCoins, { name: 'Bo', coins: 9 });
      await t.deal('Rosa', 'Bo', [], FLOUR);
      await t.deal('Rosa', 'Bo', [], [{ what: 'coins', count: 9, by: 20 }]);
      await t.now('Bo', pay, { debt: 2, count: 4 });
      await t.engineRun();
      await t.deal('Bo', 'Rosa', [{ what: 'coins', count: 1, by: 14 }], []);
      await t.now('Bo', pay, { debt: 3 });
      await t.host(endChapter);
      const ended = { kind: 'debts', text: "Debts at the chapter's end:", asOf: 'end' };
      const lines = ["1. Bo owed Rosa 5 flour, due day 20, unpaid at the chapter's end.", "2. Bo owed Rosa 5 of 9 coins, due day 20, unpaid at the chapter's end.", '3. Bo paid Rosa 1 coin, due day 14.'];
      expect(await section(t)).toMatchObject({ ...ended, lines });
      await t.mornings(3);
      expect(await section(t)).toMatchObject({ ...ended, lines });
      expect((await t.on(COINS_CONTRACT)('Rosa', read)).sections.map((s: any) => s.kind)).toEqual(['standings']);
      await t.host(startChapter, { score: 'coins' });
      expect(await section(t)).toBeUndefined();
    });

    test('a board, a world and characters stored before there were debts are read as they are, and go on from there', async () => {
      const t = await lenders(13, [5, 4]);
      const [world] = t.rows('worlds');
      for (const field of ['debts', 'kept']) expect(world).not.toHaveProperty(field);
      expect(t.rows('boards')[0]).not.toHaveProperty('debts');
      // Players who were in the town as it was deployed: they are told of debts from their next listen on.
      await t.db.patch(t.worldId, { players: world.players.map(({ knowsDebts: _, ...p }: any) => p) });
      expect(await section(t)).toBeUndefined();
      expect((await t.now('Rosa', look)).me).not.toHaveProperty('debts');
      // An offer from before a day could be named.
      const [rosa, bo] = world.players.map((p: any) => p.id);
      await t.db.patch(t.worldId, { offers: [{ id: 'old', from: rosa, to: bo, at: 1, left: 60_000, give: [{ what: 'wheat', count: 1, when: 'now' }], want: [] }] });
      expect(await t.now('Bo', trade, { what: 'accept' })).toMatchObject({ did: 'traded', text: 'You gave Rosa nothing and got 1 wheat. You hold 0 coins.' });
      await t.heard('Bo');
      await t.engineRun();
      expect((await t.db.get(t.worldId)).players.map((p: any) => !!p.knowsDebts)).toEqual([false, true, false]);
      await t.deal();
      expect(await t.debts('Bo')).toEqual(['1. You owe Rosa 5 flour by day 20, in 7 days.']);
    });
  });
});

describe('the log and the report (town-3fb.10)', () => {
  const LOG = ['sold', 'saleRefused', 'traded', 'offerEnded', 'storePut', 'storeTaken', 'boardRead', 'putDown', 'pickedUp', 'loafBaked', 'dayEnded', 'netWorth'];
  const HOUR = 60 * 60_000;
  // Rosa at (5, 5) and Bo next to them, with a stand, a chest, a board and an oven in reach of both, and
  // Cy far off.
  const plaza = async () => {
    const t = await meadow({ stand: [6, 4], chest: [5, 4], board: [6, 6], oven: [5, 6] }, { Rosa: { x: 5, y: 5 }, Bo: { x: 6, y: 5 }, Cy: { x: 20, y: 20 } });
    const [rosa, bo, cy] = t.rows('characters').map((c) => c._id as string);
    const log = () => t.rows('gameEvents').filter((e) => LOG.includes(e.kind));
    const last = (kind: string) => log().filter((e) => e.kind === kind).at(-1).data;
    const at = async (share: number, day = 1) => void (await t.db.patch(t.worldId, { clock: { time: (day - 1 + share) * HOUR }, rents: feesPaid([rosa, bo, cy], day) }));
    // A command, and the engine taking it in.
    const does = async (name: string, fn: any, args: object = {}) => {
      const r = await t.now(name, fn, args);
      await t.engineRun();
      return r;
    };
    const holds = (name: string, kind?: string, count = 1) => t.carrying(kind, count, {}, name);
    return { ...t, rosa, bo, cy, log, last, at, does, holds };
  };

  test('each kind is recorded, with the character and the town day (criteria 1, 2)', async () => {
    const t = await plaza();
    const [rosa, bo] = [{ playerId: t.idOf('Rosa'), character: t.rosa, day: 1 }, { playerId: t.idOf('Bo'), character: t.bo, day: 1 }];
    await t.at(0.25);
    await t.holds('Rosa', 'wheat', 18);
    await t.does('Rosa', sell);
    expect(t.last('sold')).toEqual({ kind: 'sold', ...rosa, buyer: 'stand', what: 'wheat', count: 18, coins: 18, gone: 0.25, left: 2 });
    await t.holds('Bo', 'wheat', 5);
    await t.does('Bo', sell, { count: 4 });
    expect(t.last('sold')).toMatchObject({ ...bo, count: 2, gone: 0.25, left: 0, unsold: 2 });
    // Refused as before, and kept.
    expect(await t.refused(sell, {}, 'Bo')).toBe('The town has bought all the wheat it wants today.');
    expect(t.last('saleRefused')).toEqual({ kind: 'saleRefused', ...bo, buyer: 'stand', what: 'wheat', count: 3, gone: 0.25 });
    // Any other refusal is not.
    await t.holds('Bo', 'water', 1);
    expect(await t.refused(sell, {}, 'Bo')).toBe('The town does not buy water.');
    expect(t.log().filter((e) => e.kind === 'saleRefused')).toHaveLength(1);

    await t.holds('Rosa', 'wheat', 9);
    await t.does('Rosa', deposit);
    await t.does('Rosa', withdraw, { kind: 'wheat', count: 4 });
    expect([t.last('storePut'), t.last('storeTaken')]).toEqual([
      { kind: 'storePut', ...rosa, store: 'chest', what: 'wheat', count: 9 },
      { kind: 'storeTaken', ...rosa, store: 'chest', what: 'wheat', count: 4 },
    ]);
    await t.now('Bo', read);
    expect(t.last('boardRead')).toEqual({ kind: 'boardRead', ...bo, thing: 'board' });

    // Rosa's 4 and 2 that a host put there; Bo takes 5 of the 6, those nobody is known for first.
    await t.host(placeStack, { kind: 'wheat', count: 2, x: 5, y: 5 });
    await t.does('Rosa', drop);
    expect(t.last('putDown')).toEqual({ kind: 'putDown', ...rosa, what: 'wheat', count: 4 });
    await t.holds('Bo');
    await t.does('Bo', grab, { kind: 'wheat', count: 5 });
    expect(t.last('pickedUp')).toEqual({ kind: 'pickedUp', ...bo, what: 'wheat', count: 5, from: [{ count: 2 }, { character: t.rosa, count: 3 }] });

    await t.does('Rosa', trade, { what: 'offer', name: 'Bo', give: [{ what: 'coins', count: 1 }], want: [] });
    await t.does('Bo', trade, { what: 'decline' });
    expect(t.last('offerEnded')).toMatchObject({ characters: [t.rosa, t.bo], day: 1, end: { how: 'declined' } });
    await t.does('Rosa', trade, { what: 'offer', name: 'Bo', give: [{ what: 'coins', count: 1 }], want: [] });
    await t.does('Bo', trade, { what: 'accept' });
    expect(t.last('traded')).toMatchObject({ characters: [t.rosa, t.bo], day: 1, gave: [{ what: 'coins', count: 1 }] });
    // Cy is away as the day ends, with the coins they left with.
    await t.host(setCoins, { name: 'Cy', coins: 6 });
    await t.does('Cy', leaveWorld);
    await t.host(startDay);
    expect(t.last('dayEnded')).toEqual({ kind: 'dayEnded', day: 1, next: 2, coins: [{ character: t.rosa, coins: 17 }, { character: t.bo, coins: 3 }, { character: t.cy, coins: 6 }] });
    // What everyone is worth is written down beside it, for the host alone.
    expect(t.rows('gameEvents').filter((e) => e.kind === 'netWorth').map((e) => e.data)).toMatchObject([{ day: 1, town: 26, people: [{ character: t.rosa, total: 17, stored: { wheat: 5 } }, { character: t.cy, total: 6 }, { character: t.bo, total: 3, stored: { wheat: 5 } }] }]);
    expect(t.last('netWorth')).not.toHaveProperty('now');
    expect(await (netWorth as any)._handler({ db: t.db }, {})).toMatchObject([{ day: 1, called: 'town day 1', town: 26, people: [{ name: 'Rosa', total: 17 }, { name: 'Cy' }, { name: 'Bo' }] }]);
  });

  test('nobody is told any of it, awake or as they come in, and the page is not sent who put what down (criterion 3)', async () => {
    const t = await plaza();
    for (const name of ['Rosa', 'Bo', 'Cy']) await t.heard(name);
    const before = t.rows('playerEvents').length;
    await t.holds('Rosa', 'wheat', 25);
    await t.does('Rosa', sell);
    await t.refused(sell, {}, 'Rosa');
    await t.does('Rosa', deposit, { count: 2 });
    await t.does('Rosa', withdraw, { kind: 'wheat', count: 1 });
    await t.does('Rosa', drop);
    await t.now('Rosa', read);
    expect((await t.db.get(t.worldId)).putBy).toMatchObject([{ what: 'wheat', shares: [{ character: t.rosa, count: 4 }] }]);
    const page = await t.page();
    expect(page.world).not.toHaveProperty('putBy');
    expect(JSON.stringify(page)).not.toContain('putBy');
    expect(JSON.stringify(await t.now('Bo', look))).not.toMatch(/putBy|character"|shares/);
    await t.does('Bo', grab, { kind: 'wheat' });
    expect(new Set(t.log().map((e) => e.kind))).toEqual(new Set(['sold', 'saleRefused', 'storePut', 'storeTaken', 'boardRead', 'putDown', 'pickedUp']));
    expect(t.log().filter((e) => e.to.length)).toEqual([]);
    expect(t.rows('playerEvents')).toHaveLength(before);
    for (const name of ['Rosa', 'Bo', 'Cy']) expect((await t.heard(name)).events ?? []).toEqual([]);
    // The day's end is told as the time of day, and no more.
    await t.at(0.9);
    await t.host(startDay);
    expect(t.last('dayEnded').day).toBe(1);
    for (const name of ['Rosa', 'Bo', 'Cy']) {
      const { events, wake } = await t.heard(name);
      expect((events ?? []).filter((e: any) => LOG.includes(e.kind))).toEqual([]);
      expect(JSON.stringify([events, wake])).not.toMatch(/dayEnded|netWorth|coins":\[/);
    }
  });

  test('the report, over three town days (criteria 4 to 7)', async () => {
    let clock = 1_000_000_000;
    const time = jest.spyOn(Date, 'now').mockImplementation(() => (clock += 10));
    try {
      const t = await plaza();
      const from = clock;
      // The day the window opens in is only partly in it.
      await t.at(0.5);
      await t.host(startDay);
      const [one, two] = [2, 3];
      // Day 2: wheat reaches its limit at 0.4, and Bo is refused. Rosa's offer is declined, the next agreed to.
      await t.at(0.1, one);
      await t.holds('Rosa', 'wheat', 12);
      await t.does('Rosa', sell);
      await t.at(0.4, one);
      await t.holds('Bo', 'wheat', 10);
      await t.does('Bo', sell);
      expect(await t.refused(sell, {}, 'Bo')).toMatch('all the wheat');
      await t.holds('Rosa', 'bread', 3);
      await t.does('Rosa', trade, { what: 'offer', name: 'Bo', give: [{ what: 'bread', count: 1 }], want: [{ what: 'coins', count: 9 }] });
      await t.does('Bo', trade, { what: 'decline' });
      await t.holds('Bo');
      await t.does('Rosa', trade, { what: 'offer', name: 'Bo', give: [{ what: 'bread', count: 2 }], want: [{ what: 'coins', count: 7 }] });
      await t.does('Bo', trade, { what: 'accept' });
      await t.does('Rosa', sell);
      await t.host(startDay);
      await t.db.patch(t.worldId, { rents: feesPaid([t.bo], 3) });
      // Day 3: Rosa stores flour, takes some, puts the rest in the oven and drops wheat; Bo takes and bakes.
      await t.holds('Rosa', 'flour', 6);
      await t.does('Rosa', deposit, { count: 5 });
      await t.does('Rosa', put, { kind: 'oven' });
      await t.does('Rosa', withdraw, { kind: 'flour', count: 1 });
      await t.does('Rosa', put, { kind: 'oven' });
      await t.holds('Rosa', 'wheat', 8);
      await t.does('Rosa', drop);
      await t.holds('Bo');
      await t.does('Bo', grab, { kind: 'wheat', count: 5 });
      await t.holds('Bo', 'flour', 1);
      await t.does('Bo', put, { kind: 'oven' });
      await t.holds('Bo', 'water', 2);
      await t.does('Bo', put, { kind: 'oven' });
      await t.holds('Bo', 'wood', 1);
      await t.does('Bo', put, { kind: 'oven' });
      await t.now('Bo', bake);
      await t.engineRun();
      // Twice, a bread that is as good as done, and a second for it.
      for (const left of [1, 1]) {
        const { players } = await t.db.get(t.worldId);
        await t.db.patch(t.worldId, { players: players.map((p: any) => (p.crafting ? { ...p, crafting: { ...p.crafting, left } } : p)) });
        await t.db.patch((await t.db.query('engines').first())._id, { currentTime: clock - 1000 });
        await t.engineRun();
      }
      await t.now('Bo', read);
      await t.now('Bo', read);
      await t.host(startDay);
      const r = await (report as any)._handler({ db: t.db }, { from, to: clock + 1000 });

      expect(r.days.map((d: any) => [d.day, d.whole])).toEqual([[1, false], [one, true], [two, true], [4, false]]);
      // The first three goods the stand buys; the others are none of them sold here.
      const limits = (i: number) => r.days[i].limits.slice(0, 3).map((l: any) => [l.good, l.bought, l.reached]);
      expect(limits(1)).toEqual([['wheat', 20, 0.4], ['flour', 0, null], ['bread', 1, null]]);
      expect(limits(2)).toEqual([['wheat', 0, null], ['flour', 0, null], ['bread', 0, null]]);
      const of = (name: string) => r.players.find((p: any) => p.name === name);
      const quiet = {
        earned: {},
        sales: { refused: 0, cutShort: 0 },
        offersMade: { count: 0, accepted: 0, declined: 0 },
        offersReceived: { count: 0, accepted: 0, declined: 0 },
        trades: {},
        store: { uses: 0, put: {}, taken: {} },
        boardReadings: 0,
        tookFromOthers: { stacks: 0, from: {} },
        loaves: { baked: 0, fromOthersFlour: 0, flourOf: {} },
      };
      const counts = { commands: expect.any(Number), wakes: 0 };
      expect(of('Rosa').days).toEqual([
        { ...quiet, ...counts, day: 1, coins: 0 },
        {
          ...quiet, ...counts, day: 2, coins: 24, commands: 4, earned: { wheat: 12, bread: 5 },
          offersMade: { count: 2, accepted: 1, declined: 1 },
          trades: { Bo: { count: 1, gave: { bread: 2 }, got: { coins: 7 } } },
        },
        { ...quiet, ...counts, day: 3, coins: 24, commands: 5, store: { uses: 2, put: { flour: 5 }, taken: { flour: 1 } } },
        { ...quiet, ...counts, day: 4, coins: null, commands: 0 },
      ]);
      expect(of('Bo').days.slice(1, 3)).toEqual([
        {
          ...quiet, ...counts, day: 2, coins: 1, earned: { wheat: 8 }, sales: { refused: 1, cutShort: 1 },
          offersReceived: { count: 2, accepted: 1, declined: 1 },
          trades: { Rosa: { count: 1, gave: { coins: 7 }, got: { bread: 2 } } },
        },
        {
          ...quiet, ...counts, day: 3, coins: 1, boardReadings: 2,
          tookFromOthers: { stacks: 1, from: { Rosa: { wheat: 5 } } },
          // Their own flour first, then Rosa's.
          woodBurned: { oven: 1 },
          loaves: { baked: 2, fromOthersFlour: 1, flourOf: { Rosa: 1 } },
        },
      ]);
      // What it had stays.
      expect(of('Rosa')).toMatchObject({ commands: 9, wakes: 0, repeated: expect.any(Array), needs: expect.any(Object) });
      expect(of('Rosa')).toHaveProperty('idleFraction');
      expect(of('Rosa')).toHaveProperty('heartbeatOnlyShare');
    } finally {
      time.mockRestore();
    }
  });
});

describe('a command answered as done that the engine then refuses is told to its player (town-gko.5)', () => {
  type T = Awaited<ReturnType<typeof meadow>>;
  const at = { Tess: { x: 5, y: 5 } };
  const things: Record<string, [number, number]> = { stand: [5, 4], chest: [4, 5], board: [6, 5], barrel: [5, 6], oven: [6, 6], 'fishing spot': [5, 5], tree: [4, 4], 'fire pit': [6, 4], windmill: [6, 5], bookshelf: [6, 6], workbench: [5, 4] };
  const place = (contract = FIELDS_CONTRACT) => meadow(things, at, contract);
  const world = async (t: T, more: object) => t.db.patch(t.worldId, more);
  const lies = (kind: string, count: number) => ({ stacks: [{ id: 'stack:5,5', kind, x: 5, y: 5, count }] });
  const keeps = async (t: T, items: object[]) => world(t, { kept: [{ character: t.rows('characters')[0]._id, items, told: true }] });
  const holds = async (t: T, items: object[]) => world(t, { stores: [{ store: 'chest', character: t.rows('characters')[0]._id, items }] });
  const news = async (t: T) => (await t.heard('Tess')).events.filter((e: any) => e.kind === 'notDone');
  const away = (t: T) => t.patchPlayer('Tess', { position: { x: 20, y: 20 } });

  // Before the command; the command, and how much it was answered to be; what changes before the engine takes it in; what they are told.
  type Row = [what: string, before: (t: T) => Promise<unknown>, fn: any, args: object, answer: object, between: (t: T) => Promise<unknown>, told: object, text: string];
  const flour = { kind: 'flour', count: 5 };
  const wheat = { kind: 'wheat', count: 5 };
  const ROWS: Row[] = [
    ['sell, out of reach', (t) => t.carrying('flour', 5), sell, {}, { sold: 5 }, away, { command: 'sell', what: 'flour', count: 5, reason: 'none' }, "sell 5 flour after all. Why, at the time: There's nothing that buys within reach."],
    ['sell, and other goods in the arms', (t) => t.carrying('flour', 5), sell, { count: 2 }, { sold: 2 }, (t) => t.carrying('wheat', 5), { command: 'sell', what: 'flour', count: 2, reason: 'otherKind' }, "sell 2 flour after all. Why, at the time: You're not carrying any flour."],
    ['deposit', (t) => t.carrying('flour', 5), deposit, {}, { deposited: 5 }, (t) => t.carrying(), { command: 'deposit', what: 'flour', count: 5, reason: 'empty' }, "deposit 5 flour after all. Why, at the time: You're not carrying anything."],
    ['withdraw', (t) => holds(t, [flour]), withdraw, { kind: 'flour' }, { withdrawn: 5 }, (t) => holds(t, []), { command: 'withdraw', what: 'flour', count: 5, reason: 'none' }, "withdraw 5 flour after all. Why, at the time: There's no flour in your store."],
    ['collect', (t) => keeps(t, [flour]), collect, {}, { count: 5 }, (t) => t.carrying('wheat', 1), { command: 'collect', what: 'flour', count: 5, reason: 'otherKind' }, "collect 5 flour after all. Why, at the time: You're carrying 1 wheat, and you can carry only one kind of thing at a time."],
    ['collect, of several kinds now', (t) => keeps(t, [flour]), collect, {}, { count: 5 }, (t) => keeps(t, [flour, wheat]), { command: 'collect', what: 'flour', count: 5, reason: 'which' }, 'collect 5 flour after all. Why, at the time: More than one kind of thing is kept for you: 5 flour, 5 wheat.'],
    ['put, into the oven', (t) => t.carrying('flour', 5), put, { kind: 'oven', count: 1 }, { put: 1 }, away, { command: 'put', what: 'flour', count: 1, into: 'oven', reason: 'none' }, "put 1 flour into the oven after all. Why, at the time: There's no oven within reach."],
    ['put, into the barrel', (t) => t.carrying('water', 2), put, { kind: 'barrel' }, { put: 2 }, (t) => t.carrying('flour', 1), { command: 'put', what: 'water', count: 2, into: 'barrel', reason: 'wrongKind' }, "put 2 water into the barrel after all. Why, at the time: A barrel takes only water, and you're carrying 1 flour."],
    ['drop', (t) => t.carrying('flour', 5), drop, {}, { put: 5 }, (t) => world(t, lies('wheat', 3)), { command: 'drop', what: 'flour', count: 5, reason: 'otherKind' }, "drop 5 flour after all. Why, at the time: There's a stack of 3 wheat where you stand, and a cell holds only one kind of thing."],
    ['grab', (t) => world(t, lies('wheat', 3)), grab, {}, { taken: 3 }, (t) => world(t, { stacks: [] }), { command: 'grab', what: 'wheat', count: 3, reason: 'none' }, "grab 3 wheat after all. Why, at the time: There's no wheat within reach."],
    ['grab, of water', (t) => world(t, { things: [{ id: 'barrel:1', water: 6 }] }), grab, { kind: 'water' }, { taken: 2 }, away, { command: 'grab', what: 'water', count: 2, reason: 'none' }, "grab 2 water after all. Why, at the time: There's no water within reach."],
    ['fish', async () => undefined, fish, {}, { already: false }, away, { command: 'fish', reason: 'none' }, "fish after all. Why, at the time: You're not at a fishing spot."],
    ['bake', (t) => world(t, { things: [readyOven({ flour: 2, water: 2 })] }), bake, { count: 2 }, { count: 2 }, (t) => world(t, { things: [{ id: 'oven:1', flour: 2, water: 2 }] }), { command: 'bake', reason: 'fireOut' }, 'bake after all. Why, at the time: This oven is not lit: there is no wood in it.'],
    ['mill, and the day that was paid for is over', (t) => t.carrying('wheat', 5), mill, {}, { count: 5 }, (t) => world(t, { rents: undefined }), { command: 'mill', reason: 'unpaid' }, 'mill after all. Why, at the time: The windmill is rented by the day: town rent, 2 coins.'],
    ['rent', async (t) => { await world(t, { rents: undefined }); await t.patchPlayer('Tess', { coins: 4 }); }, rent, {}, { paid: 2 }, (t) => t.patchPlayer('Tess', { coins: 1 }), { command: 'rent', reason: 'coins' }, 'rent after all. Why, at the time: The windmill costs 2 coins a day, and you have only 1 coin.'],
    ['buy', (t) => t.patchPlayer('Tess', { coins: 12 }), buy, { book: 'farming' }, { paid: 10 }, away, { command: 'buy', reason: 'noShelf' }, "buy after all. Why, at the time: There's no bookshelf within reach."],
    ['cook', async (t) => { await world(t, { things: [{ id: 'fire pit:1', burnsFor: 9_000_000 }] }); await t.carrying('raw fish', 2); }, cook, {}, { raw: { count: 2 } }, (t) => world(t, { things: [] }), { command: 'cook', reason: 'fireOut' }, 'cook after all. Why, at the time: This fire pit is not lit: there is no wood in it.'],
    ['chop', async () => undefined, chop, {}, { already: false }, away, { command: 'chop', reason: 'none' }, "chop after all. Why, at the time: There's no tree within reach."],
    ['till', async () => undefined, till, { direction: 'south-west' }, { already: false }, away, { command: 'till', reason: 'reach' }, 'till after all. Why, at the time: That cell is out of reach.'],
    ['plant', (t) => t.layOut([plotIn(4, 6, 'bare', 'wheat', 'Tess')]), plant, { crop: 'wheat' }, { already: false }, (t) => t.layOut([plotIn(4, 6, 'sown', 'wheat', 'Tess')]), { command: 'plant', reason: 'none' }, "plant after all. Why, at the time: There's no bare soil within reach."],
    ['water', async (t) => { await t.layOut([plotIn(4, 6, 'sown', 'wheat', 'Tess')]); await t.carrying('water', 2); }, water, {}, { already: false }, (t) => t.carrying(), { command: 'water', reason: 'noWater' }, "water after all. Why, at the time: You're not carrying any water."],
    ['harvest', (t) => t.layOut([plotIn(4, 6, 'ripe', 'wheat', 'Tess')]), harvest, {}, { already: false }, (t) => t.carrying('flour', 1), { command: 'harvest', reason: 'otherKind' }, "harvest after all. Why, at the time: You're carrying 1 flour, and you can carry only one kind of thing at a time."],
    // By a CLI that knows of tools (town-p59).
    ['equip', (t) => t.carrying('wooden axe', 1), equip, { tool: 'wooden axe' }, { did: 'equipped' }, (t) => t.carrying(), { command: 'equip', what: 'wooden axe', count: 1, reason: 'notHeld' }, "equip 1 wooden axe after all. Why, at the time: You're not carrying a wooden axe."],
    ['unequip', (t) => t.patchPlayer('Tess', { belt: [{ kind: 'wooden axe', count: 1 }] }), unequip, { tool: 'wooden axe' }, { did: 'unequipped' }, (t) => t.patchPlayer('Tess', { belt: undefined }), { command: 'unequip', what: 'wooden axe', count: 1, reason: 'notWorn' }, "unequip 1 wooden axe after all. Why, at the time: There's no wooden axe on your belt."],
    ['make', (t) => t.carrying('wood', 4), make, { what: 'wooden axe', count: 2 }, { count: 2 }, away, { command: 'make', what: 'wooden axe', count: 2, reason: 'none' }, "make 2 wooden axes after all. Why, at the time: There's no workbench within reach."],
  ];
  const OF_TOOLS = [equip, unequip, make];
  test.each(ROWS)('%s', async (_what, before, fn, args, answer, between, told, text) => {
    const t = await place(OF_TOOLS.includes(fn) ? TOOLS_CONTRACT : undefined);
    await before(t);
    await t.heard('Tess');
    expect(await t.now('Tess', fn, args)).toMatchObject(answer);
    await between(t);
    await t.engineRun();
    const { events, wake } = await t.heard('Tess');
    const mine = events.filter((e: any) => e.kind === 'notDone');
    expect(mine).toEqual([{ seq: expect.any(Number), at: expect.any(Number), kind: 'notDone', ...told, text: `You did not ${text}`, wakes: true }]);
    expect(wake.reasons.length).toBeGreaterThan(0);
    // Once only.
    await t.engineRun();
    expect(await news(t)).toEqual([]);
  });

  test('every command that is answered at once is covered, and the others tell of it in their own way', () => {
    const covered = Object.entries(COMMANDS).filter(([, def]) => 'answered' in def.args);
    expect(covered.map(([name]) => name).sort()).toEqual(['allow', 'answerTerms', 'bake', 'buy', 'buyTreat', 'buyWare', 'cancelPost', 'changeTerms', 'chop', 'collect', 'cook', 'deposit', 'disallow', 'doJob', 'drop', 'equip', 'feed', 'fetch', 'fill', 'fish', 'forge', 'giveGift', 'grab', 'gut', 'harvest', 'layDown', 'lift', 'make', 'mill', 'mine', 'pick', 'place', 'placeSite', 'plant', 'postJob', 'pourTea', 'price', 'put', 'rent', 'repair', 'saw', 'sell', 'smelt', 'stock', 'takeDown', 'takePost', 'takeUp', 'till', 'unequip', 'unstock', 'unwant', 'want', 'water', 'withdraw', 'woodwork', 'work']);
    // These need a newer CLI: see foods, furniture, and raising, rents, sawing, counters, smithy and upkeep.test.ts in aiTown/, and permissions, jobs, jobPosts and terms.test.ts in api/, and merchant.test.ts; of `lift`, `layDown` and `feed`, 'the body'.
    expect(new Set([...ROWS.map((r) => (r[6] as any).command), 'pick', 'placeSite', 'work', 'takeDown', 'price', 'saw', 'stock', 'unstock', 'want', 'unwant', 'buyWare', 'fill', 'fetch', 'mine', 'smelt', 'forge', 'gut', 'repair', 'woodwork', 'place', 'takeUp', 'allow', 'disallow', 'doJob', 'postJob', 'cancelPost', 'takePost', 'changeTerms', 'answerTerms', 'buyTreat', 'pourTea', 'giveGift', 'lift', 'layDown', 'feed']).size).toBe(covered.length);
  });

  test('asleep by then, or gone from the town, which they are told as they come back', async () => {
    const t = await place();
    await t.carrying('flour', 5);
    await t.now('Tess', sell);
    await t.patchPlayer('Tess', { sleep: { on: 'ground', since: 0 }, energy: { value: 50, level: 1 } });
    await t.engineRun();
    expect(await news(t)).toMatchObject([{ reason: 'asleep', text: 'You did not sell 5 flour after all. Why, at the time: You were asleep.' }]);
    await t.patchPlayer('Tess', { sleep: undefined });
    await t.carrying('flour', 5);
    await t.now('Tess', sell);
    await world(t, { players: [] });
    await t.engineRun();
    await t.now('Tess', join);
    await t.engineRun();
    expect(await news(t)).toMatchObject([{ reason: 'noPlayer', text: 'You did not sell 5 flour after all. Why, at the time: You had left the town.' }]);
  });

  test('nothing is told of a command that is done, of one refused at once, of one nobody was answered, or to an older CLI', async () => {
    const t = await place();
    await t.carrying('flour', 5);
    await t.now('Tess', drop);
    expect(await t.refused(drop)).toBe("You're not carrying anything.");
    // As the release before queued it.
    const [{ engineId }] = t.rows('worldStatus');
    await t.db.insert('inputs', { engineId, number: 1000, name: 'sell', args: { playerId: t.idOf('Tess'), kind: 'flour', count: 5 }, received: Date.now() });
    const refused = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    await t.engineRun();
    expect(refused).toHaveBeenLastCalledWith("Input sell failed: Can't sell: empty");
    expect(await news(t)).toEqual([]);

    const older = await place(COINS_CONTRACT);
    await older.carrying('flour', 5);
    await older.now('Tess', drop);
    await older.carrying();
    await older.engineRun();
    expect(refused).toHaveBeenLastCalledWith("Input drop failed: Can't drop: empty");
    refused.mockRestore();
    expect(older.rows('playerEvents').filter((e) => e.kind === 'notDone')).toEqual([]);
    expect(older.rows('gameEvents').filter((e) => e.kind === 'notDone')).toEqual([]);
  });
});

// What happens today when something goes wrong between a player and the engine (town-gko.5): shown, not
// judged. A test here that fails because the town now does better is to be changed with it.
describe('failure states, as they are (town-gko.5)', () => {
  let clock = 0;
  beforeEach(() => {
    clock = 1_000_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => clock);
  });
  afterEach(() => void jest.restoreAllMocks());

  // Tess at (5, 5) between a stand at (5, 4) and a chest at (5, 6), Theo next to them, and the engine run as
  // it runs in the town: a step a second, each simulating the time since the last one (AbstractGame.runStep).
  const running = async (at: Record<string, { x: number; y: number }> = { Tess: { x: 5, y: 5 }, Theo: { x: 6, y: 5 } }) => {
    const t = await meadow({ stand: [5, 4], chest: [5, 6] }, at, DEALS_CONTRACT);
    const engineOf = async () => await t.db.query('engines').first();
    const ctx = {
      runQuery: (_ref: unknown, args: object) => (loadInputs as any)._handler({ db: t.db }, args),
      runMutation: (_ref: unknown, args: object) => (saveWorld as any)._handler({ db: t.db }, args),
    };
    // `during`: what players send `late` ms into the second that the step then simulates.
    const step = async <T,>(during?: () => Promise<T>, late = 990): Promise<T | undefined> => {
      clock += late;
      const answer = await during?.();
      clock += 1000 - late;
      const { engine, gameState } = await Game.load(t.db as any, t.worldId, (await engineOf()).generationNumber);
      await new Game(engine, t.worldId, gameState).runStep(ctx as any, clock);
      return answer;
    };
    // What the engine made of the last input of a name; nothing reads it but this.
    const outcome = (name: string) => t.rows('inputs').filter((i) => i.name === name).at(-1)?.returnValue;
    const news = async (name: string) => ((await t.heard(name)).events ?? []).filter((e: any) => !['inView', 'outOfView', 'joined', 'arrived', 'passedPlace', 'ateBread', 'chapter'].includes(e.kind));
    const me = async (name = 'Tess') => {
      const { coins, carrying } = (await t.now(name, look)).me;
      return { coins, carrying: carrying ? `${carrying.count} ${carrying.kind}` : null };
    };
    const stored = async (name = 'Tess') => Object.fromEntries((await t.now(name, store)).items.map((i: any) => [i.kind, i.count]));
    // A host's call, taken in by a step.
    const hosted = (fn: any, args: object) => step(() => fn._handler({ db: t.db }, args));
    await step();
    for (const name of Object.keys(at)) await t.heard(name);
    return { ...t, step, hosted, outcome, news, me, stored };
  };
  const failed = (message: string) => ({ kind: 'error', message });

  describe('a character the host deletes', () => {
    const deleted = async (away: boolean) => {
      process.env.HOST_EMAILS = 'host@example.com';
      const t = await running();
      await t.hosted(setStore, { name: 'Tess', wheat: 40 });
      await t.hosted(setCoins, { name: 'Tess', coins: 9 });
      await t.carrying('bread', 2);
      if (!away) await t.now('Tess', trade, { what: 'offer', name: 'Theo', give: [{ what: 'bread', count: 1 }], want: [] });
      else await t.now('Tess', leaveWorld);
      await t.step();
      const tess = t.rows('characters').find((c) => c.name === 'Tess')._id;
      const r = await (hostDo as any)._handler({ db: t.db, scheduler: { runAfter: async () => null } }, { host: 'host@example.com', action: 'deleteCharacter', value: tess });
      expect(r).toEqual({ ok: true, message: 'Deleted Tess.' });
      await t.step();
      return { ...t, tess };
    };

    test.each([['in the town', false], ['away', true]])('%s: their coins and their store are gone', async (_, away) => {
      const t = await deleted(away);
      expect(t.rows('characters').map((c) => c.name)).toEqual(['Theo']);
      const world = await t.db.get(t.worldId);
      expect(world.players).toHaveLength(1);
      expect(world).not.toHaveProperty('stores');
      const page = await t.page();
      expect(page.stores).toEqual([]);
      expect(page.standings).toEqual([{ place: 1, name: 'Theo', coins: 0 }]);
      // What they carried lies where they stood; their offer is over, and the other is told that they left.
      expect(world.stacks).toMatchObject([{ kind: 'bread', count: 2, x: 5, y: 5 }]);
      if (!away) expect((await t.news('Theo')).at(-1)).toMatchObject({ kind: 'tradeOver', how: 'left', by: 'them' });
      expect(world.offers ?? []).toEqual([]);
    });

    test('someone new of the same name does not get their store', async () => {
      const t = await deleted(true);
      await t.joinAs('Tess', { contract: COINS_CONTRACT } as object);
      await t.step();
      await t.patchPlayer('Tess', {});
      const id = t.rows('playerDescriptions').filter((d) => d.name === 'Tess').at(-1).playerId;
      const world = await t.db.get(t.worldId);
      await t.db.patch(t.worldId, { players: world.players.map((p: any) => (p.id === id ? { ...p, position: { x: 5, y: 5 } } : p)) });
      const session = t.rows('sessions').at(-1);
      expect(session.characterId).not.toBe(t.tess);
      expect(await t.stored()).toEqual({ wheat: 0, flour: 0, bread: 0 });
      expect(await t.db.get(t.worldId)).not.toHaveProperty('stores');
    });
  });

  test('sell is two steps: one that fails after the sale is sent answers with an error, and the sale stands; sent again, it sells again', async () => {
    const t = await running();
    await t.carrying('bread', 5);
    const args = { token: 'tat_Tess', contract: COINS_CONTRACT, count: 2 };
    const broken = {
      runMutation: async (_ref: unknown, given: object) => {
        await (sellOrRefuse as any)._handler({ db: t.db }, given);
        throw new Error('the action was cut off');
      },
    };
    const answer = await t.step(() => (sell as any)._handler(broken, args).then(() => 'done', (e: any) => e));
    // No ConvexError: over HTTP the CLI is sent only that the server failed.
    expect(answer).toBeInstanceOf(Error);
    expect([(answer as any).message, (answer as any).data]).toEqual(['the action was cut off', undefined]);
    expect(t.outcome('sell')).toEqual({ kind: 'ok', value: null });
    expect(await t.me()).toEqual({ coins: 10, carrying: '3 bread' });
    expect(t.rows('gameEvents').filter((e) => e.kind === 'sold')).toHaveLength(1);
    // Nothing tells them that it went through.
    expect(await t.news('Tess')).toEqual([]);
    await t.step(() => t.now('Tess', sell, { count: 2 }));
    expect(await t.me()).toEqual({ coins: 20, carrying: '1 bread' });
  });

  describe('a command that the engine refuses after its player was told that it is done', () => {
    // What they are told of it (`notDone`), and that it wakes them.
    const told = async (t: Awaited<ReturnType<typeof running>>) => (await t.news('Tess')).map((e: any) => `${e.kind}: ${e.text}`);
    const not = (what: string, why: string) => `notDone: You did not ${what} after all. Why, at the time: ${why}`;

    test('two at the stand for the last it wants, and a store filled by the command before, are answered rightly: each sees what is queued', async () => {
      const t = await running();
      await t.hosted(setBought, { kind: 'bread', count: 8 });
      await t.carrying('bread', 2);
      await t.carrying('bread', 2, {}, 'Theo');
      const [first, second] = (await t.step(async () => [await t.now('Tess', sell), await t.refused(sell, {}, 'Theo')]))!;
      expect([first.sold, second]).toEqual([2, 'The town has bought all the bread it wants today.']);
      expect(t.outcome('sell')).toEqual({ kind: 'ok', value: null });
      await t.hosted(setStore, { name: 'Tess', wheat: 70 });
      await t.carrying('wheat', 10);
      const [five, none] = (await t.step(async () => [await t.now('Tess', deposit, { count: 5 }), await t.refused(deposit)]))!;
      expect([five.deposited, none]).toEqual([5, 'Your store is full of wheat: 75 is as much as it holds.']);
      expect([await t.stored(), await t.me()]).toMatchObject([{ wheat: 75 }, { carrying: '5 wheat' }]);
    });

    // What the player API does not see coming is what only the engine's own time brings, and a host's commands.
    const walkingOff = async (prepare: (t: Awaited<ReturnType<typeof running>>) => Promise<unknown>, send: (t: Awaited<ReturnType<typeof running>>) => Promise<any>) => {
      const t = await running({ Tess: { x: 5, y: 5 } });
      await prepare(t);
      await t.now('Tess', move, { x: 15, y: 5 });
      const x = async () => (await t.db.get(t.worldId)).players[0].position.x;
      // As they were last saved the stand and the chest are in reach, and within the second no longer.
      while ((await x()) + 0.99 * 0.75 <= 6.5) await t.step();
      expect(Math.round(await x())).toBe(6);
      const before = { ...(await t.me()), stores: (await t.db.get(t.worldId)).stores };
      const answer = await t.step(() => send(t));
      expect(await x()).toBeGreaterThan(6.5);
      return { t, before, after: { ...(await t.me()), stores: (await t.db.get(t.worldId)).stores }, answer };
    };
    const walkers: Array<[string, string, Parameters<typeof walkingOff>[0], Parameters<typeof walkingOff>[1], object, string]> = [
      ['sell', "Can't sell: none", (t) => t.carrying('bread', 5), (t) => t.now('Tess', sell), { sold: 5, coins: 25, holding: null }, not('sell 5 bread', "There's nothing that buys within reach.")],
      ['deposit', "Can't deposit: noStore", (t) => t.carrying('wheat', 5), (t) => t.now('Tess', deposit), { deposited: 5, holding: null }, not('deposit 5 wheat', "There's no store within reach.")],
      ['withdraw', "Can't withdraw: noStore", (t) => t.hosted(setStore, { name: 'Tess', wheat: 9 }), (t) => t.now('Tess', withdraw, { kind: 'wheat' }), { withdrawn: 9, holding: { kind: 'wheat', count: 9 } }, not('withdraw 9 wheat', "There's no store within reach.")],
    ];
    test.each(walkers)('%s, sent while walking out of reach: told that it is done, nothing has moved, and then they are told so', async (name, error, prepare, send, answered, telling) => {
      const { t, before, after, answer } = await walkingOff(prepare, send);
      expect(answer).toMatchObject(answered);
      expect(t.outcome(name)).toEqual(failed(error));
      expect(after).toEqual(before);
      expect(await told(t)).toEqual([telling]);
    });

    test('sell and deposit, as a bread in the arms is eaten up: the sale is refused, and they are told so; the deposit is one less than was told, and that is not a refusal', async () => {
      const eating = async (send: (t: Awaited<ReturnType<typeof running>>) => Promise<any>) => {
        const t = await running();
        await t.patchPlayer('Tess', { carrying: { kind: 'bread', count: 5 }, hunger: { value: 40, level: 1 } });
        await t.now('Tess', eat, { food: 'bread' });
        const left = async () => (await t.db.get(t.worldId)).players[0].eating?.breadLeft;
        do await t.step(); while (((await left()) ?? 0) > 900);
        expect(await left()).toBeGreaterThan(0);
        const answer = await t.step(() => send(t));
        return { t, answer };
      };
      const sale = await eating((t) => t.now('Tess', sell));
      expect(sale.answer).toMatchObject({ sold: 5, coins: 25, holding: null });
      expect(sale.t.outcome('sell')).toEqual(failed("Can't sell: tooMany"));
      expect(await sale.t.me()).toEqual({ coins: 0, carrying: '4 bread' });
      const put = await eating((t) => t.now('Tess', deposit));
      expect(put.answer).toMatchObject({ deposited: 5, store: { count: 5 } });
      expect(put.t.outcome('deposit')).toEqual({ kind: 'ok', value: null });
      expect(await put.t.stored()).toMatchObject({ bread: 4 });
      expect(await told(sale.t)).toEqual([not('sell 5 bread', "You're carrying only 4 bread.")]);
      expect(await told(put.t)).toEqual([]);
    });

    test("the stand's limit reached, a store filled or emptied by a host's command that the player API does not replay: they are told of each", async () => {
      const t = await running();
      await t.hosted(setStore, { name: 'Tess', bread: 3 });
      await t.carrying('wheat', 5);
      const sent = await t.step(async () => {
        await (setBought as any)._handler({ db: t.db }, { kind: 'wheat', count: 20 });
        await (setStore as any)._handler({ db: t.db }, { name: 'Tess', wheat: 75 });
        return [await t.now('Tess', sell, { count: 2 }), await t.now('Tess', deposit), await t.now('Tess', withdraw, { kind: 'bread' })];
      });
      expect(sent).toMatchObject([{ sold: 2, coins: 2 }, { deposited: 3 }, { withdrawn: 3 }]);
      expect(['sell', 'deposit', 'withdraw'].map(t.outcome)).toEqual([failed("Can't sell: enough"), failed("Can't deposit: full"), expect.objectContaining({ kind: 'error' })]);
      expect(await t.me()).toEqual({ coins: 0, carrying: '5 wheat' });
      // The refused sale is kept for the town's own log too.
      expect(t.rows('gameEvents').filter((e) => e.kind === 'saleRefused')).toMatchObject([{ to: [], data: { what: 'wheat', count: 2 } }]);
      expect(await told(t)).toEqual([
        not('sell 2 wheat', 'The town has bought all the wheat it wants today.'),
        not('deposit 3 wheat', 'Your store is full of wheat: 75 is as much as it holds.'),
        not('withdraw 3 bread', "You're carrying 5 wheat, and you can carry only one kind of thing at a time."),
      ]);
    });
  });

  test('a queued command whose plan throws is skipped, and logged, by every request until the engine has taken it in, which skips it too', async () => {
    const t = await running();
    await t.hosted(setCoins, { name: 'Tess', coins: 5 });
    await t.patchPlayer('Theo', { carrying: { kind: 'bread', count: 2 }, energy: { value: 10, level: 1 } });
    // Something for Theo to be woken by; Tess has nothing.
    await t.step(() => t.now('Tess', trade, { what: 'offer', name: 'Theo', give: [{ what: 'coins', count: 1 }], want: [] }));
    const commands = COMMANDS as Record<string, unknown>;
    // As a bug in a command would be; for this test only.
    const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    commands.broken = { args: {}, plan: () => { throw new Error('a bug in a plan'); }, apply: () => undefined };
    try {
      const ask = async (fn: any, args: object = {}, contract = COINS_CONTRACT) => t.on(contract)('Theo', fn, args).then(() => 'answered', (e: any) => (e.data ? `refused: ${e.data}` : e.message));
      const all = async () => ({
        look: await ask(look), character: await ask(character), store: await ask(store),
        observe: await ask(listen, { listener: 'Theo', follow: false, observe: true }),
        drop: await ask(drop, { count: 1 }), sell: await ask(sell, { count: 1 }), moveTo: await ask(moveTo, { target: 'chest' }),
        sleep: await ask(sleep), leaveWorld: await ask(leaveWorld),
      });
      const during = await t.step(async () => {
        const { _id } = await t.db.query('engines').first();
        // Tess's, say. Theo has sent nothing.
        await t.db.insert('inputs', { engineId: _id, number: Math.max(...t.rows('inputs').map((i) => i.number)) + 1, name: 'broken', args: { playerId: t.idOf('Tess') }, received: clock });
        return { all: await all(), quiet: await t.now('Tess', listen, { listener: 'Tess', follow: false, observe: true }).then(() => 'answered'), move: await ask(move, { x: 9, y: 9 }), stop: await ask(stop), older: await ask(look, {}, REST_CONTRACT) };
      });
      const answered = Object.fromEntries(Object.keys(during!.all).map((k) => [k, 'answered']));
      expect(during).toEqual({ all: answered, quiet: 'answered', move: 'answered', stop: 'answered', older: 'answered' });
      expect(errors).toHaveBeenCalledWith(expect.stringMatching(/^Input \S+ \(broken\) failed as it was replayed: a bug in a plan$/));
      // The engine catches it, keeps it with the input, and goes on.
      expect(t.outcome('broken')).toMatchObject({ kind: 'error' });
      // Theo's own, among them that they left the town, went through.
      expect((await t.db.get(t.worldId)).players.map((p: any) => p.id)).toEqual([t.idOf('Tess')]);
      expect(await t.now('Tess', look)).toMatchObject({ me: { inWorld: true, coins: 5 } });
    } finally {
      delete commands.broken;
    }
  });

  describe('an accepted trade that ends otherwise than who accepted it was told is put right, for both', () => {
    const offered = async (coins: number) => {
      const t = await running();
      await t.carrying('bread', 3);
      await t.hosted(setCoins, { name: 'Theo', coins });
      await t.step(() => t.now('Tess', trade, { what: 'offer', name: 'Theo', give: [{ what: 'bread', count: 3 }], want: [{ what: 'coins', count: 10 }] }));
      for (const name of ['Tess', 'Theo']) await t.heard(name);
      const both = async () => [await t.me('Tess'), await t.me('Theo')];
      const texts = async () => Object.fromEntries(await Promise.all(['Tess', 'Theo'].map(async (name) => [name, (await t.news(name)).map((e: any) => `${e.kind}: ${e.text}`)])));
      const accept = () => t.now('Theo', trade, { what: 'accept' });
      return { ...t, both, texts, accept };
    };

    test('told that they traded, and it came to nothing', async () => {
      const t = await offered(12);
      const answer = await t.step(async () => {
        await (setCoins as any)._handler({ db: t.db }, { name: 'Theo', coins: 4 });
        return await t.accept();
      });
      expect(answer).toMatchObject({ did: 'traded', text: 'You gave Tess 10 coins and got 3 fresh bread. You hold 2 coins.' });
      expect(await t.both()).toEqual([{ coins: 0, carrying: '3 bread' }, { coins: 4, carrying: null }]);
      expect(await t.texts()).toEqual({
        Tess: ['tradeOver: Your offer to Theo of 3 fresh bread for 10 coins came to nothing: Theo cannot give what was agreed.'],
        Theo: ["tradeOver: Tess's offer of 3 fresh bread for 10 coins came to nothing: you don't have 10 coins."],
      });
    });

    test('told that it came to nothing, and they traded', async () => {
      const t = await offered(4);
      const answer = await t.step(async () => {
        await (setCoins as any)._handler({ db: t.db }, { name: 'Theo', coins: 12 });
        return await t.accept();
      });
      expect(answer).toMatchObject({ did: 'over', how: 'failed' });
      expect(await t.both()).toEqual([{ coins: 10, carrying: null }, { coins: 2, carrying: '3 bread' }]);
      expect(await t.texts()).toEqual({
        Tess: ['tradeDone: You gave Theo 3 fresh bread and got 10 coins. You hold 10 coins.'],
        Theo: ['tradeDone: You gave Tess 10 coins and got 3 fresh bread. You hold 2 coins.'],
      });
    });

    test('told that they traded, and the offer had lapsed just before: the engine refuses the answer, and the lapse is told to both', async () => {
      const t = await offered(12);
      const { offers } = await t.db.get(t.worldId);
      await t.db.patch(t.worldId, { offers: [{ ...offers[0], left: 500 }] });
      const answer = await t.step(t.accept);
      expect(answer).toMatchObject({ did: 'traded' });
      expect(t.outcome('answerTrade')).toEqual(failed(`No offer ${offers[0].id} to accept`));
      expect(await t.both()).toEqual([{ coins: 0, carrying: '3 bread' }, { coins: 12, carrying: null }]);
      expect(await t.texts()).toEqual({
        Tess: ['tradeOver: Your offer to Theo of 3 fresh bread for 10 coins has lapsed.'],
        Theo: ["tradeOver: Tess's offer of 3 fresh bread for 10 coins has lapsed."],
      });
    });
  });

  test('an offer to someone who has just left the town is refused at once; to one who is walking out of reach, its maker is told that it stands, and then what came of it', async () => {
    const t = await running({ Tess: { x: 5, y: 5 }, Theo: { x: 6.4, y: 5 } });
    await t.carrying('bread', 3);
    const offer = { what: 'offer', name: 'Theo', give: [{ what: 'bread', count: 3 }], want: [] };
    await t.now('Theo', move, { x: 20, y: 5 });
    const answer = await t.step(() => t.now('Tess', trade, offer));
    expect(answer).toMatchObject({ did: 'offered', secondsLeft: 60 });
    expect((await t.now('Tess', look)).me.myOffer).toBeUndefined();
    expect((await t.news('Tess')).filter((e: any) => e.kind.startsWith('trade')).map((e: any) => e.text)).toEqual(['Your offer to Theo of 3 fresh bread for nothing is over: you are no longer within reach of each other.']);
    expect((await t.news('Theo')).filter((e: any) => e.kind.startsWith('trade')).map((e: any) => e.text)).toEqual([]);
    await t.now('Theo', leaveWorld);
    expect(await t.refused(trade, offer)).toBe('Theo is no longer in the town.');
  });
});

describe('the town map has a stand, a board and a chest (town-3fb.9)', () => {
  const KINDS = ['stand', 'board', 'chest'];
  const later: unknown[] = [];
  const scheduler = { runAfter: async (_ms: number, _fn: unknown, args: unknown) => void later.push(args) };
  // The town as it was without them: open ground where they stand.
  const before = () => {
    const map = defaultWorldMap();
    const objectTiles = structuredClone(map.objectTiles);
    for (const t of map.things!.filter((x) => KINDS.includes(x.kind))) for (const [x, y] of t.cells) for (const layer of objectTiles) layer[x][y] = -1;
    return { ...map, objectTiles, things: map.things!.filter((x) => !KINDS.includes(x.kind)) };
  };
  const theThree = (map: any) => map.things.filter((t: any) => KINDS.includes(t.kind)).map((t: any) => [t.id, t.cells]).sort();
  const THREE = [
    ['board:1', [[28, 25], [29, 25]]],
    ['chest:public-house:1', [[76, 4]]],
    ['stand:1', [[36, 25], [37, 25], [38, 25]]],
  ];
  // Tess uses each of them, in front of the stand, on the road by the board and beside the chest.
  const usesAll = async (t: Awaited<ReturnType<typeof town>>) => {
    const now = (fn: any, args: object = {}) => t.as('Tess', fn, { contract: COINS_CONTRACT, ...args });
    const there = { lastInput: Date.now() + 3_600_000 };
    await t.patchPlayer('Tess', { ...there, position: { x: 37, y: 26 }, carrying: { kind: 'wheat', count: 3 } });
    expect(await now(sell, { count: 2 })).toMatchObject({ sold: 2, to: 'stand' });
    await t.engineRun();
    await t.patchPlayer('Tess', { ...there, position: { x: 28, y: 26 } });
    expect(await now(read)).toMatchObject({ kind: 'board' });
    await t.patchPlayer('Tess', { ...there, position: { x: 76, y: 5 }, inside: 'public-house' });
    expect(await now(deposit)).toMatchObject({ deposited: 1, into: 'chest' });
  };

  test('a world made by init has them, with no helper', async () => {
    const { db, rows } = memoryDb();
    await (init as any)._handler({ db, scheduler }, { numAgents: 0 });
    expect(theThree(rows('maps')[0])).toEqual(THREE);
    // Run again, it leaves the world it finds.
    await (init as any)._handler({ db, scheduler }, { numAgents: 0 });
    expect(rows('maps')).toHaveLength(1);
    // The world so made, with a player in it.
    const t = await town([]);
    const { _id, _creationTime, worldId: _worldId, ...map } = rows('maps')[0];
    await t.db.insert('maps', { worldId: t.worldId, ...map });
    await t.joinAs('Tess', { contract: COINS_CONTRACT } as object);
    await t.engineRun();
    await usesAll(t);
  });

  test('a world there was before gets each once from map:refresh, and a second refresh adds nothing', async () => {
    const t = await town([]);
    await t.db.insert('maps', { worldId: t.worldId, ...before() });
    await t.joinAs('Tess', { contract: COINS_CONTRACT } as object);
    await t.engineRun();
    const again = () => (queueRefresh as any)._handler({ db: t.db, scheduler }, {});
    expect(theThree(t.rows('maps')[0])).toEqual([]);
    expect(await again()).toMatchObject({ status: 'queued' });
    expect(await again()).toMatchObject({ status: 'alreadyQueued' });
    await t.engineRun();
    expect(theThree(t.rows('maps')[0])).toEqual(THREE);
    expect(await again()).toEqual({ status: 'unchanged' });
    expect(t.rows('maps')).toHaveLength(1);
    await usesAll(t);
    // The helper is for a map without one.
    await expect((placeStand as any)._handler({ db: t.db }, { x: 30, y: 28 })).rejects.toThrow('The map has a stand of its own');
  });

  test('one a trial had put up is replaced by the one on the map', async () => {
    const t = await town([]);
    await t.db.insert('maps', { worldId: t.worldId, ...before() });
    await (placeStand as any)._handler({ db: t.db }, { x: 34, y: 24 });
    await t.engineRun();
    expect(theThree(t.rows('maps')[0])).toEqual([['stand:trial', [[34, 24]]]]);
    await (queueRefresh as any)._handler({ db: t.db, scheduler }, {});
    await t.engineRun();
    expect(theThree(t.rows('maps')[0])).toEqual(THREE);
  });
});

describe('fishing (town-8lk.1)', () => {
  const RAW = 'raw fish';
  // Tess on the spot, two tiles by the pond, and Theo beside it.
  const pond = async (contract = FISHING_CONTRACT, at: Parameters<typeof meadow>[1] = { Tess: { x: 5, y: 5 }, Theo: { x: 5, y: 7 } }) => {
    const t = await meadow({ board: [20, 20] }, at, contract);
    const water = Number(Object.entries(TILE_CLASS).find(([, c]) => c === 'water.open')![0]);
    const [map] = t.rows('maps');
    const [bgTiles, objectTiles] = [structuredClone(map.bgTiles), structuredClone(map.objectTiles)];
    for (const y of [4, 5, 6, 7]) [bgTiles[0][4][y], objectTiles[0][4][y]] = [water, 1];
    await t.db.patch(map._id, { bgTiles, objectTiles, places: [...map.places, { id: 'pond', name: 'the pond', classId: '', description: '', height: 0, blocksSight: false, cells: [[4, 5]] }], things: [...map.things, { id: 'fishing-spot:1', kind: 'fishing spot', cells: [[5, 5], [5, 6]] }] });
    const as = (name: string, position: { x: number; y: number }) => t.patchPlayer(name, { position });
    const spot = (name = 'Tess') => t.thing('fishing spot', name);
    const me = async (name = 'Tess') => (await t.now(name, look)).me;
    // The next step of the engine takes this long: a catch is due within `ms`.
    const due = async (name = 'Tess', left = 1) => {
      const { players } = await t.db.get(t.worldId);
      const crafting = players.find((p: any) => p.id === t.idOf(name)).crafting;
      await t.patchPlayer(name, { crafting: { ...crafting, left } });
      await t.db.patch((await t.db.query('engines').first())._id, { currentTime: Date.now() - 1000 });
      await t.engineRun();
    };
    return { ...t, at: as, spot, me, due };
  };
  const SEEN = { id: 'fishing-spot:1', kind: 'fishing spot', cells: [[5, 5], [5, 6]] };

  test('a spot in view is shown, with fish when I stand on it; in use, with who fishes there, and without fish for another (criteria 1, 2)', async () => {
    const t = await pond();
    expect(await t.spot()).toMatchObject({ ...SEEN, distance: 0, state: 'free', actions: ['fish'] });
    expect(await t.spot('Theo')).toMatchObject({ ...SEEN, distance: 1, state: 'free', actions: [] });
    expect(await t.now('Tess', fish, { because: 'for supper' })).toEqual({ already: false });
    // At once, and as the engine has taken it in.
    for (const _ of [1, 2]) {
      expect(await t.spot('Theo')).toMatchObject({ state: 'in use', fisher: 'Tess', actions: [] });
      expect(await t.spot()).toMatchObject({ state: 'in use', fisher: 'you', actions: [] });
      expect(await t.now('Tess', fish)).toEqual({ already: true });
      await t.engineRun();
    }
    const tess = (await t.now('Theo', look)).players.find((p: any) => p.name === 'Tess');
    expect(tess).toMatchObject({ activity: 'fishing' });
    expect((await t.me()).doing).toEqual({ kind: 'fishing', text: 'fishing', because: 'for supper' });
    await t.at('Theo', { x: 5, y: 6 });
    expect(await t.refused(fish, {}, 'Theo')).toBe('Tess is fishing here.');
    await t.now('Tess', stop);
    expect(await t.now('Theo', fish)).toEqual({ already: false });
  });

  test('they face the water as they begin (criterion 13)', async () => {
    const t = await pond();
    await t.now('Tess', fish);
    await t.engineRun();
    expect((await t.db.get(t.worldId)).players[0].facing).toEqual({ dx: -1, dy: 0 });
  });

  test('refused away from a spot, with the nearest one in view; with other goods in the arms, and with as much raw fish as they hold (criteria 1, 6)', async () => {
    const t = await pond();
    expect(await t.refused(fish, {}, 'Theo')).toBe("You're not at a fishing spot. Nearest: a fishing spot 1 cell north, by the pond. One fishes standing on it.");
    await t.at('Theo', { x: 35, y: 35 });
    expect(await t.refused(fish, {}, 'Theo')).toBe("You're not at a fishing spot, and none in view.");
    await t.carrying('wheat', 3);
    expect((await t.spot()).actions).toEqual([]);
    expect(await t.refused(fish)).toBe("You're carrying 3 wheat, and what you catch goes into your arms, which hold only one kind of thing at a time. town drop puts it down.");
    await t.carrying(RAW, 5);
    expect((await t.spot()).actions).toEqual([]);
    expect(await t.refused(fish)).toBe('Your arms are full: 5 raw fish is as much as you can carry.');
    await t.carrying(RAW, 4);
    expect((await t.spot()).actions).toEqual(['fish']);
    expect(await t.now('Tess', fish)).toEqual({ already: false });
  });

  test('move to fishing spot ends where one can fish: on the spot, and on its other tile when someone stands on one (criterion 1)', async () => {
    const t = await pond(FISHING_CONTRACT, { Tess: { x: 5, y: 5 }, Theo: { x: 10, y: 10 } });
    const going = await t.now('Theo', moveTo, { target: 'fishing spot' });
    expect(going).toMatchObject({ destination: { x: 5, y: 6 } });
    await t.at('Theo', going.destination);
    await t.patchPlayer('Theo', { pathfinding: undefined });
    expect(await t.now('Theo', fish)).toEqual({ already: false });
  });

  test('each catch is an event that wakes who waits, and so is the end, saying why; the water never told out (criteria 3, 5)', async () => {
    const t = await pond();
    await t.carrying(RAW, 3);
    await t.now('Tess', fish);
    await t.engineRun();
    await t.heard('Tess');
    await t.due();
    const one = await t.heard('Tess');
    expect(one.events).toMatchObject([{ kind: 'caught', what: RAW, count: 4, text: 'You caught a raw fish. You carry 4 raw fish.', wakes: true }]);
    expect(one.wake.reasons.length).toBeGreaterThan(0);
    await t.due();
    expect((await t.heard('Tess')).events.map((e: any) => e.text)).toEqual(['You caught a raw fish. You carry 5 raw fish.', 'You are no longer fishing. You caught 2 raw fish. You carry as much raw fish as you can.']);
    expect(await t.me()).toMatchObject({ carrying: { kind: RAW, count: 5, freshness: 'fresh' } });
    // Nobody else is told of either.
    expect((await t.heard('Theo')).events.filter((e: any) => /caught|fished/.test(e.kind))).toEqual([]);
  });

  test('town stop ends it, and it is told (criteria 3, 5)', async () => {
    const t = await pond();
    await t.now('Tess', fish);
    await t.engineRun();
    await t.heard('Tess');
    await t.now('Tess', stop);
    await t.engineRun();
    expect((await t.heard('Tess')).events).toMatchObject([{ kind: 'fished', count: 0, reason: 'stopped', text: 'You are no longer fishing. You caught no raw fish. You stopped.' }]);
  });

  test('eat refuses raw fish; it is put in the store and taken out, picked up, and offered (criterion 7)', async () => {
    const t = await pond();
    await t.carrying(RAW, 5);
    expect(await t.refused(eat, { food: 'fish' })).toBe("Raw fish can't be eaten.");
    expect(await t.refused(eat)).toBe("Raw fish can't be eaten. There's nothing to eat within reach, and none in view.");
    expect((await t.now('Tess', drop, { count: 2 })).put).toBe(2);
    await t.engineRun();
    await t.at('Theo', { x: 5, y: 6 });
    expect(await t.now('Theo', grab, { kind: 'fish' })).toMatchObject({ taken: 2, holding: { kind: RAW, count: 2 } });
    await t.engineRun();
    const wheat = [{ what: 'coins', count: 1 }];
    expect(await t.now('Tess', trade, { what: 'offer', name: 'Theo', give: [{ what: RAW, count: 1 }], want: wheat })).toMatchObject({ text: 'You offer Theo 1 fresh raw fish for 1 coin.' });
    const chest = await meadow({ chest: [6, 5] }, undefined, FISHING_CONTRACT);
    await chest.carrying(RAW, 5);
    expect(await chest.now('Tess', deposit)).toMatchObject({ kind: RAW, deposited: 5, store: { kind: RAW, count: 5, holds: 15 } });
    await chest.engineRun();
    expect(await chest.now('Tess', withdraw, { kind: RAW, count: 2 })).toMatchObject({ withdrawn: 2, holding: { kind: RAW, count: 2 } });
  });

  test('raw fish can be owed: it is brought to the board, kept there for the other and collected, with nothing special for it (criterion 7)', async () => {
    const t = await pond(FISHING_CONTRACT, { Tess: { x: 20, y: 21 }, Theo: { x: 21, y: 20 } });
    await t.host(startChapter, { score: 'coins' });
    await t.host(setChapterDay, { day: 13 });
    await t.carrying('wheat', 2, {}, 'Theo');
    await t.now('Theo', trade, { what: 'offer', name: 'Tess', give: [{ what: 'wheat', count: 2 }], want: [{ what: RAW, count: 3, by: 20 }] });
    expect((await t.now('Tess', trade, { what: 'accept' })).text).toBe('You got 2 wheat from Theo. You owe Theo 3 raw fish by day 20.');
    await t.engineRun();
    await t.at('Theo', { x: 10, y: 10 });
    await t.carrying(RAW, 3);
    await t.now('Tess', pay, { debt: 1 });
    await t.engineRun();
    const { kept } = await t.db.get(t.worldId);
    expect(kept[0].items).toMatchObject([{ kind: RAW, count: 3 }]);
    // Two town days it is kept, as in a room (criterion 8).
    expect(tickKept(loadKept(structuredClone(kept)), 2 * DAY_MS - 1000)).toEqual([]);
    expect(tickKept(loadKept(structuredClone(kept)), 2 * DAY_MS)).toMatchObject([{ what: 'keptSpoiled', kind: RAW, count: 3 }]);
    await t.at('Theo', { x: 21, y: 20 });
    expect(await t.now('Theo', collect)).toMatchObject({ kind: RAW, count: 3 });
  });

  test('stale raw fish is shown so, and its owner is told as it is gone (criterion 8)', async () => {
    const t = await pond();
    await t.carrying(RAW, 2, { age: 2 * DAY_MS - 1 });
    expect((await t.me()).carrying).toEqual({ kind: RAW, count: 2, freshness: 'stale' });
    await t.heard('Tess');
    await t.db.patch((await t.db.query('engines').first())._id, { currentTime: Date.now() - 1000 });
    await t.engineRun();
    expect((await t.me()).carrying).toBeUndefined();
    expect((await t.heard('Tess')).events.map((e: any) => e.text)).toEqual(['Your raw fish has spoiled.']);
  });

  test('the stand does not buy it (criterion 9)', async () => {
    const t = await meadow({ stand: [5, 4] }, undefined, FISHING_CONTRACT);
    await t.carrying(RAW, 2);
    expect(await t.refused(sell)).toMatch(/^The town does not buy raw fish\./);
  });

  describe('and talking', () => {
    /** The one who walks has come to the other. */
    const arrived = async (t: Awaited<ReturnType<typeof pond>>, who: string, at: { x: number; y: number }) => {
      await t.patchPlayer(who, { position: at, pathfinding: undefined });
      await t.engineRun();
      expect((await t.now('Tess', look)).conversation.state).toBe('talking');
    };
    const doing = async (t: Awaited<ReturnType<typeof pond>>, name = 'Tess') => (await t.me(name)).doing;
    const FAR = { Tess: { x: 5, y: 5 }, Theo: { x: 14, y: 7 } };

    test('who fishes accepts and fishes on: both are told who walks, and what they are doing says so, before the engine has caught up and after', async () => {
      const t = await pond(FISHING_CONTRACT, FAR);
      await t.now('Tess', fish, { because: 'for supper' });
      await t.engineRun();
      await t.now('Theo', invite, { name: 'Tess' });
      await t.engineRun();
      await t.heard('Theo');
      expect(await t.now('Tess', accept)).toMatchObject({ name: 'Theo', text: 'Theo walks over to you, and you go on fishing.' });
      // The spot is theirs still: nobody else is told that it is free.
      expect(await t.spot('Theo')).toMatchObject({ state: 'in use', fisher: 'Tess' });
      await t.engineRun();
      expect(await doing(t)).toEqual({ kind: 'talking', text: 'fishing, and Theo is walking over to talk with you', because: 'for supper' });
      expect((await doing(t, 'Theo')).text).toBe('walking over to talk with Tess');
      expect((await t.heard('Theo')).events.filter((e: any) => e.kind === 'accepted')).toMatchObject([{ text: 'Tess accepted your invite. You walk over to Tess, who goes on fishing.' }]);
      expect(await t.refused(move, { x: 9, y: 9 })).toBe('Theo is walking over to you; town leave first.');
      expect(await t.refused(say, { text: 'hello' })).not.toBe('done');
      expect(await t.refused(wait, { until: 'someone' })).toBe("You can't wait while you're in a conversation. town leave first.");
      await arrived(t, 'Theo', { x: 6, y: 5 });
      expect(await doing(t)).toEqual({ kind: 'talking', text: 'fishing, talking with Theo', because: 'for supper' });
      const seen = (await t.now('Theo', look)).players.find((p: any) => p.name === 'Tess');
      expect(seen).toMatchObject({ status: 'talking', activity: 'fishing', position: { x: 5, y: 5 } });
      // Leaving leaves them at it.
      await t.now('Tess', leaveConversation);
      await t.engineRun();
      expect(await doing(t)).toEqual({ kind: 'fishing', text: 'fishing', because: 'for supper' });
    });

    test('their own invite is accepted: they wait at the spot, are told that they go on, and an older CLI that they can talk from there', async () => {
      const t = await pond(FISHING_CONTRACT, FAR);
      await t.now('Tess', fish);
      await t.now('Tess', invite, { name: 'Theo' });
      expect(await t.spot('Theo')).toMatchObject({ state: 'in use', fisher: 'Tess' });
      await t.engineRun();
      expect((await doing(t)).text).toBe("fishing, waiting for Theo's answer");
      expect(await t.now('Theo', accept)).toMatchObject({ text: 'You walk over to Tess, who goes on fishing.' });
      await t.engineRun();
      const [told] = (await t.heard('Tess')).events.filter((e: any) => e.kind === 'accepted');
      expect(told).toMatchObject({ here: true, text: 'Theo accepted your invite. Theo walks over to you, and you go on fishing.' });
      await arrived(t, 'Theo', { x: 6, y: 5 });
    });

    test('a catch wakes who talks, and a wait for words leaves the fishing be; a wait for something else is refused', async () => {
      const t = await pond();
      await t.now('Tess', fish);
      await t.now('Theo', invite, { name: 'Tess' });
      await t.engineRun();
      expect((await t.now('Tess', accept)).text).toMatch(/you go on fishing/);
      await arrived(t, 'Theo', { x: 6, y: 5 });
      await t.heard('Tess');
      await t.now('Theo', say, { text: 'Any luck?' });
      await t.engineRun();
      expect((await t.heard('Tess')).events.map((e: any) => e.kind)).toContain('message');
      expect(await t.refused(wait, { until: 'someone' })).toBe("You can't wait while you're in a conversation. town leave first.");
      await t.now('Tess', say, { text: 'Not yet.' });
      await t.engineRun();
      expect((await doing(t)).text).toBe('fishing, talking with Theo');
      await t.due();
      expect((await t.heard('Tess')).events.filter((e: any) => e.kind === 'caught')).toMatchObject([{ text: 'You caught a raw fish. You carry 1 raw fish.', wakes: true }]);
      expect(await t.refused(fish)).toBe('You are fishing, which goes on while you talk. To begin anything else, leave the conversation first.');
      // Stopping puts the rod away and leaves the talk.
      await t.now('Tess', stop);
      await t.engineRun();
      expect((await doing(t)).text).toBe('talking with Theo');
    });

    test('both fish: from next to each other they talk; from further off it is refused with what to do, which then works', async () => {
      const both = async (theo: { x: number; y: number }) => {
        const t = await pond(FISHING_CONTRACT, { Tess: { x: 5, y: 5 }, Theo: theo });
        const [map] = t.rows('maps');
        await t.db.patch(map._id, { things: [...map.things, { id: 'fishing-spot:2', kind: 'fishing spot', cells: [[theo.x, theo.y]] }] });
        for (const name of ['Tess', 'Theo']) await t.now(name, fish);
        await t.now('Theo', invite, { name: 'Tess' });
        await t.engineRun();
        return t;
      };
      const near = await both({ x: 6, y: 6 });
      expect((await near.now('Tess', accept)).text).toBe('You can talk from where you are, and you go on fishing and Theo goes on fishing.');
      await near.engineRun();
      for (const name of ['Tess', 'Theo']) expect((await doing(near, name)).text).toMatch(/^fishing, talking with/);

      const far = await both({ x: 9, y: 9 });
      const why = "You can't accept Theo's invite: you are fishing and Theo is fishing, too far apart to talk. One of you has to stop and walk over: town stop, then town accept Theo.";
      expect(await far.refused(accept)).toBe(why);
      // Theirs is there, so an invite of mine would be a yes to it.
      expect(await far.refused(invite, { name: 'Theo' })).toBe(why);
      await far.engineRun();
      expect((await far.now('Tess', look)).invites).toHaveLength(1);
      // Queued one after the other, before the engine has taken in either.
      await far.now('Tess', stop);
      expect((await far.now('Tess', accept, { name: 'Theo' })).text).toBe('You walk over to Theo, who goes on fishing.');
      await far.engineRun();
      await arrived(far, 'Tess', { x: 8, y: 8 });
      expect((await doing(far, 'Theo')).text).toBe('fishing, talking with Tess');

      // What someone out of sight is doing is not told.
      const unseen = await both({ x: 9, y: 9 });
      await unseen.at('Theo', { x: 39, y: 39 });
      expect(await unseen.refused(accept)).toBe("You can't accept Theo's invite: you are fishing, and Theo can't come over now. To walk over yourself: town stop, then town accept Theo.");
    });

    test('someone at work in a room and someone outside it still have no way to each other', async () => {
      const t = await pond(FISHING_CONTRACT, FAR);
      await t.now('Tess', fish);
      await t.now('Theo', invite, { name: 'Tess' });
      await t.engineRun();
      const [map] = t.rows('maps');
      const objectTiles = structuredClone(map.objectTiles);
      for (const [x, y] of [[13, 6], [14, 6], [15, 6], [13, 7], [15, 7], [13, 8], [14, 8], [15, 8]]) objectTiles[0][x][y] = 1;
      await t.at('Theo', { x: 14, y: 7 });
      await t.patchPlayer('Theo', { pathfinding: undefined });
      await t.db.patch(map._id, { objectTiles });
      expect(await t.refused(accept)).toBe("You can't accept Theo's invite: there's no way to walk from here to Theo. town decline Theo");
    });
  });

  test('and eating: the yes leaves the meal be, a meal is offered and begun in the talk, and what is eaten is seen (town-eno.25)', async () => {
    const t = await pond(FISHING_CONTRACT, { Tess: { x: 5, y: 5 }, Theo: { x: 14, y: 7 } });
    const bread = { hunger: { value: 45, level: 1 }, carrying: { kind: 'bread', count: 2 } };
    for (const name of ['Tess', 'Theo']) await t.patchPlayer(name, bread);
    await t.now('Tess', eat, { food: 'bread' });
    await t.engineRun();
    await t.now('Theo', invite, { name: 'Tess' });
    await t.engineRun();
    expect((await t.now('Tess', accept)).text).toBe('Theo walks over to you, and you go on eating bread.');
    await t.engineRun();
    expect((await t.me()).doing.text).toBe('eating bread, and Theo is walking over to talk with you');
    expect(await t.refused(eat, { food: 'bread' })).toBe("You can't eat while someone is walking over to talk with you.");
    await t.patchPlayer('Theo', { position: { x: 6, y: 5 }, pathfinding: undefined });
    await t.engineRun();
    expect((await t.me()).doing.text).toBe('eating bread, talking with Theo');
    await t.db.patch(t.worldId, { stacks: [{ id: 'stack:7,5', kind: 'bread', count: 1, x: 7, y: 5 }] });
    const { me, players, things } = await t.now('Theo', look);
    expect(things.find((s: any) => s.kind === 'bread').actions).toContain('eat bread');
    expect([me.needs.hunger, me.carrying.actions, players.find((p: any) => p.name === 'Tess').activity]).toEqual(['hungry', ['eat bread'], 'eating bread']);
    await t.now('Theo', eat, { food: 'bread' });
    await t.engineRun();
    expect((await t.me('Theo')).doing.text).toBe('eating bread, talking with Tess');
  });

  test('a CLI from before fishing is told nothing of it: no spot, no raw fish, nobody fishing, no events, and no command (criterion 12)', async () => {
    const t = await pond();
    await t.db.patch(t.worldId, { stacks: [{ id: 'stack:5,6', kind: RAW, count: 2, x: 5, y: 6 }] });
    await t.now('Tess', fish);
    await t.engineRun();
    await t.due();
    for (const older of [DEALS_CONTRACT, COINS_CONTRACT, FARMING_CONTRACT]) {
      const as = t.on(older);
      expect(JSON.stringify([await as('Theo', look), await as('Theo', character)])).not.toMatch(/fish/i);
      for (const target of ['fishing spot', 'raw fish']) expect(await as('Theo', moveTo, { target }).then(() => 'done', (e: any) => e.data)).not.toMatch(/a fishing spot|Nearest/);
      expect(await as('Theo', fish).then(() => 'done', (e: any) => e.data)).toBe('Fishing needs a newer town CLI. Update the town CLI.');
      expect(await as('Theo', grab).then(() => 'done', (e: any) => e.data)).not.toMatch(/fish/i);
      const { events } = await as('Tess', listen, { listener: `old ${older}`, follow: false, observe: true });
      expect(JSON.stringify(events)).not.toMatch(/fish/i);
    }
  });

  test('raw fish is not offered to, nor asked of, someone whose CLI does not know of it (criterion 12)', async () => {
    const t = await pond(FISHING_CONTRACT, { Tess: { x: 5, y: 5 }, Theo: { x: 5, y: 6 } });
    await t.now('Theo', leaveWorld);
    await t.engineRun();
    await t.on(DEALS_CONTRACT)('Theo', join);
    await t.engineRun();
    await t.at('Theo', { x: 5, y: 6 });
    await t.carrying(RAW, 2);
    const offer = { what: 'offer', name: 'Theo', give: [{ what: RAW, count: 1 }], want: [] };
    expect(await t.refused(trade, offer)).toBe("Theo can't trade raw fish: their town CLI is older and doesn't know of it.");
    expect(await t.on(DEALS_CONTRACT)('Theo', trade, { ...offer, name: 'Tess' }).then(() => 'done', (e: any) => e.data)).toBe('"raw fish" can\'t be traded. What can be: coins, wheat, flour, bread.');
  });

  test('a host puts a spot by the water for a trial, two tiles of it, and moves it; it blocks nothing', async () => {
    const t = await pond();
    const [map] = t.rows('maps');
    await expect(t.host(placeFishingSpot, { x: 5, y: 5 })).rejects.toThrow('The map has a fishing spot of its own');
    await t.db.patch(map._id, { things: [] });
    await t.host(placeFishingSpot, { x: 5, y: 7 });
    const spots = () => t.rows('maps')[0].things;
    expect(spots()).toEqual([{ id: 'fishing spot:trial', kind: 'fishing spot', cells: [[5, 7], [5, 6]] }]);
    expect(t.rows('maps')[0].objectTiles[0][5][7]).toBe(-1);
    await t.host(placeFishingSpot, { x: 3, y: 5 });
    expect(spots()).toHaveLength(1);
    expect(spots()[0].cells[0]).toEqual([3, 5]);
    await expect(t.host(placeFishingSpot, { x: 12, y: 12 })).rejects.toThrow("A fishing spot can't be put on (12, 12): it is no open ground in the town next to open water");
  });

  test("the town's own log and the host's report count the fish of each character on each town day, and the time they fished (criterion 15)", async () => {
    const t = await pond();
    const from = Date.now() - 1000;
    await t.now('Tess', fish);
    await t.engineRun();
    for (const _ of [1, 2, 3]) await t.due();
    const tess = t.rows('characters').find((c) => c.name === 'Tess')._id;
    expect(t.rows('gameEvents').filter((e) => e.kind === 'fishCaught').map((e) => e.data)).toEqual([1, 2, 3].map(() => ({ kind: 'fishCaught', playerId: t.idOf('Tess'), character: tess, spot: 'fishing-spot:1', count: 1, day: 1 })));
    const r = await (report as any)._handler({ db: t.db }, { from, to: Date.now() + 1000 });
    const of = (name: string) => r.players.find((p: any) => p.name === name);
    expect(of('Tess').days[0]).toMatchObject({ fishCaught: 3 });
    expect(of('Theo').days[0].fishCaught ?? 0).toBe(0);
  });
});

describe('cutting trees, and wood (town-8lk.2)', () => {
  const WOOD = 'wood';
  type Cells = Array<[number, number]>;
  const TREE = { id: 'tree:5,4', kind: 'tree', cells: [[5, 3], [6, 3], [5, 4], [6, 4]] as Cells };
  const FAR = { id: 'tree:15,4', kind: 'tree', cells: [[15, 3], [16, 3], [15, 4], [16, 4]] as Cells };
  // Tess under a tree at the edge of a wood, and Theo off to the side; another tree further east.
  const grove = async (contract = WOOD_CONTRACT, at: Parameters<typeof meadow>[1] = { Tess: { x: 5, y: 5 }, Theo: { x: 9, y: 5 } }) => {
    const t = await meadow({ board: [20, 20], chest: [2, 8] }, at, contract);
    const [map] = t.rows('maps');
    const objectTiles = structuredClone(map.objectTiles);
    for (const [x, y] of [...TREE.cells, ...FAR.cells]) objectTiles[0][x][y] = 1;
    const woods = { id: 'woods', name: 'the woods', classId: 'vegetation.tree', description: '', height: 2, blocksSight: true, cells: TREE.cells };
    await t.db.patch(map._id, { objectTiles, places: [...map.places, woods], things: [...map.things, TREE, FAR] });
    const as = (name: string, position: { x: number; y: number }) => t.patchPlayer(name, { position });
    const told = async (name = 'Tess') => (await t.now(name, look)).things.filter((s: any) => ['tree', 'stump'].includes(s.kind));
    // The engine takes the next step, in which the tree they cut comes down.
    const down = async (name = 'Tess', seed = 7) => {
      const { players } = await t.db.get(t.worldId);
      const crafting = players.find((p: any) => p.id === t.idOf(name)).crafting;
      await t.patchPlayer(name, { crafting: { ...crafting, left: 1, seed } });
      await step();
    };
    const step = async () => {
      await t.db.patch((await t.db.query('engines').first())._id, { currentTime: Date.now() - 1000 });
      await t.engineRun();
    };
    const count = () => t.db.get(t.worldId).then((w: any) => w.stacks.find((s: any) => s.kind === WOOD)?.count);
    return { ...t, at: as, told, down, step, count };
  };

  test('a tree within reach is shown, with chop; cut by someone, with who, and without it; the woods are told as ever (criterion 1)', async () => {
    const t = await grove();
    expect(await t.told()).toMatchObject([{ id: TREE.id, kind: 'tree', state: 'standing', distance: 1, actions: ['chop'] }]);
    // Not of trees farther off, of which there are many.
    expect(await t.told('Theo')).toEqual([]);
    expect((await t.now('Theo', look)).places.map((p: any) => p.name)).toContain('the woods');
    expect(await t.now('Tess', chop, { because: 'for a house' })).toEqual({ already: false });
    await t.at('Theo', { x: 7, y: 4 });
    // At once, and as the engine has taken it in.
    for (const _ of [1, 2]) {
      expect(await t.told('Theo')).toMatchObject([{ state: 'being cut down', chopper: 'Tess', actions: [] }]);
      expect(await t.told()).toMatchObject([{ state: 'being cut down', chopper: 'you', actions: [] }]);
      expect(await t.now('Tess', chop)).toEqual({ already: true });
      await t.engineRun();
    }
    expect((await t.now('Theo', look)).players.find((p: any) => p.name === 'Tess')).toMatchObject({ activity: 'chopping' });
    expect((await t.now('Tess', look)).me.doing).toEqual({ kind: 'chopping', text: 'chopping', because: 'for a house' });
    expect(await t.refused(chop, {}, 'Theo')).toBe('Tess is cutting this tree down.');
    const { players } = await t.db.get(t.worldId);
    expect(players[0].crafting).toMatchObject({ doing: 'chopping', thingId: TREE.id });
    expect(players[0].crafting.left).toBeGreaterThan(CHOP_MS - 5000);
  });

  test('refused with no standing tree in reach, with the nearest in view; and in a conversation (criteria 1, 3)', async () => {
    const t = await grove();
    expect(await t.refused(chop, {}, 'Theo')).toBe("There's no tree within reach. Nearest: a tree 3 cells west, by the woods.");
    await t.at('Theo', { x: 38, y: 38 });
    expect(await t.refused(chop, {}, 'Theo')).toBe("There's no tree within reach, and none in view.");
    await t.host(setTree, { x: 6, y: 3, felled: true });
    await t.engineRun();
    expect(await t.refused(chop)).toBe("There's no tree within reach. Nearest: a tree 10 cells east, by the woods.");
  });

  test('its end is an event that wakes who waits, with how much wood lies there; the wood is picked up from where they stand (criteria 2, 4)', async () => {
    const t = await grove();
    await t.carrying('wheat', 2);
    await t.now('Tess', chop);
    await t.engineRun();
    await t.heard('Tess');
    await t.down();
    const { events, wake } = await t.heard('Tess');
    const count = await t.count();
    expect(count).toBeGreaterThanOrEqual(6);
    expect(count).toBeLessThanOrEqual(14);
    expect(events).toMatchObject([{ kind: 'chopped', count, reason: 'done', text: `You cut the tree down. ${count} wood lies where it stood.`, wakes: true }]);
    expect(wake.reasons.length).toBeGreaterThan(0);
    // A stump, told as one, with the wood on it. Nothing is done with a stump.
    expect(await t.told()).toMatchObject([{ id: TREE.id, kind: 'stump', cells: TREE.cells, actions: [] }]);
    expect((await t.told())[0].state).toBeUndefined();
    const { things, me } = await t.now('Tess', look);
    expect(things.find((s: any) => s.kind === WOOD)).toMatchObject({ count, cells: [[5, 4]], near: { name: 'the woods' } });
    expect(me.carrying).toMatchObject({ kind: 'wheat', count: 2 });
    await t.at('Theo', { x: 4, y: 4 });
    expect(await t.now('Theo', grab, { kind: 'logs' })).toMatchObject({ taken: count, holding: { kind: WOOD, count } });
    // Nobody else was told that it fell.
    expect((await t.heard('Theo')).events.filter((e: any) => /chopped|treeGrew/.test(e.kind))).toEqual([]);
  });

  test('town stop leaves the tree standing, and it is told', async () => {
    const t = await grove();
    await t.now('Tess', chop);
    await t.engineRun();
    await t.heard('Tess');
    await t.now('Tess', stop);
    await t.engineRun();
    expect((await t.heard('Tess')).events).toMatchObject([{ kind: 'chopped', count: 0, reason: 'stopped', text: "You didn't finish cutting the tree down, and it still stands. You stopped." }]);
  });

  test('move to tree ends beside it; to a stump, and across it, once it is felled (criteria 1, 5)', async () => {
    const t = await grove();
    const going = await t.now('Theo', moveTo, { target: 'tree' });
    expect(going).toMatchObject({ kind: 'thing', thingId: TREE.id, gap: 1 });
    await t.at('Theo', { x: 9, y: 5 });
    await t.host(setTree, { x: 5, y: 4, felled: true });
    await t.engineRun();
    expect(await t.now('Theo', moveTo, { target: 'stump' })).toMatchObject({ kind: 'thing', thingId: TREE.id });
    // The ground it stood on is open for the player API and the engine both.
    await t.at('Tess', { x: 5, y: 2 });
    await t.now('Theo', leaveWorld);
    await t.engineRun();
    await t.at('Tess', { x: 5, y: 4 });
    await t.engineRun();
    expect((await t.now('Tess', look)).places[0]).toMatchObject({ name: 'the woods', distance: 0 });
    await t.carrying(WOOD, 3);
    expect((await t.now('Tess', drop)).put).toBe(3);
  });

  test('till refuses a tree and a stump, and tells an older CLI nothing of stumps', async () => {
    const t = await grove();
    expect(await t.refused(till, { direction: 'north' })).toBe('The cell to the north is part of a tree. Only plain grass can be tilled.');
    await t.host(setTree, { x: 5, y: 4, felled: true });
    await t.engineRun();
    expect(await t.refused(till, { direction: 'north' })).toBe('The cell to the north is part of a stump. Only plain grass can be tilled.');
    expect(await t.on(FISHING_CONTRACT)('Tess', till, { direction: 'north' }).then(() => 'done', (e: any) => e.data)).toBe("The cell to the north isn't plain grass. Only plain grass can be tilled.");
  });

  test('who stands on a stump as the tree grows back is moved, and told so (criterion 6)', async () => {
    const t = await grove();
    await t.db.patch(t.worldId, { things: [{ id: TREE.id, felledFor: 1 }] });
    await t.at('Tess', { x: 6, y: 4 });
    await t.heard('Tess');
    await t.step();
    const { players } = await t.db.get(t.worldId);
    expect(TREE.cells).not.toContainEqual([players[0].position.x, players[0].position.y]);
    expect((await t.heard('Tess')).events).toMatchObject([{ kind: 'treeGrew', text: 'A tree grew back where you were, and you were moved to the nearest free ground.', wakes: true }]);
    expect((await t.told())[0]).toMatchObject({ kind: 'tree', state: 'standing' });
  });

  test('wood is kept in the store, up to 45, offered, owed and collected, with nothing special for it; the stand buys it (criterion 4)', async () => {
    const t = await grove(WOOD_CONTRACT, { Tess: { x: 2, y: 9 }, Theo: { x: 3, y: 9 } });
    await t.carrying(WOOD, 15);
    expect(await t.now('Tess', deposit)).toMatchObject({ kind: WOOD, deposited: 15, store: { kind: WOOD, count: 15, holds: 45 } });
    await t.engineRun();
    expect(await t.now('Tess', withdraw, { kind: 'wood', count: 5 })).toMatchObject({ withdrawn: 5, holding: { kind: WOOD, count: 5 } });
    await t.engineRun();
    await t.now('Tess', trade, { what: 'offer', name: 'Theo', give: [{ what: 'logs', count: 5 }], want: [] });
    expect((await t.now('Theo', trade, { what: 'accept' })).text).toBe('You gave Tess nothing and got 5 wood. You hold 0 coins.');
    await t.host(startChapter, { score: 'coins' });
    await t.host(setChapterDay, { day: 13 });
    await t.at('Tess', { x: 20, y: 21 });
    await t.at('Theo', { x: 21, y: 20 });
    await t.carrying('wheat', 2, {}, 'Theo');
    await t.now('Theo', trade, { what: 'offer', name: 'Tess', give: [{ what: 'wheat', count: 2 }], want: [{ what: WOOD, count: 3, by: 20 }] });
    await t.now('Tess', trade, { what: 'accept' });
    await t.engineRun();
    await t.at('Theo', { x: 10, y: 10 });
    await t.carrying(WOOD, 3);
    await t.now('Tess', pay, { debt: 1 });
    await t.engineRun();
    const { kept } = await t.db.get(t.worldId);
    expect(kept[0].items).toEqual([{ kind: WOOD, count: 3 }]);
    expect(tickKept(loadKept(structuredClone(kept)), 100 * DAY_MS)).toEqual([]);
    await t.at('Theo', { x: 21, y: 20 });
    expect(await t.now('Theo', collect)).toMatchObject({ kind: WOOD, count: 3 });

    const market = await meadow({ stand: [5, 4] }, undefined, WOOD_CONTRACT);
    await market.carrying(WOOD, 2);
    expect(await market.refused(eat, { food: 'wood' })).toMatch(/wood/i);
    expect(await market.now('Tess', sell)).toMatchObject({ kind: WOOD, sold: 2, paid: 2, coins: 2 });
  });

  test('a CLI from before it is told nothing of cutting, stumps or wood, and cannot pick wood up; the ground is open to it all the same', async () => {
    const t = await grove();
    await t.now('Tess', chop);
    await t.engineRun();
    for (const older of [FISHING_CONTRACT, DEALS_CONTRACT, COINS_CONTRACT, FARMING_CONTRACT]) {
      expect(JSON.stringify(await t.on(older)('Theo', look))).not.toMatch(/chop|"tree"|cut/i);
    }
    await t.down();
    await t.at('Theo', { x: 7, y: 4 });
    for (const older of [FISHING_CONTRACT, DEALS_CONTRACT, COINS_CONTRACT, FARMING_CONTRACT]) {
      const as = t.on(older);
      expect(JSON.stringify([await as('Theo', look), await as('Theo', character)])).not.toMatch(/chop|stump|"tree"|"wood"/i);
      for (const target of ['tree', 'stump']) expect(await as('Theo', moveTo, { target }).then(() => 'done', (e: any) => e.data)).not.toMatch(/a tree|a stump|Nearest|done/);
      // Part of the name of the woods, as it was before there was wood.
      expect(await as('Theo', moveTo, { target: 'wood' })).toMatchObject({ kind: 'place', name: 'the woods' });
      expect(await as('Theo', chop).then(() => 'done', (e: any) => e.data)).toBe('Cutting trees needs a newer town CLI. Update the town CLI.');
      expect(await as('Theo', grab).then(() => 'done', (e: any) => e.data)).not.toMatch(/wood/i);
      const { events } = await as('Tess', listen, { listener: `old ${older}`, follow: false, observe: true });
      expect(JSON.stringify(events)).not.toMatch(/chop|stump|wood lies/i);
      // To the woods they can still go, and are there on its open ground.
      expect(await as('Theo', moveTo, { target: 'the woods' })).toMatchObject({ already: true });
    }
  });

  test('wood is not offered to, nor asked of, someone whose CLI does not know of it', async () => {
    const t = await grove(WOOD_CONTRACT, { Tess: { x: 5, y: 5 }, Theo: { x: 5, y: 6 } });
    await t.now('Theo', leaveWorld);
    await t.engineRun();
    await t.on(FISHING_CONTRACT)('Theo', join);
    await t.engineRun();
    await t.at('Theo', { x: 5, y: 6 });
    await t.carrying(WOOD, 2);
    const offer = { what: 'offer', name: 'Theo', give: [{ what: WOOD, count: 1 }], want: [] };
    expect(await t.refused(trade, offer)).toBe("Theo can't trade wood: their town CLI is older and doesn't know of it.");
    expect(await t.on(FISHING_CONTRACT)('Theo', trade, { ...offer, name: 'Tess' }).then(() => 'done', (e: any) => e.data)).toBe('"wood" can\'t be traded. What can be: coins, wheat, flour, bread, raw fish.');
  });

  test('a host fells a tree, and has it stand again', async () => {
    const t = await grove();
    await expect(t.host(setTree, { x: 9, y: 9, felled: true })).rejects.toThrow('No tree stands on (9, 9)');
    await expect(t.host(setTree, { x: 5, y: 3, felled: true, wood: 16 })).rejects.toThrow('A tree that is felled leaves 0 to 15 wood');
    await t.host(setTree, { x: 5, y: 3, felled: true, wood: 12 });
    await t.engineRun();
    expect(await t.count()).toBe(12);
    expect((await t.db.get(t.worldId)).things.map((s: any) => s.id)).toEqual([TREE.id]);
    // What the map has saved is as it was: what blocks is worked out from it and from the felled trees.
    expect(t.rows('maps')[0].objectTiles[0][5][4]).toBe(1);
    // The page is sent which trees are felled, with the rest of the world.
    expect((await (worldState as any)._handler({ db: t.db }, { worldId: t.worldId })).world.things).toMatchObject([{ id: TREE.id, felledFor: expect.any(Number) }]);
    await t.host(setTree, { x: 5, y: 3, felled: false });
    await t.engineRun();
    expect((await t.db.get(t.worldId)).things ?? []).toEqual([]);
  });

  test("the town's own log and the host's report count the trees felled and the wood they left, of each character on each town day", async () => {
    const t = await grove();
    const from = Date.now() - 1000;
    await t.now('Tess', chop);
    await t.engineRun();
    await t.down();
    const count = await t.count();
    const tess = t.rows('characters').find((c) => c.name === 'Tess')._id;
    expect(t.rows('gameEvents').filter((e) => e.kind === 'treeFelled').map((e) => e.data)).toEqual([{ kind: 'treeFelled', playerId: t.idOf('Tess'), character: tess, tree: TREE.id, count, day: 1 }]);
    const r = await (report as any)._handler({ db: t.db }, { from, to: Date.now() + 1000 });
    const of = (name: string) => r.players.find((p: any) => p.name === name);
    expect(of('Tess').days[0]).toMatchObject({ trees: { felled: 1, wood: count } });
    expect(of('Theo').days[0].trees).toBeUndefined();
  });
});

describe("the oven's fire (town-8lk.6)", () => {
  // Tess and Theo next to an oven with flour and water in it, and no wood.
  const bakery = async (contract = FIRE_CONTRACT) => {
    const t = await meadow({ oven: [6, 6] }, { Tess: { x: 5, y: 5 }, Theo: { x: 7, y: 7 } }, contract);
    await t.host(setContents, { id: 'oven:1', flour: 5, water: 5 });
    return t;
  };

  test('criteria 12 and 13: out, it says so and baking is refused with that; wood carried is put in, and it is lit and bakes', async () => {
    const t = await bakery();
    expect(await t.thing('oven')).toMatchObject({ state: 'has flour and water', fire: 'out', actions: [] });
    expect(await t.refused(bake)).toBe('This oven is not lit: there is no wood in it.');
    await t.carrying('wood', 2);
    expect((await t.thing('oven')).actions).toEqual(['put']);
    expect(await t.now('Tess', put, { count: 1 })).toEqual({ kind: 'wood', put: 1, into: 'oven', state: 'ready to bake', fire: 'lit', burns: 'up to a quarter of a day', holding: { kind: 'wood', count: 1 } });
    await t.engineRun();
    await t.carrying();
    for (const name of ['Tess', 'Theo']) expect(await t.thing('oven', name)).toMatchObject({ state: 'ready to bake', fire: 'lit', burns: 'up to a quarter of a day', actions: ['bake'] });
    expect(await t.now('Tess', bake)).toEqual({ count: null, already: false });
    await t.engineRun();
    await t.heard('Tess');
    // And it goes out while they bake.
    await t.db.patch(t.worldId, { things: [{ id: 'oven:1', flour: 5, water: 5, burnsFor: 1 }] });
    await t.db.patch((await t.db.query('engines').first())._id, { currentTime: Date.now() - 1000 });
    await t.engineRun();
    expect((await t.heard('Tess')).events).toMatchObject([{ kind: 'baked', count: 0, reason: 'fireOut', text: 'You baked no bread. The fire went out.' }]);
    expect(await t.thing('oven')).toMatchObject({ state: 'has flour and water', fire: 'out' });
  });

  test('criterion 13: wood without flour or water bakes nothing, and what an oven takes is told', async () => {
    const t = await bakery();
    await t.host(setContents, { id: 'oven:1', flour: 0, wood: 1 });
    expect(await t.refused(bake)).toBe('This oven has no flour in it.');
    await t.carrying('wheat', 4);
    expect(await t.refused(put)).toBe("An oven takes only flour, water and wood, and you're carrying 4 wheat. town drop puts it down.");
    await expect(t.host(setContents, { id: 'oven:1', wood: 6 })).rejects.toThrow('oven:1 holds 0 to 5 wood');
  });

  test('criterion 14: the oven cooks no fish, and the fire pit bakes no bread', async () => {
    const t = await meadow({ oven: [6, 6], 'fire pit': [20, 20] }, { Tess: { x: 5, y: 5 }, Theo: { x: 19, y: 19 } }, FIRE_CONTRACT);
    for (const id of ['oven:1', 'fire pit:1']) await t.host(setContents, { id, wood: 2 });
    await t.carrying('raw fish', 2);
    expect(await t.refused(cook)).toBe("There's no fire pit within reach, and none in view.");
    expect(await t.refused(put)).toBe("An oven takes only flour, water and wood, and you're carrying 2 raw fish. town drop puts it down.");
    expect(await t.refused(bake, {}, 'Theo')).toBe("There's no oven within reach, and none in view.");
  });

  test('an older CLI is refused at an oven that is out, and told to update; at one someone lit, it bakes as before; it is told of no fire', async () => {
    for (const older of [WOOD_CONTRACT, DEALS_CONTRACT, FARMING_CONTRACT]) {
      const t = await bakery();
      await t.now('Tess', leaveWorld);
      await t.engineRun();
      const as = t.on(older);
      await as('Tess', join);
      await t.engineRun();
      await t.patchPlayer('Tess', { position: { x: 5, y: 5 }, lastInput: Date.now() + 3_600_000 });
      const oven = async () => (await as('Tess', look)).things.find((x: any) => x.kind === 'oven');
      const outcome = (fn: any, args: object = {}) => as('Tess', fn, args).then(() => 'done', (e: any) => e.data);
      expect(await oven()).toMatchObject({ state: 'has flour and water', actions: [] });
      expect(await outcome(bake)).toBe('This oven is not lit, and lighting it needs a newer town CLI. Update the town CLI.');
      if (older !== WOOD_CONTRACT) {
        await t.carrying('wheat', 1);
        expect(await outcome(put)).toMatch(/^An oven takes only flour and water, and/);
      }
      await t.carrying('flour', 1);
      expect(await as('Tess', put)).toEqual({ kind: 'flour', put: 1, into: 'oven', state: 'has flour and water', holding: null });
      await t.host(setContents, { id: 'oven:1', wood: 1 });
      expect(await oven()).toMatchObject({ state: 'ready to bake', actions: ['bake'] });
      for (const word of ['fire', 'burns']) expect(await oven()).not.toHaveProperty(word);
      expect(await as('Tess', bake)).toEqual({ count: null, already: false });
      // Out before the engine has it: the same sentence, to a CLI that is told of such a thing at all.
      await as('Tess', listen, { listener: older, follow: false, observe: true });
      await t.db.patch(t.worldId, { things: [{ id: 'oven:1', flour: 6, water: 5 }] });
      await t.engineRun();
      const { events } = await as('Tess', listen, { listener: older, follow: false, observe: true });
      expect(events.filter((e: any) => e.kind === 'notDone').map((e: any) => e.text)).toEqual(
        older === FARMING_CONTRACT ? [] : ['You did not bake after all. Why, at the time: This oven is not lit, and lighting it needs a newer town CLI. Update the town CLI.'],
      );
    }
  });
});

describe('the fire pit (town-8lk.3)', () => {
  const PIT = 'fire pit';
  // Tess and Theo on two sides of it, and Ann out of reach.
  const camp = (contract = FIRE_CONTRACT) => meadow({ [PIT]: [6, 6] }, { Tess: { x: 5, y: 5 }, Theo: { x: 7, y: 7 }, Ann: { x: 10, y: 6 } }, contract);
  const OLDER = [WOOD_CONTRACT, FISHING_CONTRACT, DEALS_CONTRACT, COINS_CONTRACT, FARMING_CONTRACT];

  test('criteria 6 and 8: wood carried is put in, which lights it; everyone in view is shown it lit or out, and how long it will burn in words', async () => {
    const t = await camp();
    expect(await t.thing(PIT)).toMatchObject({ kind: PIT, state: 'out', actions: [], near: { name: 'the copse' } });
    expect((await t.thing(PIT)).burns).toBeUndefined();
    await t.carrying('wood', 7);
    expect(await t.thing(PIT)).toMatchObject({ state: 'out', actions: ['put'] });
    expect(await t.now('Tess', put, { count: 1 })).toEqual({ kind: 'wood', put: 1, into: PIT, state: 'lit', burns: 'up to a quarter of a day', holding: { kind: 'wood', count: 6 } });
    // At once, and once the engine has taken it in; from any side, and from further off.
    for (const _ of [1, 2]) {
      for (const name of ['Tess', 'Theo', 'Ann']) expect(await t.thing(PIT, name)).toMatchObject({ state: 'lit', burns: 'up to a quarter of a day' });
      await t.engineRun();
    }
    expect((await t.thing(PIT, 'Ann')).actions).toEqual([]);
    // Someone else, from the other side; and what does not fit stays in the arms.
    await t.carrying('wood', 2, {}, 'Theo');
    expect(await t.now('Theo', put, { kind: 'the fire' })).toMatchObject({ put: 2, burns: 'up to a day', holding: null });
    expect(await t.now('Tess', put)).toMatchObject({ put: 2, burns: 'more than a day', holding: { kind: 'wood', count: 4 } });
    expect(await t.thing(PIT)).toMatchObject({ state: 'lit', actions: [] });
    expect(await t.refused(put)).toBe('Nothing within reach has room for more wood.');
    // No number of logs is told.
    expect(JSON.stringify(await t.thing(PIT))).not.toMatch(/logs|burnsFor/);
  });

  // Tess next to a lit pit with this much raw fish.
  const fireside = async (count = 3, contract = FIRE_CONTRACT) => {
    const t = await camp(contract);
    await t.host(setContents, { id: `${PIT}:1`, wood: 2 });
    await t.carrying('raw fish', count);
    return t;
  };
  // The engine takes the next step, `ms` of game time on from the last.
  const later = async (t: Awaited<ReturnType<typeof camp>>, ms = 1000) => {
    await t.db.patch((await t.db.query('engines').first())._id, { currentTime: Date.now() - ms });
    await t.engineRun();
  };

  test('town-8lk.4, criterion 9: cook puts all the raw fish carried on the fire; what is cooked comes into the arms, and the end is told', async () => {
    const t = await fireside();
    expect(await t.thing(PIT)).toMatchObject({ actions: ['cook'] });
    expect(await t.now('Tess', cook, { because: 'supper' })).toEqual({ count: 3, already: false });
    for (const _ of [1, 2]) {
      const { me } = await t.now('Tess', look);
      expect([me.carrying, me.doing]).toEqual([undefined, { kind: 'cooking', text: 'cooking', because: 'supper' }]);
      expect((await t.now('Theo', look)).players.find((p: any) => p.name === 'Tess')).toMatchObject({ activity: 'cooking' });
      expect(await t.now('Tess', cook)).toEqual({ count: 3, already: true });
      await t.engineRun();
    }
    // Theo too, at the same fire.
    await t.carrying('raw fish', 1, {}, 'Theo');
    expect(await t.now('Theo', cook)).toEqual({ count: 1, already: false });
    await t.engineRun();
    await t.heard('Tess');
    const { crafting } = (await t.db.get(t.worldId)).players[0];
    await t.patchPlayer('Tess', { crafting: { ...crafting, left: 1, raw: { count: 1 }, done: 2 }, carrying: { kind: 'cooked fish', count: 2 } });
    await later(t);
    const { events } = await t.heard('Tess');
    expect(events).toMatchObject([{ kind: 'cooked', count: 3, reason: 'done', text: 'You cooked 3 fish, all you had put on the fire.', wakes: true }]);
    expect((await t.now('Tess', look)).me.carrying).toEqual({ kind: 'cooked fish', count: 3, freshness: 'fresh', actions: ['eat cooked fish'] });
  });

  test('town-8lk.4, criterion 9: refused at a pit that is out, away from one, and without raw fish', async () => {
    const t = await camp();
    await t.carrying('raw fish', 2);
    expect(await t.refused(cook)).toBe('This fire pit is not lit: there is no wood in it.');
    await t.host(setContents, { id: `${PIT}:1`, wood: 2 });
    await t.carrying('wheat', 2);
    expect(await t.refused(cook)).toBe("You're carrying 2 wheat, and only raw fish is cooked here.");
    await t.carrying();
    expect(await t.refused(cook)).toBe("You're not carrying any raw fish.");
    expect(await t.refused(cook, {}, 'Ann')).toBe("There's no fire pit within reach. Nearest: a fire pit 4 cells west, by the copse.");
  });

  test('town-8lk.4: stopped midway, they are told where the raw fish is, at once and once the engine has it', async () => {
    const t = await fireside();
    await t.now('Tess', cook);
    // Before the engine has taken in either.
    await t.now('Tess', stop);
    expect((await t.now('Tess', look)).me.carrying).toMatchObject({ kind: 'raw fish', count: 3 });
    await t.engineRun();
    expect((await t.heard('Tess')).events).toMatchObject([{ kind: 'cooked', count: 0, reason: 'stopped', held: 3, text: 'You cooked no fish. You stopped. You carry the 3 raw fish that were not cooked.' }]);
    await t.now('Tess', cook);
    await t.engineRun();
    const { crafting } = (await t.db.get(t.worldId)).players[0];
    await t.patchPlayer('Tess', { crafting: { ...crafting, raw: { count: 2 }, done: 1 }, carrying: { kind: 'cooked fish', count: 1 } });
    await t.now('Tess', stop);
    const lies = async () => (await t.now('Theo', look)).things.find((x: any) => x.kind === 'raw fish');
    expect(await lies()).toMatchObject({ count: 2, cells: [[5, 5]] });
    await t.engineRun();
    expect(await lies()).toMatchObject({ count: 2, cells: [[5, 5]] });
    expect((await t.heard('Tess')).events).toMatchObject([{ count: 1, lies: 2, text: 'You cooked 1 fish. You stopped. The 2 raw fish that were not cooked lie on the ground where you were.' }]);
  });

  test('town-8lk.4: the fire going out is why it ended', async () => {
    const t = await fireside();
    await t.now('Tess', cook);
    await t.engineRun();
    await t.heard('Tess');
    await t.db.patch(t.worldId, { things: [{ id: `${PIT}:1`, burnsFor: 1 }] });
    await later(t);
    expect((await t.heard('Tess')).events).toMatchObject([{ kind: 'cooked', reason: 'fireOut', text: 'You cooked no fish. The fire went out. You carry the 3 raw fish that were not cooked.' }]);
    expect(await t.thing(PIT)).toMatchObject({ state: 'out' });
  });

  test('town-8lk.4, criterion 10: cooked fish is eaten as bread is; "fish" is the one that can be eaten', async () => {
    const t = await camp();
    const hungry = () => t.patchPlayer('Tess', { hunger: { value: 20, level: 2 } });
    await hungry();
    await t.carrying('cooked fish', 2);
    expect(await t.refused(eat)).toBe('Say what to eat. What works here: town eat cooked fish.');
    expect(await t.now('Tess', eat, { food: 'fish' })).toEqual({ kind: 'cooked fish', already: false });
    expect(await t.now('Tess', eat, { food: 'cooked fish' })).toEqual({ kind: 'cooked fish', already: true });
    await t.engineRun();
    expect((await t.now('Theo', look)).players.find((p: any) => p.name === 'Tess')).toMatchObject({ activity: 'eating cooked fish' });
    await t.heard('Tess');
    await t.patchPlayer('Tess', { eating: { breadLeft: 1, food: 'cooked fish' } });
    await later(t);
    const { events } = await t.heard('Tess');
    expect(events[0]).toMatchObject({ kind: 'ateCookedFish', reason: 'full', text: expect.stringMatching(/^You ate a cooked fish, and you are full\./) });
    expect((await t.now('Tess', character)).feelings.map((f: any) => f.text ?? f).join(' ')).toMatch(/ate a cooked fish/i);
    await hungry();
    await t.carrying('raw fish', 1);
    for (const food of ['fish', 'raw fish']) expect(await t.refused(eat, { food })).toBe("Raw fish can't be eaten.");
    expect(await t.refused(eat, { food: 'cooked fish' })).toBe("You carry no cooked fish, and there's none within reach or in view.");
  });

  test('town-8lk.4, criterion 11: cooked fish is dropped, picked up and traded, and the town buys it (town-b4k.16); the host\'s report counts what was cooked and eaten', async () => {
    const t = await meadow({ stand: [5, 4], chest: [4, 5] }, { Tess: { x: 5, y: 5 }, Theo: { x: 6, y: 5 } }, FIRE_CONTRACT);
    await t.carrying('cooked fish', 5);
    expect(await t.now('Tess', sell, { count: 1 })).toMatchObject({ sold: 1, paid: 2 });
    expect(await t.now('Tess', drop, { count: 1 })).toMatchObject({ put: 1 });
    expect(await t.now('Theo', grab, { kind: 'cooked fish' })).toMatchObject({ taken: 1, holding: { kind: 'cooked fish', count: 1, freshness: 'fresh' } });
    expect(await t.now('Tess', deposit, { count: 1 })).toMatchObject({ deposited: 1, store: { kind: 'cooked fish', count: 1, holds: 15 } });
    await t.engineRun();
    await t.now('Tess', trade, { what: 'offer', name: 'Theo', give: [{ what: 'cooked fish', count: 2 }], want: [] });
    expect((await t.now('Theo', trade, { what: 'accept' })).text).toMatch(/got 2 (fresh )?cooked fish/);

    const own = await fireside(1);
    const from = Date.now() - 1000;
    await own.now('Tess', cook);
    await own.engineRun();
    const { crafting } = (await own.db.get(own.worldId)).players[0];
    await own.patchPlayer('Tess', { crafting: { ...crafting, left: 1 }, hunger: { value: 20, level: 2 } });
    await later(own);
    await own.now('Tess', eat, { food: 'cooked fish' });
    await own.engineRun();
    await own.patchPlayer('Tess', { eating: { breadLeft: 1, food: 'cooked fish' } });
    await later(own);
    const r = await (report as any)._handler({ db: own.db }, { from, to: Date.now() + 1000 });
    expect(r.players.find((p: any) => p.name === 'Tess').days[0].cookedFish).toEqual({ cooked: 1, eaten: 1 });
  });

  test('town-8lk.4: a CLI from before it cannot cook, is told nothing of cooking or cooked fish, cannot pick it up, and is not traded it', async () => {
    const t = await fireside();
    await t.now('Tess', cook);
    await t.engineRun();
    await t.patchPlayer('Ann', { position: { x: 7, y: 5 } });
    await t.db.patch(t.worldId, { stacks: [{ id: 'stack:8,5', kind: 'cooked fish', x: 8, y: 5, count: 2 }] });
    for (const older of OLDER) {
      const as = t.on(older);
      expect(await as('Ann', cook).then(() => 'done', (e: any) => e.data)).toBe('Cooking needs a newer town CLI. Update the town CLI.');
      expect(JSON.stringify([await as('Ann', look), await as('Ann', listen, { listener: `old ${older}`, follow: false, observe: true })])).not.toMatch(/cook/i);
      expect(await as('Ann', grab).then(() => 'done', (e: any) => e.data)).not.toMatch(/cook|done/i);
      expect(await as('Ann', eat, { food: 'cooked fish' }).then(() => 'done', (e: any) => e.data)).not.toMatch(/town eat cooked|carry no|done/);
      expect(await as('Ann', moveTo, { target: 'cooked fish' }).then(() => 'done', (e: any) => e.data)).not.toMatch(/done/);
    }
    const two = await meadow({}, { Tess: { x: 5, y: 5 }, Theo: { x: 5, y: 6 } }, FIRE_CONTRACT);
    await two.now('Theo', leaveWorld);
    await two.engineRun();
    await two.on(WOOD_CONTRACT)('Theo', join);
    await two.engineRun();
    await two.patchPlayer('Theo', { position: { x: 5, y: 6 }, lastInput: Date.now() + 3_600_000 });
    await two.carrying('cooked fish', 2);
    const offer = { what: 'offer', name: 'Theo', give: [{ what: 'cooked fish', count: 1 }], want: [] };
    expect(await two.refused(trade, offer)).toBe("Theo can't trade cooked fish: their town CLI is older and doesn't know of it.");
    expect(await two.on(WOOD_CONTRACT)('Theo', trade, { ...offer, name: 'Tess' }).then(() => 'done', (e: any) => e.data)).toBe('"cooked fish" can\'t be traded. What can be: coins, wheat, flour, bread, raw fish, wood.');
  });

  test('criterion 5: a fire is nowhere but at the pit; and it takes only wood', async () => {
    const t = await camp();
    await t.carrying('wood', 2, {}, 'Ann');
    expect(await t.refused(put, {}, 'Ann')).toBe("There's nothing that takes wood within reach. town drop puts it down.");
    expect(await t.refused(put, { kind: 'campfire' }, 'Ann')).toBe("There's no fire pit within reach. Nearest: a fire pit 4 cells west, by the copse. town drop puts it down.");
    await t.carrying('wheat', 2);
    expect(await t.refused(put)).toBe("A fire pit takes only wood, and you're carrying 2 wheat. town drop puts it down.");
    // One steps up to it, and not onto it.
    expect(await t.now('Ann', moveTo, { target: 'fire pit' })).toMatchObject({ kind: 'thing', thingId: `${PIT}:1`, gap: 1 });
  });

  test('a host puts up what is somebody\'s for a character, by their name; and is told why something can\'t be', async () => {
    const t = await meadow({});
    const tess = t.rows('characters').find((c) => c.name === 'Tess')!._id;
    await t.host(place, { kind: 'smithy', x: 10, y: 10, name: 'Tess' });
    await t.host(place, { kind: 'smithy', x: 20, y: 10, name: 'Tess', site: true });
    // But for what stands in the room of the first.
    expect(t.rows('placed').filter((p) => !p.area)).toMatchObject([
      { id: 'smithy:10,10', owner: { character: tess, name: 'Tess' } },
      { id: 'smithy:20,10', owner: { character: tess, name: 'Tess' }, site: { brought: [], done: 0 } },
    ]);
    const refused: Array<[object, string]> = [
      [{ kind: 'castle', x: 20, y: 20 }, 'Nobody can build a castle. What can be built: fire pit, workbench'],
      [{ kind: 'smithy', x: 20, y: 20 }, "A smithy is somebody's: give their name"],
      [{ kind: 'smithy', x: 20, y: 20, name: 'Nobody' }, 'No character named Nobody'],
      [{ kind: 'smithy', x: 20.5, y: 20, name: 'Tess' }, 'Give whole numbers'],
      [{ kind: 'smithy', x: 12, y: 12, name: 'Tess' }, "Tess's smithy"],
      [{ kind: 'smithy', x: 20, y: 20, gone: true }, 'There is no smithy with its corner on (20, 20)'],
    ];
    for (const [args, why] of refused) await expect(t.host(place, args)).rejects.toThrow(why);
    await t.host(place, { kind: 'smithy', x: 10, y: 10, gone: true });
    expect(t.rows('placed').map((r) => r.id)).toEqual(['smithy:20,10']);
  });

  test('criterion 5: a host puts one up on open grass, and sets its logs; the page is sent it and what is in it; and takes it away again', async () => {
    const t = await meadow({});
    await t.host(place, { kind: PIT, x: 6, y: 6 });
    expect(await t.on(FIRE_CONTRACT)('Tess', look).then((l: any) => l.things.find((x: any) => x.kind === PIT))).toMatchObject({ state: 'out', cells: [[6, 6]] });
    await t.host(setContents, { id: 'fire-pit:6,6', wood: 3 });
    const placed = await (placedNow as any)._handler({ db: t.db }, { worldId: t.worldId });
    expect(placed).toMatchObject([{ id: 'fire-pit:6,6', kind: PIT, x: 6, y: 6, state: { burnsFor: expect.any(Number) } }]);
    await expect(t.host(setContents, { id: 'fire-pit:6,6', wood: 6 })).rejects.toThrow('fire-pit:6,6 holds 0 to 5 wood');
    // Of a map's own too, the ground round it is left free.
    const own = await camp();
    await expect(own.host(place, { kind: PIT, x: 7, y: 6 })).rejects.toThrow("A campfire can't stand there: the gap round it is broken at (6, 6) by a campfire.");
    await t.host(place, { kind: PIT, x: 6, y: 6, gone: true });
    expect(t.rows('placed')).toEqual([]);
    expect((await t.on(FIRE_CONTRACT)('Tess', look)).things.filter((x: any) => x.kind === PIT)).toEqual([]);
  });

  test('its first time in view, what it is; the host\'s report counts the wood put in', async () => {
    const t = await camp();
    const from = Date.now() - 1000;
    await t.carrying('wood', 3);
    const { effects } = await t.now('Tess', listen, { listener: 'Tess', follow: false, observe: true }).then((r: any) => ({ effects: JSON.stringify(r) }));
    expect(effects).toContain('A fire pit burns wood, for anyone to use: next to one, town put puts in the wood you carry, and it is lit while there is wood in it.');
    await t.now('Tess', put);
    await t.engineRun();
    const r = await (report as any)._handler({ db: t.db }, { from, to: Date.now() + 1000 });
    const of = (name: string) => r.players.find((p: any) => p.name === name).days[0];
    expect(of('Tess').woodBurned).toEqual({ [PIT]: 3 });
    expect(of('Theo').woodBurned).toBeUndefined();
  });

  test('a CLI from before it is told nothing of it', async () => {
    const t = await camp();
    await t.host(setContents, { id: `${PIT}:1`, wood: 3 });
    await t.carrying('wheat', 2);
    for (const older of OLDER) {
      const as = t.on(older);
      expect(JSON.stringify([await as('Tess', look), await as('Tess', listen, { listener: `old ${older}`, follow: false, observe: true })])).not.toMatch(/fire|burn/i);
      const no = (fn: any, args: object) => as('Tess', fn, args).then(() => 'done', (e: any) => e.data);
      expect(await no(put, { kind: 'fire pit' })).toBe('"fire pit" is nothing you can put things into.');
      expect(await no(put, {})).toBe("There's nothing that takes wheat within reach. town drop puts it down.");
      expect(await no(moveTo, { target: 'fire pit' })).not.toMatch(/a fire pit|Nearest|done/);
    }
    await t.carrying();
    await t.patchPlayer('Tess', { position: { x: 5, y: 6 } });
    expect(await t.refused(till, { direction: 'east' })).toBe('The cell to the east is part of a fire pit. Only plain grass can be tilled.');
    expect(await t.on(WOOD_CONTRACT)('Tess', till, { direction: 'east' }).then(() => 'done', (e: any) => e.data)).toBe("The cell to the east isn't plain grass. Only plain grass can be tilled.");
  });
});

/** The engine's next step takes this long, and takes in no command: those sent wait for the one after it. */
const elapse = async (t: Awaited<ReturnType<typeof meadow>>, ms: number) => {
  const [engine] = t.rows('engines');
  const { gameState } = await Game.load(t.db as any, t.worldId, engine.generationNumber);
  const now = Date.now();
  const game = new Game({ ...engine, currentTime: now - ms } as any, t.worldId, gameState);
  game.beginStep(now);
  game.tick(now);
  await Game.saveDiff({ db: t.db } as any, t.worldId, game.takeDiff());
};

describe('health (town-0jt.1)', () => {
  const STARVING = { value: 0, level: 2 };
  const starved = (severity: number) => ({ conditions: [conditionAt('starvation', severity)] });
  const things: Record<string, [number, number]> = { stand: [5, 4], chest: [4, 5], 'fishing spot': [5, 5] };
  type T = Awaited<ReturnType<typeof meadow>>;
  // Where someone is put after dying: far from everything.
  let random: jest.SpiedFunction<typeof Math.random>;
  beforeEach(() => void (random = jest.spyOn(Math, 'random').mockReturnValue(0.75)));
  afterEach(() => random.mockRestore());
  const place = (contract = HEALTH_CONTRACT, at?: Parameters<typeof meadow>[1]) => meadow(things, at, contract);
  const player = async (t: T, name = 'Tess') => (await t.db.get(t.worldId)).players.find((p: any) => p.human === saved(t, name)._id);
  const saved = (t: T, name = 'Tess') => t.rows('characters').find((c) => c.name === name);
  const dies = async (t: T, name = 'Tess') => {
    await t.patchPlayer(name, { hunger: { ...STARVING }, body: starved(99.99999) });
    await elapse(t, 1000);
  };

  test('criterion 6: status has the word, by itself and in a wake; during a conversation only weak or dying; the page is sent what they have as it is of the others', async () => {
    const t = await place();
    const words = async () => [(await t.now('Tess', look)).me.needs.health, (await t.now('Tess', character)).health];
    expect(await words()).toEqual(['healthy', { state: 'healthy' }]);
    await t.host(setCondition, { name: 'Tess', kind: 'starvation', severity: 60 });
    expect(await words()).toEqual(['weak', { state: 'weak' }]);
    await t.host(setCondition, { name: 'Tess', kind: 'starvation', severity: 90 });
    expect(await words()).toEqual(['dying', { state: 'dying' }]);
    expect((await t.page()).world.players[0].body).toEqual(starved(90));
    // Theo is told nothing of it.
    expect(JSON.stringify(await t.now('Theo', look))).not.toContain('dying');
    const talk = { id: 'c:50', creator: t.idOf('Tess'), created: 0, numMessages: 0, participants: ['Tess', 'Theo'].map((name) => ({ playerId: t.idOf(name), invited: 0, status: { kind: 'participating', started: 0 } })) };
    await t.db.patch(t.worldId, { conversations: [talk] });
    expect([(await t.now('Tess', look)).me.needs, (await t.now('Theo', look)).me.needs]).toEqual([{ health: 'dying' }, {}]);
    await expect(t.host(setCondition, { name: 'Nobody', kind: 'starvation', severity: 1 })).rejects.toThrow('No player named Nobody in the town');
  });

  test('criterion 6: becoming weak wakes an agent that waits, with the word among its needs; becoming healthy does not', async () => {
    const t = await place();
    await t.heard('Tess');
    await t.host(setHunger, { name: 'Tess', value: 0 });
    await t.patchPlayer('Tess', { body: starved(29.999) });
    await elapse(t, 1000);
    const { events, wake } = await t.heard('Tess');
    expect(events.filter((e: any) => e.kind === 'health')).toMatchObject([{ state: 'weak', was: 'healthy', text: 'You are weak.', wakes: true }]);
    expect(wake.needs).toMatchObject({ hunger: 'starving', health: 'weak' });
    await t.patchPlayer('Tess', { hunger: { value: 100, level: 0 }, body: { conditions: [{ ...starved(40).conditions[0], severity: 25.001 }] } });
    await elapse(t, 1000);
    const better = await t.now('Tess', listen, { listener: 'plain', follow: true, replace: true });
    expect(better.events.filter((e: any) => e.kind === 'health')).toMatchObject([{ state: 'healthy', text: 'You are healthy again.', wakes: false }]);
  });

  test('criterion 5: it stands still while they are out of the town, saved as hunger is, and is there as they come back', async () => {
    const t = await place();
    await t.patchPlayer('Tess', { hunger: { ...STARVING }, body: starved(58) });
    await t.now('Tess', leaveWorld);
    await t.engineRun();
    expect(saved(t)).toMatchObject({ hunger: STARVING, body: starved(58) });
    expect((await t.now('Tess', character)).health).toEqual({ state: 'weak' });
    await elapse(t, DAY_MS * 3);
    await t.now('Tess', join);
    await t.engineRun();
    expect(await player(t)).toMatchObject({ hunger: STARVING, body: starved(58) });
  });

  test('criteria 7 to 10: dying, as its player is told it, and what they have after it; leaving in the same step keeps it', async () => {
    const t = await place();
    await t.host(setStore, { name: 'Tess', wheat: 9 });
    await t.patchPlayer('Tess', { coins: 12, carrying: { kind: 'wheat', count: 3 }, social: { value: 3, level: 2 }, mood: { feelings: [{ kind: 'malnourished' }, { kind: 'ateBread', left: 1e9 }], level: 1 } });
    await t.heard('Tess');
    const before = await player(t);
    await dies(t);
    const { events, wake } = await t.heard('Tess');
    const died = events.find((e: any) => e.kind === 'died');
    expect(died).toEqual({
      seq: expect.any(Number), at: expect.any(Number), kind: 'died', position: { x: 30, y: 30 }, coins: 12, dropped: { kind: 'wheat', count: 3 }, wakes: true,
      text: 'You starved to death. You dropped 3 wheat where you died. The 12 coins you had are gone. Your memories, your store, what the town keeps for you and your debts are as they were. You are in the town again, at (30, 30). Your needs and your body are those of someone new to the town, and what you felt is behind you.',
    });
    expect(wake.needs).toMatchObject({ hunger: 'fine', social: 'fine', energy: 'fine', health: 'healthy' });
    // Their mood is in that sentence: nothing else is told of it.
    expect(events.filter((e: any) => ['mood', 'feeling'].includes(e.kind))).toEqual([]);
    expect((await t.now('Tess', character)).mood).toMatchObject({ state: 'neutral' });
    const { me } = await t.now('Tess', look);
    expect(me).toMatchObject({ playerId: before.id, inWorld: true, position: { x: 30, y: 30 }, coins: 0 });
    // On the ground nearest where they stood: this meadow has the tile of the fishing spot blocked.
    expect((await t.db.get(t.worldId)).stacks).toMatchObject([{ kind: 'wheat', count: 3, x: 6, y: 5 }]);
    expect((await t.db.get(t.worldId)).stores).toMatchObject([{ items: [{ kind: 'wheat', count: 9 }] }]);
    await t.patchPlayer('Tess', { position: { x: 5, y: 5 } });
    expect((await t.now('Tess', store)).items[0]).toMatchObject({ kind: 'wheat', count: 9 });
    // Dead and gone in one step: they come back as after any death, and not to the health they had before it.
    await t.patchPlayer('Tess', { hunger: { ...STARVING }, body: starved(99.99999), coins: 7, lastInput: 0, mood: { feelings: [{ kind: 'sleptOnGround', left: 1e9 }], level: 1 } });
    const [engine] = t.rows('engines');
    const { gameState } = await Game.load(t.db as any, t.worldId, engine.generationNumber);
    const game = new Game({ ...engine, currentTime: Date.now() - 1000 } as any, t.worldId, gameState);
    game.world.players.get(t.idOf('Tess') as any)!.lastInput = Date.now();
    game.tick(Date.now());
    game.handleInput(Date.now(), 'leave', { playerId: t.idOf('Tess') });
    await Game.saveDiff({ db: t.db } as any, t.worldId, game.takeDiff());
    expect(saved(t)).toMatchObject({ coins: 0, hunger: { value: 100 }, energy: { level: 0 }, body: { conditions: [] }, mood: { feelings: [], level: 2 } });
  });

  test('criterion 12: someone in view on an older CLI is told nothing of it, and why their talk is over in what they are told of that', async () => {
    const t = await place();
    await t.on(FIRE_CONTRACT)('Theo', listen, { listener: 'Theo', follow: false, observe: true });
    await t.engineRun();
    const talk = { id: 'c:50', creator: t.idOf('Tess'), created: 0, numMessages: 1, lastMessage: { author: t.idOf('Tess'), timestamp: 5 }, participants: ['Tess', 'Theo'].map((name) => ({ playerId: t.idOf(name), invited: 0, status: { kind: 'participating', started: 0 } })) };
    await t.db.patch(t.worldId, { conversations: [talk] });
    await t.heard('Theo', FIRE_CONTRACT);
    await dies(t);
    const { events } = await t.heard('Theo', FIRE_CONTRACT);
    expect(events.filter((e: any) => ['health', 'died', 'deathSeen'].includes(e.kind))).toEqual([]);
    expect(events.filter((e: any) => e.kind === 'ended')).toMatchObject([{ reason: 'died', by: 'them', byName: 'Tess', reached: 'talking' }]);
    // One whose CLI knows of it is told that too, and both read why nobody hears them.
    expect(await t.refused(say, { text: 'Tess?', messageUuid: 'u' }, 'Theo')).toBe('The conversation with Tess has ended: Tess died. Nobody heard that.');
    await t.patchPlayer('Tess', { position: { x: 5, y: 5 } });
    await t.heard('Theo');
    await t.engineRun();
    await dies(t);
    expect((await t.heard('Theo')).events.filter((e: any) => e.kind === 'deathSeen')).toMatchObject([{ with: { name: 'Tess' }, text: 'Tess died.', direction: 'west', cells: 2, wakes: true }]);
  });

  test('criterion 13: on a CLI from before it a character has no health, is told no word of it and cannot die; what it was is kept for a newer one', async () => {
    const t = await place(FIRE_CONTRACT);
    const older = t.on(FIRE_CONTRACT);
    const newer = t.on(HEALTH_CONTRACT);
    expect((await player(t)).body).toBeUndefined();
    await t.patchPlayer('Tess', { hunger: { ...STARVING } });
    for (let i = 0; i < 3; i++) await elapse(t, DAY_MS);
    expect((await player(t)).body).toBeUndefined();
    expect(t.rows('gameEvents').filter((e) => ['health', 'died', 'death', 'unwell'].includes(e.kind))).toEqual([]);
    expect(JSON.stringify([await older('Tess', look), await older('Tess', character)])).not.toMatch(/health/);
    await expect(t.host(setCondition, { name: 'Tess', kind: 'starvation', severity: 1 })).rejects.toThrow("Tess's CLI doesn't know about health");
    // A newer one gives it, in full; it runs down; then the older one again: it stands still, and is there again after.
    await newer('Tess', listen, { listener: 'new', follow: false });
    await t.engineRun();
    expect((await player(t)).body).toEqual({ conditions: [] });
    await elapse(t, DAY_MS);
    expect((await player(t)).body.conditions[0].severity).toBeCloseTo(53.6, 0);
    await older('Tess', listen, { listener: 'old', follow: false });
    await t.engineRun();
    expect((await player(t)).body).toBeUndefined();
    await elapse(t, DAY_MS * 3);
    expect(saved(t).body.conditions[0].severity).toBeCloseTo(53.6, 0);
    await newer('Tess', listen, { listener: 'newer', follow: false });
    await t.engineRun();
    expect((await player(t)).body.conditions[0].severity).toBeCloseTo(53.6, 0);
    // Likewise by joining with the one and with the other.
    await older('Tess', listen, { listener: 'older', follow: false });
    await t.engineRun();
    await older('Tess', leaveWorld);
    await t.engineRun();
    await older('Tess', join);
    await t.engineRun();
    expect([(await player(t)).body, saved(t).body.conditions[0].severity]).toEqual([undefined, expect.closeTo(53.6, 0)]);
    await older('Tess', leaveWorld);
    await t.engineRun();
    await newer('Tess', join);
    await t.engineRun();
    expect((await player(t)).body.conditions[0].severity).toBeCloseTo(53.6, 0);
  });

  test.each([
    ['sell', sell, {}, { kind: 'flour', count: 5 }, { command: 'sell', what: 'flour', count: 5, reason: 'none' }, "You did not sell 5 flour after all. Why, at the time: There's nothing that buys within reach."],
    ['fish', fish, {}, undefined, { command: 'fish', reason: 'none' }, "You did not fish after all. Why, at the time: You're not at a fishing spot."],
    ['deposit', deposit, {}, { kind: 'flour', count: 5 }, { command: 'deposit', what: 'flour', count: 5 }, "You did not deposit 5 flour after all. Why, at the time: There's no store within reach."],
  ])('a command that waits as its player dies is refused, and they are told so: %s', async (_name, command, args, carrying, told, text) => {
    const t = await place();
    await t.patchPlayer('Tess', { carrying, coins: 2 });
    await t.heard('Tess');
    await t.now('Tess', command, args);
    await dies(t);
    await t.engineRun();
    const { events } = await t.heard('Tess');
    expect(events.filter((e: any) => ['died', 'notDone'].includes(e.kind))).toMatchObject([{ kind: 'died' }, { kind: 'notDone', ...told, text }]);
    const { coins, crafting } = await player(t);
    expect([coins, crafting]).toEqual([0, undefined]);
  });

  test("criterion 15: the host's report has deaths, and the minutes weak and dying, for each character and day", async () => {
    const t = await place();
    const from = Date.now() - 1000;
    await t.patchPlayer('Tess', { hunger: { ...STARVING }, body: starved(80) });
    await elapse(t, 6 * 60_000);
    await elapse(t, 60_000);
    await dies(t);
    await t.db.patch(t.worldId, { clock: { time: DAY_MS - 1 } });
    await elapse(t, 1000);
    const r = await (report as any)._handler({ db: t.db }, { from, to: Date.now() + 1000 });
    const of = (name: string) => r.players.find((p: any) => p.name === name);
    expect([of('Tess').days[0].health, of('Tess').needs.deaths]).toEqual([{ deaths: 1, weakMinutes: 6, dyingMinutes: 1 }, 1]);
    expect([of('Theo').days[0].health, of('Theo').needs.deaths]).toEqual([undefined, 0]);
  });

  test('starting over leaves no health of before', async () => {
    const t = await place();
    await t.now('Tess', leaveWorld);
    await t.now('Theo', leaveWorld);
    await t.engineRun();
    expect(saved(t).body).toBeDefined();
    await (startOver as any)._handler({ db: t.db, scheduler: { runAfter: async () => undefined } }, { confirm: 'forget everything' });
    expect(saved(t).body).toBeUndefined();
  });

  test('a character saved with the health there was before comes in with the stage that matches, and is saved with that alone', async () => {
    const t = await place();
    await t.now('Tess', leaveWorld);
    await t.engineRun();
    await t.db.patch(saved(t)._id, { body: undefined, health: { value: 30, level: 1 }, hunger: { ...STARVING } });
    expect((await t.now('Tess', character)).health).toEqual({ state: 'weak' });
    await t.now('Tess', join);
    await t.engineRun();
    expect((await player(t)).body.conditions).toMatchObject([{ kind: 'starvation', stage: 2 }]);
    await t.now('Tess', leaveWorld);
    await t.engineRun();
    expect([saved(t).health, saved(t).body.conditions.length]).toEqual([undefined, 1]);
  });
});

describe('the body', () => {
  const things: Record<string, [number, number]> = { stand: [5, 4] };
  const place = () => meadow(things, undefined, BODY_CONTRACT);
  const down = { energy: { value: 2, level: 2 }, collapsed: { since: 1 }, body: { conditions: [conditionAt('hypothermia', 70)] } };

  test('what they suffer from is told in words, in status, character and a wake; an older CLI gets the word for their health alone', async () => {
    const t = await place();
    await t.heard('Tess', BODY_CONTRACT);
    await t.host(setCondition, { name: 'Tess', kind: 'hypothermia', severity: 70 });
    const told = [{ name: 'hypothermia', stage: 'severe', from: 'the cold', text: expect.stringMatching(/^Hypothermia, severe, from the cold\. /) }];
    expect([(await t.now('Tess', look)).me.needs.conditions, (await t.now('Tess', character)).conditions]).toEqual([told, told]);
    const older = t.on(HEALTH_CONTRACT);
    expect([(await older('Tess', look)).me.needs, await older('Tess', character)].map((x: any) => [x.conditions, x.health?.state ?? x.health])).toEqual([[undefined, 'weak'], [undefined, 'weak']]);
  });

  test('collapsed, they are refused everything but looking, listening and speaking; someone beside them is offered to carry them, does, and puts them down', async () => {
    const t = await place();
    await t.patchPlayer('Tess', { ...down, position: { x: 5, y: 5 } });
    await t.patchPlayer('Theo', { position: { x: 6, y: 5 } });
    expect((await t.now('Tess', look)).me).toMatchObject({ collapsed: true, needs: { health: 'dying' } });
    const no = 'You have collapsed: you are too weak to stand. You can look, listen and speak, and nothing else.';
    for (const [command, args] of [[move, { x: 9, y: 9 }], [moveTo, { target: 'stand' }], [stop, {}], [eat, {}], [drop, {}], [sleep, {}], [leaveWorld, {}], [lift, {}]] as const) expect(await t.refused(command as any, args, 'Tess')).toBe(no);
    const seen = async (name: string) => (await t.now('Theo', look)).players.find((p: any) => p.name === name);
    expect(await seen('Tess')).toMatchObject({ collapsed: true, actions: expect.arrayContaining(['invite', 'carry']) });
    expect((await seen('Tess')).actions).not.toContain('trade');
    expect(await t.now('Theo', lift, {})).toMatchObject({ did: 'lifted', with: 'Tess', text: expect.stringContaining('half your speed') });
    // At once, and still so when the engine has done it.
    const both = async () => [(await t.now('Theo', look)).me.carries, (await t.now('Tess', look)).me.carriedBy, (await seen('Tess')).carriedBy];
    expect(await both()).toEqual(['Tess', 'Theo', 'you']);
    await t.engineRun();
    expect(await both()).toEqual(['Tess', 'Theo', 'you']);
    expect(await t.refused(drop, {}, 'Theo')).toBe('You are carrying someone, so your hands are full. town put down lays them down.');
    expect(await t.now('Theo', layDown, {})).toMatchObject({ did: 'laidDown', with: 'Tess' });
    await t.engineRun();
    expect(await t.refused(layDown, {}, 'Theo')).toBe('You are not carrying anyone.');
    expect((await t.heard('Tess', BODY_CONTRACT)).events.filter((e: any) => e.kind === 'lifted').map((e: any) => e.text)).toEqual(['Theo picked you up, and is carrying you.', 'Theo put you down.']);
    // They can still ask someone to talk.
    await t.now('Tess', invite, { name: 'Theo' });
  });

  test('someone who came round just before they were picked up is not, and whoever was told that they were is told so', async () => {
    const t = await place();
    await t.patchPlayer('Tess', { ...down, position: { x: 5, y: 5 } });
    await t.patchPlayer('Theo', { position: { x: 6, y: 5 } });
    await t.heard('Theo', BODY_CONTRACT);
    await t.now('Theo', lift, {});
    await t.patchPlayer('Tess', { collapsed: undefined, energy: { value: 100, level: 0 }, body: { conditions: [] } });
    await t.engineRun();
    expect((await t.heard('Theo', BODY_CONTRACT)).events.find((e: any) => e.kind === 'notDone')).toMatchObject({ command: 'lift', reason: 'standing', text: 'You did not pick anyone up after all. Why, at the time: Tess has not collapsed, and nobody on their feet can be carried.' });
  });

  test('nobody on their feet can be carried, nor by someone too weak', async () => {
    const t = await place();
    expect(await t.refused(lift, { name: 'Tess' }, 'Theo')).toBe('Tess has not collapsed, and nobody on their feet can be carried.');
    await t.patchPlayer('Tess', { ...down, position: { x: 5, y: 5 } });
    await t.patchPlayer('Theo', { position: { x: 6, y: 5 }, body: { conditions: [conditionAt('starvation', 70)] } });
    expect(await t.refused(lift, { name: 'Tess' }, 'Theo')).toBe('You are too weak for that: you have severe starvation.');
  });
});

describe('foods (town-eno.9)', () => {
  /** Tess and Theo by a bush, an oven and a fire pit; an older CLI is Theo's when asked for with `older`. */
  const kitchen = async (things: object[] = []) => {
    const t = await meadow({ 'berry bush': [4, 4], oven: [5, 4], 'fire pit': [6, 4] }, undefined, FOODS_CONTRACT);
    await t.db.patch(t.worldId, { things });
    const older = t.on(HEALTH_CONTRACT);
    const refusedOlder = (fn: any, args: object = {}) => older('Tess', fn, args).then(() => 'done', (e: any) => e.data);
    const saved = async () => (await t.db.get(t.worldId)).players.find((p: any) => p.id === t.idOf('Tess'));
    return { ...t, older, refusedOlder, saved };
  };

  test('pick takes berries off a bush into the arms, answered before the engine and after; "berries" to eat are the bush\'s (criterion 5)', async () => {
    const t = await kitchen();
    expect((await t.thing('berry bush')).actions).toEqual(['eat berries', 'pick']);
    expect(await t.now('Tess', pick, { count: 1 })).toEqual({ kind: 'berries', taken: 1, told: '1 berry', holding: { kind: 'berries', count: 1, told: '1 berry', freshness: 'fresh' }, state: 'berries' });
    expect(await t.now('Tess', pick)).toMatchObject({ taken: 1, holding: { count: 2 }, state: 'bare' });
    expect(await t.refused(pick)).toBe('This berry bush is bare. No other berry bush with berries is in view. Try further afield: walk on and look again.');
    await t.engineRun();
    expect([(await t.saved()).carrying, (await t.thing('berry bush')).state]).toEqual([expect.objectContaining({ kind: 'berries', count: 2 }), 'bare']);
    await t.carrying('wheat', 3);
    await t.db.patch(t.worldId, { things: [] });
    expect((await t.thing('berry bush')).actions).toEqual(['eat berries']);
    expect(await t.refused(pick)).toBe("You're carrying 3 wheat, and you can carry only one kind of thing at a time. town drop puts it down.");
  });

  test('a pick answered as done that the engine then refuses is told to them (town-gko.5)', async () => {
    const t = await kitchen();
    await t.heard('Tess');
    expect(await t.now('Tess', pick)).toMatchObject({ taken: 2 });
    await t.patchPlayer('Tess', { position: { x: 20, y: 20 } });
    await t.engineRun();
    const [told] = (await t.heard('Tess')).events.filter((e: any) => e.kind === 'notDone');
    expect(told).toMatchObject({ command: 'pick', what: 'berries', count: 2, reason: 'none', text: "You did not pick 2 berries after all. Why, at the time: There's no berry bush within reach." });
  });

  test('"move to berries" is to a bush with some, and with none in view to a stack of picked ones', async () => {
    const t = await kitchen();
    const lies = { id: 'stack:7,7', kind: 'berries', count: 2, x: 7, y: 7 };
    await t.db.patch(t.worldId, { stacks: [lies] });
    expect(await t.now('Tess', moveTo, { target: 'berries' })).toMatchObject({ thingId: 'berry bush:1' });
    await t.db.patch(t.worldId, { things: [{ id: 'berry bush:1', berries: 0, bareFor: 600_000 }] });
    expect(await t.now('Tess', moveTo, { target: 'berries' })).toMatchObject({ thingId: 'stack:7,7' });
  });

  const LIT = { burnsFor: 9_000_000 };
  const oven = (more: object = {}) => ({ id: 'oven:1', ...LIT, ...more });
  const pit = (more: object = {}) => ({ id: 'fire pit:1', ...LIT, ...more });
  const some = (...kinds: string[]) => ({ holds: kinds.map((kind) => ({ kind, count: 2 })) });

  test('look offers each food that could be made now by name; with several, one has to be named (criteria 6, 7)', async () => {
    const t = await kitchen([oven({ flour: 3, water: 3, ...some('pumpkin') }), pit({ ...some('potato') })]);
    expect(await t.thing('oven')).toMatchObject({ state: 'free', fire: 'lit', holds: ['flour', 'water', 'pumpkin'], actions: ['bake bread', 'bake pumpkin pie'] });
    expect(await t.thing('fire pit')).toMatchObject({ holds: ['potato'], actions: ['cook baked potato'] });
    expect(await t.refused(bake)).toBe('Say what to bake. What can be made here now: town bake bread, town bake pumpkin pie.');
    // With one possible, no name is needed.
    expect(await t.now('Tess', cook, { count: 1 })).toEqual({ food: 'baked potato', count: 1, told: '1 baked potato', already: false });
    await t.engineRun();
    expect(await t.now('Tess', cook)).toMatchObject({ food: 'baked potato', already: true });
    expect((await t.saved()).crafting).toMatchObject({ doing: 'cooking', makes: 'baked potato', count: 1 });
    expect(await t.now('Tess', bake, { food: 'Pumpkin Pie' })).toMatchObject({ food: 'pumpkin pie', count: null, already: false });
    await t.engineRun();
    expect((await t.saved()).crafting).toMatchObject({ doing: 'baking', makes: 'pumpkin pie' });
    expect(await t.thing('oven')).toMatchObject({ state: 'baking', holds: ['flour', 'water', 'pumpkin'] });
    await t.patchPlayer('Theo', { position: { x: 6, y: 5 } });
    expect(await t.refused(bake, { food: 'bread' }, 'Theo')).toBe('Tess is baking at this oven.');
  });

  test('what cannot be made is refused in words that give no recipe', async () => {
    const t = await kitchen([oven({ flour: 3, water: 3 }), pit()]);
    expect(await t.refused(bake, { food: 'fish tacos' })).toBe('What is in this oven does not make fish tacos.');
    expect(await t.refused(cook, { food: 'baked potato' })).toBe('What is in this fire pit does not make baked potato.');
    expect(await t.refused(cook)).toBe("There's nothing to cook here now: not in this fire pit, and not in your arms.");
    expect(await t.refused(bake, { food: 'stone' })).toBe('You can\'t bake "stone". What can be: bread, fish tacos, blueberry muffin, pumpkin pie.');
    await t.carrying('pumpkin', 2);
    expect(await t.refused(bake, { food: 'bread' })).toContain("You're carrying 2 pumpkin");
    // Raw fish is cooked from the arms still.
    await t.carrying('raw fish', 2);
    expect((await t.thing('fire pit')).actions).toEqual(['cook raw fish']);
    // All of it is on the fire, so of a count asked for nothing is said: `count` is how many were asked for, as it is of any food.
    const fish = { food: 'cooked fish', count: null, raw: { kind: 'raw fish', count: 2, told: '2 raw fish', freshness: 'fresh' } };
    expect(await t.now('Tess', cook, { food: 'raw fish', count: 1 })).toEqual({ ...fish, already: false });
    await t.engineRun();
    expect(await t.now('Tess', cook)).toEqual({ ...fish, already: true });
  });

  test('goods are put into either, and the end of making is told with the food', async () => {
    const t = await kitchen([oven(), pit({ holds: [{ kind: 'potato', count: 1 }] })]);
    // Both take wood, once there is room for it.
    const low = await kitchen([oven({ burnsFor: 1 }), pit({ burnsFor: 1 })]);
    await low.carrying('wood', 1);
    expect(await low.refused(put)).toMatch(/oven.*fire pit|fire pit.*oven/);
    await t.carrying('pumpkin', 2);
    expect(await t.now('Tess', put, { kind: 'oven' })).toMatchObject({ kind: 'pumpkin', put: 2, into: 'oven', state: 'free', holds: ['pumpkin'] });
    await t.now('Tess', cook);
    await t.engineRun();
    await t.heard('Tess');
    await elapse(t, 40_000);
    const [told] = (await t.heard('Tess')).events.filter((e: any) => e.kind === 'cooked');
    expect(told).toMatchObject({ food: 'baked potato', count: 1, reason: 'ranOut', text: 'You cooked 1 baked potato. There is not enough left for another.' });
  });

  test('to an older CLI the oven is for bread and the pit for fish, whatever else is in them', async () => {
    const t = await kitchen([oven({ flour: 3, water: 3, ...some('pumpkin') }), pit(some('potato'))]);
    const of = async (kind: string) => (await t.older('Tess', look)).things.find((x: any) => x.kind === kind);
    expect(await of('oven')).toMatchObject({ state: 'ready to bake', actions: ['bake'] });
    expect(await of('fire pit')).toMatchObject({ actions: [] });
    expect([await of('oven'), await of('fire pit')].some((x) => 'holds' in x)).toBe(false);
    expect(await t.refusedOlder(cook)).toBe("You're not carrying any raw fish.");
    expect(await t.older('Tess', bake, { count: 1 })).toEqual({ count: 1, already: false });
    await t.patchPlayer('Theo', { carrying: { kind: 'cooked fish', count: 1 } });
    expect(await t.older('Theo', put, { kind: 'oven' }).catch((e: any) => e.data)).not.toMatch(/berries|pumpkin/);
  });

  test('"eat berries" is of the picked ones where there are some, else at the bush (criterion 5)', async () => {
    const t = await kitchen();
    for (const name of ['Tess', 'Theo']) await t.patchPlayer(name, { hunger: { value: 30, level: 1 } });
    await t.carrying('berries', 2);
    const { me, things } = await t.now('Tess', look);
    expect([me.carrying.actions, things.find((x: any) => x.kind === 'berry bush').actions]).toEqual([['eat berries'], ['eat berry bush', 'pick']]);
    expect(await t.refused(eat)).toBe('Say what to eat. What works here: town eat berries, town eat berry bush.');
    expect(await t.now('Tess', eat, { food: 'berries' })).toEqual({ kind: 'berries', already: false });
    expect(await t.now('Tess', eat, { food: 'berries' })).toEqual({ kind: 'berries', already: true });
    await t.engineRun();
    expect((await t.now('Tess', look)).me.eating).toEqual({ kind: 'berries' });
    await t.heard('Tess');
    await elapse(t, 6_000);
    const [told] = (await t.heard('Tess')).events.filter((e: any) => e.kind === 'ateFood');
    expect(told).toMatchObject({ food: 'berries', reason: 'full', text: 'You ate some berries, and you are still hungry.' });
    expect('feelingText' in told).toBe(false);
    // An older CLI means the bush.
    expect(await t.older('Tess', eat, { food: 'berries' })).toMatchObject({ kind: 'berry bush', already: false });
  });

  test('a food eaten is told with its feeling, and seen by others as what it is', async () => {
    const t = await kitchen();
    await t.patchPlayer('Tess', { hunger: { value: 30, level: 1 }, mood: { feelings: [], level: 2 }, carrying: { kind: 'pumpkin pie', count: 1 } });
    await t.now('Tess', eat, { food: 'pumpkin pie' });
    await t.engineRun();
    const seen = async (as: any) => (await as('Theo', look)).players.find((p: any) => p.name === 'Tess').activity;
    expect([await seen(t.now), await seen(t.older)]).toEqual(['eating pumpkin pie', undefined]);
    await t.heard('Tess');
    await elapse(t, 6_000);
    const [told] = (await t.heard('Tess')).events.filter((e: any) => e.kind === 'ateFood');
    const lift = 'You ate a pumpkin pie: it lifts your mood somewhat.';
    expect(told).toMatchObject({ food: 'pumpkin pie', text: `You ate a pumpkin pie, and you are full. ${lift}`, feelingText: lift });
  });

  test('a food had a lot of is told so with the meal, without numbers or what would do more; an older CLI is told of the meal (town-eno.3)', async () => {
    const eats = async (level: number, contract?: string) => {
      const t = await kitchen();
      await t.patchPlayer('Tess', { hunger: { value: 30, level: 1 }, mood: { feelings: [], level: 2, foodWear: [{ food: 'bread', level, left: DAY_MS }] }, carrying: { kind: 'bread', count: 1 } });
      await t.now('Tess', eat, { food: 'bread' });
      await t.engineRun();
      await t.heard('Tess', contract);
      await elapse(t, 6_000);
      return (await t.heard('Tess', contract)).events.filter((e: any) => e.kind === 'ateBread')[0];
    };
    const less = "You've had a lot of bread lately, and it lifts your spirits less.";
    const nothing = "You've had a lot of bread lately, and it does nothing for your spirits.";
    const meal = 'You ate a bread, and you are full.';
    expect(await eats(1)).toMatchObject({ worn: 'less', wornText: less, text: `${meal} ${less}` });
    expect(await eats(3)).toMatchObject({ worn: 'nothing', wornText: nothing, text: `${meal} ${nothing}` });
    const old = await eats(1, HEALTH_CONTRACT);
    expect([old.text, 'worn' in old, 'moodText' in old]).toEqual([meal, false, false]);
  });

  test('the stand buys the foods, and names to an older CLI only what it knows (criterion 10)', async () => {
    const t = await meadow({ stand: [5, 4] }, undefined, FOODS_CONTRACT);
    const bought = async (as: any) => (await as('Tess', look)).things.find((x: any) => x.kind === 'stand').buys.map((b: any) => b.kind);
    expect(await bought(t.on(HEALTH_CONTRACT))).toEqual(['wheat', 'flour', 'bread', 'cooked fish', 'wood']);
    // All but the ore.
    expect(await bought(t.now)).toHaveLength(13);
    await t.carrying('pumpkin pie', 4);
    expect(await t.now('Tess', sell)).toMatchObject({ kind: 'pumpkin pie', sold: 3, paid: 36, unsold: 1 });
    await t.engineRun();
    await t.carrying('fish stew', 1, STALE);
    expect(await t.refused(sell)).toContain('The town does not buy stale fish stews.');
  });

  test('a count of goods comes with its words, in look and in every reply that moves goods; an older CLI is told the numbers alone', async () => {
    const run = async (contract: string) => {
      const t = await meadow({ stand: [5, 4], chest: [4, 4] }, undefined, contract);
      const stacks = [{ id: 'stack:5,5', kind: 'wheat', count: 1, x: 5, y: 5 }, { id: 'stack:4,5', kind: 'potato', count: 18, x: 4, y: 5 }];
      await t.db.patch(t.worldId, { stacks });
      return { t, does: (fn: any, args: object = {}) => t.now('Tess', fn, args) };
    };
    const { t, does } = await run(FIELDS_CONTRACT);
    expect(await t.thing('potato')).toMatchObject({ count: 18, told: '18 potatoes' });
    expect((await t.thing('stand')).buys).toEqual(expect.arrayContaining([{ kind: 'potato', price: 1, wants: 15, told: '15 potatoes' }]));
    expect(await does(grab, { kind: 'potato', count: 3 })).toEqual({ kind: 'potato', taken: 3, told: '3 potatoes', left: 15, holding: { kind: 'potato', count: 3, told: '3 potatoes' } });
    expect((await does(look)).me.carrying).toMatchObject({ told: '3 potatoes' });
    expect(await does(deposit, { count: 1 })).toMatchObject({ deposited: 1, told: '1 potato', store: { count: 1, told: '1 potato' }, holding: { told: '2 potatoes' } });
    expect((await does(store)).items).toEqual(expect.arrayContaining([{ kind: 'potato', count: 1, told: '1 potato', holds: 75 }, { kind: 'pumpkin', count: 0, told: '0 pumpkins', holds: 75 }]));
    expect(await does(withdraw, { kind: 'potato' })).toMatchObject({ withdrawn: 1, told: '1 potato' });
    expect(await does(sell, { count: 1 })).toMatchObject({ sold: 1, told: '1 potato' });
    expect(await does(leaveWorld)).toMatchObject({ dropped: { kind: 'potato', count: 2, told: '2 potatoes' } });

    const older = await run(HEALTH_CONTRACT);
    expect(await older.does(grab)).toEqual({ kind: 'wheat', taken: 1, left: 0, holding: { kind: 'wheat', count: 1 } });
    expect(JSON.stringify([await older.does(look), await older.does(store), await older.does(drop)])).not.toContain('"told"');
  });

  test('at first sight an oven is explained without what bread is made of, which the cooking book sells; an older CLI is told it (town-0jt.2)', async () => {
    const explained = async (contract: string) => {
      const t = await kitchen();
      const world = await t.db.get(t.worldId);
      const id = t.idOf('Tess');
      await appendEvents(t.db as any, t.worldId, [makeEvent({ kind: 'fainted', playerId: id, wakesIn: 1 }, [id])], () => world.players[0].human, scorer(t.db as any, t.worldId, world, Date.now()));
      return (await t.heard('Tess', contract)).wake.effects.find((e: string) => e.startsWith('An oven'));
    };
    expect(await explained(FOODS_CONTRACT)).toBe(
      'An oven bakes bread and other foods while it is lit, and it is lit while there is wood in it: next to one, town put loads what they are made of, or the wood you carry, and town bake <food> bakes. It is rented by the day: next to it, town rent pays 4 coins to bake there until morning.',
    );
    expect(await explained(HEALTH_CONTRACT)).toMatch(/^An oven bakes bread, one flour and one water each/);
  });

  test('an older CLI is told nothing of picking and can do none of it', async () => {
    const t = await kitchen();
    await t.db.patch(t.worldId, { stacks: [{ id: 'stack:5,5', kind: 'berries', count: 2, x: 5, y: 5 }] });
    const seen = await t.older('Tess', look);
    expect(seen.things.map((x: any) => [x.kind, x.actions])).toEqual(expect.arrayContaining([['berry bush', ['eat berries']]]));
    expect(JSON.stringify(seen)).not.toMatch(/"berries","count"|pick/);
    expect(await t.refusedOlder(pick)).toBe('Picking berries needs a newer town CLI. Update the town CLI.');
  });
});

describe('renting the windmill and the oven (town-0jt.3)', () => {
  const mills = async () => {
    const t = await meadow({ windmill: [5, 4], oven: [6, 6] }, { Tess: { x: 5, y: 5 }, Theo: { x: 6, y: 5 } }, ECONOMY_CONTRACT);
    await t.db.patch(t.worldId, { rents: undefined, things: [readyOven({ flour: 5, water: 5 })] });
    await t.carrying('wheat', 3);
    return t;
  };

  test('look tells the fee and whether I have paid; work is refused with the fee until then, and goes on after, before the engine has caught up and after (criteria 2, 4, 7)', async () => {
    const t = await mills();
    expect(await t.thing('windmill')).toMatchObject({ actions: [], rent: { price: 2, paid: false, text: '2 coins a day, not paid for today' } });
    expect(await t.refused(mill)).toBe('The windmill is rented by the day: town rent, 2 coins.');
    expect(await t.refused(bake, {}, 'Theo')).toBe('The oven is rented by the day: town rent, 4 coins.');
    expect(await t.refused(rent)).toBe('The windmill costs 2 coins a day, and you have none.');
    await t.patchPlayer('Tess', { coins: 9 });
    await t.patchPlayer('Theo', { coins: 4 });
    expect((await t.thing('windmill')).actions).toEqual(['rent']);
    expect(await t.now('Tess', rent)).toEqual({ did: 'rented', kind: 'windmill', paid: 2, coins: 7, text: 'You paid 2 coins. You can mill here until morning.' });
    const after = async () => [await t.thing('windmill'), await t.thing('windmill', 'Theo')].map((x: any) => [x.rent.paid, x.actions]);
    expect(await after()).toEqual([[true, ['mill']], [false, ['rent']]]);
    await t.engineRun();
    expect(await after()).toEqual([[true, ['mill']], [false, ['rent']]]);
    expect(await t.now('Tess', mill)).toEqual({ count: 3, told: '3 wheat', already: false });
    // The other thing in reach is the next to be paid for.
    expect(await t.now('Tess', rent)).toMatchObject({ kind: 'oven', paid: 4, coins: 3, text: 'You paid 4 coins. You can bake here until morning.' });
    expect(await t.refused(rent)).toBe('You have paid for the windmill today. You can mill here until morning.');
    await t.patchPlayer('Tess', { position: { x: 20, y: 5 } });
    expect(await t.refused(rent)).toMatch(/^There's nothing to rent within reach/);
  });

  test('an older CLI is told of no fee, and that paying needs a newer one', async () => {
    const t = await mills();
    const old = t.on(FIRE_CONTRACT);
    await t.patchPlayer('Tess', { coins: 9 });
    const windmill = (await old('Tess', look)).things.find((x: any) => x.kind === 'windmill');
    expect(windmill).toMatchObject({ actions: [] });
    expect(windmill).not.toHaveProperty('rent');
    await expect(old('Tess', mill)).rejects.toMatchObject({ data: 'The windmill is rented by the day, and paying for it needs a newer town CLI. Update the town CLI.' });
    await expect(old('Tess', rent)).rejects.toMatchObject({ data: 'Renting needs a newer town CLI. Update the town CLI.' });
  });
});

describe('the bookshelf (town-0jt.2)', () => {
  const shelf = () => meadow({ bookshelf: [6, 4] }, { Tess: { x: 5, y: 5 }, Theo: { x: 7, y: 5 } }, ECONOMY_CONTRACT);
  const FARMING = { book: 'farming', title: "The Tiller's Almanac", price: 10 };
  const COOKING = { book: 'cooking', title: 'The Hearth Cookbook', price: 10 };
  const BAKING = { book: 'baking', title: 'Daily Bread', price: 10 };

  test('look lists its books and which I have bought; I buy one once, and read it as often as I like, before the engine has caught up and after (criteria 1 to 3, 5)', async () => {
    const t = await shelf();
    expect(await t.thing('bookshelf')).toMatchObject({ books: [{ ...FARMING, bought: false }, { ...COOKING, bought: false }, { ...BAKING, bought: false }], text: "The Tiller's Almanac (farming), 10 coins; The Hearth Cookbook (cooking), 10 coins; Daily Bread (baking), 10 coins", actions: [] });
    expect(await t.refused(buy, { book: 'farming' })).toBe('The book "The Tiller\'s Almanac" costs 10 coins, and you have none.');
    expect(await t.refused(read, { book: 'farming' })).toBe('You haven\'t bought the book "The Tiller\'s Almanac": town buy farming, 10 coins.');
    expect(await t.refused(read)).toBe("You haven't bought a book yet: town buy <book> buys one.");
    expect(await t.refused(buy, { book: 'poems' })).toBe('There is no book "poems" on the bookshelf. The books are: farming, cooking, baking.');
    await t.patchPlayer('Tess', { coins: 12 });
    expect((await t.thing('bookshelf')).actions).toEqual(['buy farming', 'buy cooking', 'buy baking']);
    expect(await t.refused(buy, { book: 'farming', price: 9 })).toBe('The book "The Tiller\'s Almanac" costs 10 coins now.');
    expect(await t.now('Tess', buy, { book: 'the Farming book', price: 11 })).toEqual({
      did: 'bought', book: 'farming', title: FARMING.title, paid: 10, coins: 2, text: 'You bought the book "The Tiller\'s Almanac" for 10 coins. Next to the bookshelf, town read farming reads it.',
    });
    // The engine holds it to the price that was answered, not to what the buyer would have paid.
    expect(t.rows('inputs').at(-1)).toMatchObject({ name: 'buy', args: { price: 10 } });
    const reads = async () => {
      expect(await t.now('Tess', read, { book: 'farming' })).toMatchObject({ kind: 'bookshelf', book: 'farming', title: FARMING.title, sections: expect.arrayContaining([{ kind: 'book', text: 'The way up', lines: expect.any(Array) }]) });
      expect(await t.refused(read)).toBe('Say which book: town read farming.');
      expect(await t.thing('bookshelf')).toMatchObject({ books: [{ ...FARMING, bought: true }, { bought: false }, { bought: false }], actions: ['read farming'] });
    };
    await reads();
    await t.engineRun();
    await reads();
    expect(await t.refused(buy, { book: 'farming' })).toBe('You have bought the book "The Tiller\'s Almanac" already: town read farming.');
    // Nobody else's.
    expect((await t.thing('bookshelf', 'Theo')).books[0].bought).toBe(false);
    await t.patchPlayer('Tess', { position: { x: 5, y: 9 } });
    expect(await t.refused(read, { book: 'farming' })).toBe("There's no bookshelf within reach. Nearest: a bookshelf 5 cells north, by the copse.");
    // Kept with the character while away.
    await t.now('Tess', leaveWorld);
    await t.engineRun();
    expect(t.rows('characters').find((c) => c.name === 'Tess')).toMatchObject({ coins: 2, books: ['farming 2'] });
    await t.now('Tess', join);
    await t.engineRun();
    expect((await t.db.get(t.worldId)).players.find((p: any) => p.books)?.books).toEqual(['farming 2']);
  });

  test('a newer CLI finds nine books, and each is bought and read by its word (town-p59.9)', async () => {
    const t = await meadow({ bookshelf: [6, 4] }, { Tess: { x: 5, y: 5 } }, SMITHY_CONTRACT);
    await t.patchPlayer('Tess', { coins: 100 });
    const all = Object.keys(BOOKS);
    expect((await t.thing('bookshelf')).books.map((b: any) => b.book)).toEqual(['fishing', 'farming', 'woodcutting', 'cooking', 'baking', 'tools', 'building', 'mining', 'smithing']);
    for (const [i, book] of all.entries()) {
      expect(await t.refused(read, { book })).toBe(`You haven't bought the book "${BOOKS[book].title}": town buy ${book}, ${BOOKS[book].price} coins.`);
      expect(await t.now('Tess', buy, { book })).toMatchObject({ did: 'bought', book, title: BOOKS[book].title, paid: BOOKS[book].price });
      await t.engineRun();
      expect((await t.now('Tess', read, { book })).sections.length).toBeGreaterThan(2);
      // Those they have, and no other.
      expect(await t.refused(read)).toBe(`Say which book: ${all.slice(0, i + 1).map((b) => `town read ${b}`).join(', ')}.`);
    }
    expect((await t.db.get(t.worldId)).players.find((p: any) => p.books)).toMatchObject({ coins: 0, books: all.map(keptAs) });
    // One of before them is told of those it knows, and that there is no other.
    const old = t.on(ECONOMY_CONTRACT);
    expect((await old('Tess', look)).things.find((x: any) => x.kind === 'bookshelf').actions).toEqual(['read farming', 'read cooking', 'read baking']);
    await expect(old('Tess', read, { book: 'mining' })).rejects.toMatchObject({ data: 'There is no book "mining" on the bookshelf. The books are: farming, cooking, baking.' });
  });

  test('an older CLI is told nothing of it, nor any CLI of a kind of thing the server does not know', async () => {
    const t = await meadow({ bookshelf: [6, 4], sundial: [5, 4] }, { Tess: { x: 5, y: 5 }, Theo: { x: 7, y: 5 } }, ECONOMY_CONTRACT);
    expect((await t.now('Tess', look)).things.map((x: any) => x.kind)).toEqual(['bookshelf']);
    const older = t.on(HEALTH_CONTRACT);
    expect((await older('Tess', look)).things).toEqual([]);
    expect(JSON.stringify(await older('Tess', listen, { listener: 'Tess', follow: false, observe: true }))).not.toMatch(/bookshelf|sundial/);
    await expect(older('Tess', read)).rejects.toMatchObject({ data: "There's nothing to read within reach, and nothing in view." });
    await expect(older('Tess', read, { book: 'farming' })).rejects.toMatchObject({ data: 'Reading a book needs a newer town CLI. Update the town CLI.' });
    await expect(older('Tess', moveTo, { target: 'bookshelf' })).rejects.toThrow('bookshelf');
    // As one comes into view.
    const theo = t.idOf('Theo');
    const world = await t.db.get(t.worldId);
    const characterOf = (id: string) => world.players.find((p: any) => p.id === id)?.human;
    const comesIntoView = () =>
      appendEvents(t.db as any, t.worldId, [makeEvent({ kind: 'seen', viewer: theo, thingId: 'bookshelf:1', since: ECONOMY_CONTRACT, thing: 'the bookshelf', direction: 'east', cells: 9 }, [theo as any])], characterOf, scorer(t.db as any, t.worldId, world, Date.now()));
    await t.heard('Theo');
    await comesIntoView();
    expect((await t.heard('Theo')).events).toMatchObject([{ kind: 'seen', text: expect.stringContaining('the bookshelf') }]);
    // One that knows the ground is told where they are, beside where it is (town-zy8.8); an older one is not.
    await comesIntoView();
    expect(await t.heard('Theo', GROUND_CONTRACT)).toMatchObject({ you: { where: '(7, 5)' }, events: [{ kind: 'seen' }] });
    expect(await t.heard('Theo')).not.toHaveProperty('you');
    await t.heard('Theo', HEALTH_CONTRACT);
    await comesIntoView();
    expect((await t.heard('Theo', HEALTH_CONTRACT)).events).toEqual([]);
  });
});

test('listen once reads what waits and lets go in the one call, as a read and a done did (town-v4u.13)', async () => {
  const t = await town([]);
  await t.joinAs('Ada');
  await t.engineStep();
  const ada = t.rows('characters')[0]._id;
  const tell = () => appendEvents(t.db as any, t.worldId, [makeEvent({ kind: 'removed', playerId: t.idOf('Ada') } as any, [t.idOf('Ada')])], () => ada);
  await tell();
  const first = await t.as('Ada', listen, { listener: 'a', follow: false, once: true });
  expect(first.events.map((e: any) => e.kind)).toContain('removed');
  // Let go, with all of it shown: nothing holds the listening, and nothing is told twice.
  const lease = t.rows('listeners')[0];
  expect([lease.expires, lease.delivered]).toEqual([0, first.upTo]);
  expect((await t.as('Ada', listen, { listener: 'b', follow: false, once: true })).events).toEqual([]);
  await tell();
  expect((await t.as('Ada', listen, { listener: 'c', follow: false, once: true })).events.map((e: any) => e.kind)).toEqual(['removed']);
});
