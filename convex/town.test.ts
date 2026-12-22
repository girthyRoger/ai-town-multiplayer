import { jest } from '@jest/globals';
import { accept, character, drop, eat, grab, harvest, invite, join, joinIn, leaveConversation, leaveWorld, listen, look, move, moveTo, plant, say, sleep, stop, till, wait, welcome } from './town';
import { Game } from './aiTown/game';
import { placeStack, setSoil } from './testing';
import { plotIn } from './aiTown/farming';
import { appendEvents, makeEvent } from './aiTown/eventLog';
import { scorer } from './aiTown/salience';
import { FARMING_CONTRACT, REST_CONTRACT, SERVED_CONTRACTS } from './contract';
import { TILE_CLASS } from '../data/tileClasses';
import { hashSecret } from './util/signIn';
import { memoryDb } from './util/memoryDb.forTests';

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
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: Date.now(), status: 'running' });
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
  const as = (name: string, fn: any, args: object = {}) => fn._handler({ db }, { token: `tat_${name}`, contract, ...args });
  const patchPlayer = async (name: string, fields: object) => {
    const world = await db.get(worldId);
    const id = rows('playerDescriptions').find((d) => d.name === name).playerId;
    await db.patch(worldId, { players: world.players.map((p: any) => (p.id === id ? { ...p, ...fields } : p)) });
  };
  const idOf = (name: string) => rows('playerDescriptions').find((d) => d.name === name).playerId as string;
  // The engine itself taking in the inputs sent since its last step, and saving, as it does.
  const engineRun = async () => {
    const { engine, gameState } = await Game.load(db as any, worldId, 0);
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
  return { db, rows, worldId, joinAs, engineStep, engineRun, as, patchPlayer, idOf, told };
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

describe('hunger (town-3xm.1)', () => {
  test('character shows my own character and hunger, kept from when I left; look shows only that someone in view has fainted', async () => {
    let clock = 1_000_000;
    const now = jest.spyOn(Date, 'now').mockImplementation(() => clock);
    const { joinAs, engineStep, as, patchPlayer } = await town(['f1']);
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
    expect(await refused(grab, { kind: 'rocks' })).toBe('You can\'t grab "rocks". What can be grabbed: wheat, flour, bread.');
    expect(await refused(grab, { count: 0 })).toBe('Give a whole number of at least 1, or none for all of it.');
    expect(await refused(drop)).toBe("You're not carrying anything.");

    await t.patchPlayer('Tess', { position: { x: 5, y: 2 }, carrying: { kind: 'bread', count: 2 } });
    expect(await refused(grab)).toBe("You're carrying 2 bread, and you can carry only one kind of thing at a time. town drop puts it down.");
    expect(await refused(drop)).toBe("There's a stack of 12 wheat where you stand, and a tile holds only one kind of thing.");
    await t.patchPlayer('Tess', { carrying: { kind: 'wheat', count: 25 } });
    expect(await refused(grab)).toBe('Your arms are full: 25 wheat is as much as you can carry.');
    expect(await refused(drop, { count: 26 })).toBe("You're carrying only 25 wheat.");
    await t.db.patch(t.worldId, { stacks: [stack('wheat', 25, 5, 2)] });
    expect(await refused(drop)).toBe('The stack where you stand is full: 25 wheat is as much as a tile holds.');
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
  const plot = (x: number, y: number, state: Parameters<typeof plotIn>[2] = 'bare') => plotIn(x, y, state, 'wheat')!;
  const old = (x: number, y: number) => ({ ...plot(x, y), bareFor: 60_000 });
  // Tess and Theo in a meadow with a copse at (5, 1), on the contract that knows about farming.
  const farmers = async (soil: object[], at: Record<string, [number, number]> = { Tess: [5, 5], Theo: [7, 5] }) => {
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
    await t.db.patch(t.worldId, { soil });
    const on = (contract: string) => (name: string, fn: any, args: object = {}) => t.as(name, fn, { contract, ...args });
    const now = on(FARMING_CONTRACT);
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
        states: { bare: 1, 'growing over': 1, sown: 1, growing: 1, ripe: 1 },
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
    expect(JSON.stringify(seen)).not.toMatch(/bareFor|age|left|yield/);
    // The same for every viewer.
    expect((await t.fields('Theo'))[0]).toMatchObject({ id: 'soil:7,3', tiles: 5, states: seen[0].states });
  });

  test('look offers plant and harvest only when I could do them now (town-ryd.3 criteria 3, 12)', async () => {
    const t = await farmers([plot(5, 4), plot(6, 4, 'ripe')]);
    const offered = async (fields: object = {}, world: object = {}) => {
      await t.patchPlayer('Tess', { position: { x: 5, y: 5 }, carrying: undefined, hunger: { value: 100 }, ...fields });
      await t.db.patch(t.worldId, { conversations: [], ...world });
      return (await t.fields())[0].actions;
    };
    expect(await offered()).toEqual(['plant', 'harvest']);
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
    expect(await t.refused(till)).toBe("You're still tilling another tile. You're told when it's done; town stop ends it.");
    await t.engineRun();
    expect([(await doing()).kind, await seen()]).toEqual(['tilling', 'tilling']);
    expect(await t.now('Tess', plant)).toEqual({ crop: 'wheat', tiles: 1, already: false });
    expect(await doing()).toEqual({ kind: 'planting', text: 'planting' });
    await t.engineRun();
    expect([await seen(), await t.now('Tess', plant, { crop: 'wheat' })]).toEqual(['planting', { crop: 'wheat', tiles: 1, already: true }]);
    expect(await t.now('Tess', harvest)).toEqual({ tiles: 1, already: false });
    expect(await doing()).toEqual({ kind: 'harvesting', text: 'harvesting' });
    await t.engineRun();
    expect([await seen(), await t.now('Tess', harvest)]).toEqual(['harvesting', { tiles: 1, already: true }]);
    expect((await t.now('Theo', look)).me).not.toHaveProperty('activity');
  });

  test('till is refused with the reason (town-ryd.2 criteria 3, 7)', async () => {
    const t = await farmers([plot(5, 4)]);
    await t.db.patch(t.worldId, { stacks: [{ id: 'stack:4,5', kind: 'wheat', count: 12, x: 4, y: 5 }] });
    const tilling = (direction?: string) => t.refused(till, direction ? { direction } : {});
    expect(await tilling('north')).toBe('The tile to the north is tilled soil already.');
    expect(await tilling('west')).toBe("There's a stack of 12 wheat on the tile to the west: a tile holding a stack can't be tilled.");
    expect(await tilling('south-west')).toBe('The tile to the south-west is part of a berry bush. Only plain grass can be tilled.');
    expect(await tilling('south-east')).toBe("The tile to the south-east isn't plain grass (dirt path). Only plain grass can be tilled.");
    expect(await tilling('up')).toMatch(/^"up" is no direction\. Directions: east, /);
    await t.patchPlayer('Tess', { position: { x: 0, y: 0 } });
    expect(await tilling('north')).toBe('The tile to the north is outside the town.');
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
    expect(await t.refused(till, { direction: 'west' }, 'Theo')).toBe('Tess is tilling the tile to the west.');
    await t.now('Tess', stop);
    expect(await t.now('Theo', till, { direction: 'west' })).toMatchObject({ x: 6, y: 5 });
  });

  test('commands are answered on what the ones before them leave', async () => {
    const t = await farmers([plot(5, 4)]);
    await t.patchPlayer('Tess', { carrying: { kind: 'bread', count: 2 } });
    expect(await t.refused(plant)).toBe("You need your hands free to plant, and you're carrying 2 bread. town drop puts it down.");
    await t.now('Tess', drop);
    expect(await t.now('Tess', plant)).toMatchObject({ tiles: 1 });
    await t.now('Tess', grab);
    expect(await t.refused(till)).toMatch('You need your hands free to till');
  });

  test('plant and harvest are refused with the reason, pointing only at what is in view (town-ryd.3 criteria 4, 14, 23)', async () => {
    const t = await farmers([plot(5, 2, 'ripe'), plot(5, 1), plot(35, 35), plot(36, 35, 'ripe')]);
    expect(await t.refused(plant)).toBe("There's no bare soil within reach. Nearest: bare soil 4 cells north, by the copse.");
    expect(await t.refused(harvest)).toBe("There's no ripe wheat within reach. Nearest: ripe wheat 3 cells north, by the copse.");
    expect(await t.refused(plant, { crop: 'rocks' })).toBe('You can\'t plant "rocks". What can be planted: wheat.');
    // There is a field in the town, out of view: not a word of it.
    await t.patchPlayer('Tess', { position: { x: 5, y: 20 } });
    expect(await t.refused(plant)).toBe("There's no bare soil within reach, and none in view.");
    expect(await t.refused(harvest)).toBe("There's no ripe wheat within reach, and none in view.");
    expect(await t.refused(moveTo, { target: 'soil' })).toBe("You can't see any tilled soil from here.");
    const carrying = async (kind: string, count: number) => (await t.patchPlayer('Tess', { position: { x: 5, y: 3 }, carrying: { kind, count } }), t.refused(harvest));
    expect(await carrying('bread', 2)).toBe("You're carrying 2 bread, and you can carry only one kind of thing at a time. town drop puts it down.");
    expect(await carrying('wheat', 25)).toBe('Your arms are full: 25 wheat is as much as you can carry.');
    await t.db.patch(t.worldId, { soil: [plot(5, 2, 'ripe'), plot(4, 2), plot(6, 2)] });
    expect(await carrying('wheat', 24)).toBe("You're carrying 24 wheat, and the next tile's harvest wouldn't fit in your arms. town drop puts it down.");
  });

  test('move to tilled soil walks to the nearest field in view (town-ryd.2 criterion 14)', async () => {
    const t = await farmers([plot(5, 13), plot(11, 5), plot(35, 35)]);
    expect(await t.now('Tess', moveTo, { target: 'the field' })).toMatchObject({ kind: 'thing', name: 'the tilled soil', thingId: 'soil:11,5', already: false });
    expect((await t.now('Tess', look)).me.doing.text).toBe('walking to the tilled soil by the copse');
  });

  test('wait until wheat needs wheat growing in view (town-ryd.3 criterion 21)', async () => {
    const t = await farmers([plot(5, 3), plot(35, 35, 'growing')]);
    expect(await t.refused(wait, { until: 'wheat' })).toBe('No growing wheat is in view to wait for.');
    await t.db.patch(t.worldId, { soil: [plot(5, 3, 'sown')] });
    expect(await t.now('Tess', wait, { until: 'wheat' })).toEqual({ waiting: 'until wheat is ripe' });
    await t.db.patch(t.worldId, { soil: [plot(5, 3, 'ripe')] });
    expect(await t.refused(wait, { until: 'wheat' })).toBe('There is ripe wheat in view now.');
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
    const t = await farmers([plot(5, 4), plot(6, 4, 'ripe')]);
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
    await expect(set({ x: 6, y: 6, state: 'bare' })).rejects.toThrow('Nothing from (6, 6) to (6, 6) is plain grass that can be tilled');
    await expect(set({ x: 5, y: 5, state: 'sown', crop: 'rocks' })).rejects.toThrow('No such crop: rocks. Crops: wheat');
  });
});
