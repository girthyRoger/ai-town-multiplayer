import { jest } from '@jest/globals';
import { character, eat, invite, join, leaveWorld, look, move, moveTo } from './town';
import { Game } from './aiTown/game';
import { SERVED_CONTRACTS } from './contract';
import { hashSecret } from './util/signIn';
import { memoryDb } from './util/memoryDb.forTests';

const contract = SERVED_CONTRACTS[0];

// `town join` against an in-memory database. Joins are inputs for the engine; `engineStep` stands
// in for the engine taking them in (each pending join becomes a player in the world; a leave is
// saved as the engine saves it).
async function town(agentLooks: string[]) {
  const { db, rows } = memoryDb();
  const engineId = await db.insert('engines', { running: true, generationNumber: 0 });
  const worldId = await db.insert('worlds', { nextId: 100, players: [], conversations: [], agents: [] });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: Date.now(), status: 'running' });
  const addPlayer = async (name: string, character: string, human?: string, hunger?: object, description = '') => {
    const world = await db.get(worldId);
    const id = `p:${world.nextId}`;
    const player = { id, human, ...(human ? { hunger: hunger ?? { value: 100 } } : {}), lastInput: 0, position: { x: 1, y: 1 }, facing: { dx: 1, dy: 0 }, speed: 0 };
    await db.patch(worldId, { nextId: world.nextId + 1, players: [...world.players, player] });
    await db.insert('playerDescriptions', { worldId, playerId: id, name, description, character });
  };
  for (const [i, look] of agentLooks.entries()) await addPlayer(`Agent ${i}`, look);
  const engineStep = async () => {
    const engine = await db.get(engineId);
    const pending = rows('inputs').filter((i) => i.number > (engine.processedInputNumber ?? -1));
    for (const input of pending) {
      if (input.name === 'join') await addPlayer(input.args.name, input.args.character, input.args.tokenIdentifier, input.args.hunger, input.args.description);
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
  return { db, worldId, joinAs, engineStep, as, patchPlayer };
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
