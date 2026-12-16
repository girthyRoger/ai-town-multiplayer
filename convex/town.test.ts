import { join } from './town';
import { SERVED_CONTRACTS } from './contract';
import { hashSecret } from './util/signIn';
import { memoryDb } from './util/memoryDb.forTests';

const contract = SERVED_CONTRACTS[0];

// `town join` against an in-memory database. Joins are inputs for the engine; `engineStep` stands
// in for the engine taking them in (each pending join becomes a player in the world).
async function town(agentLooks: string[]) {
  const { db, rows } = memoryDb();
  const engineId = await db.insert('engines', { running: true, generationNumber: 0 });
  const worldId = await db.insert('worlds', { nextId: 100, players: [], conversations: [], agents: [] });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: Date.now(), status: 'running' });
  const addPlayer = async (name: string, character: string, human?: string) => {
    const world = await db.get(worldId);
    const id = `p:${world.nextId}`;
    const player = { id, human, lastInput: 0, position: { x: 1, y: 1 }, facing: { dx: 1, dy: 0 }, speed: 0 };
    await db.patch(worldId, { nextId: world.nextId + 1, players: [...world.players, player] });
    await db.insert('playerDescriptions', { worldId, playerId: id, name, description: '', character });
  };
  for (const [i, look] of agentLooks.entries()) await addPlayer(`Agent ${i}`, look);
  const engineStep = async () => {
    const engine = await db.get(engineId);
    const pending = rows('inputs').filter((i) => i.number > (engine.processedInputNumber ?? -1));
    for (const input of pending) if (input.name === 'join') await addPlayer(input.args.name, input.args.character, input.args.tokenIdentifier);
    await db.patch(engineId, { processedInputNumber: Math.max(-1, ...rows('inputs').map((i) => i.number)) });
  };
  // Joins as a new, signed-in character with no saved look and returns the look given.
  const joinAs = async (name: string, args: { character?: string } = {}) => {
    const token = `tat_${name}`;
    const characterId = await db.insert('characters', { owner: 'sam@example.com', name });
    await db.insert('sessions', {
      characterId,
      accessHash: await hashSecret(token),
      accessExpires: Date.now() + 60_000,
      refreshHash: `unused-${name}`,
      refreshExpires: Date.now() + 60_000,
    });
    await (join as any)._handler({ db }, { token, contract, ...args });
    return (await db.get(characterId)).character as string;
  };
  return { joinAs, engineStep };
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
