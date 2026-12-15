import { invite, join, look, move, status } from './town';
import { SERVED_CONTRACTS } from './contract';
import { hashToken } from './util/playerToken';
import { memoryDb } from './util/memoryDb.forTests';

const contract = SERVED_CONTRACTS[0];

// `town join` against an in-memory database. Joins are inputs for the engine; `engineStep` stands
// in for the engine taking them in (each pending join becomes a player in the world).
async function town(agentLooks: string[]) {
  const { db, rows } = memoryDb();
  const engineId = await db.insert('engines', { running: true, generationNumber: 0 });
  const worldId = await db.insert('worlds', { nextId: 100, players: [], conversations: [], agents: [] });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: Date.now(), status: 'running' });
  const addPlayer = async (name: string, character: string, human?: string, hunger?: object) => {
    const world = await db.get(worldId);
    const id = `p:${world.nextId}`;
    const player = { id, human, ...(human ? { hunger: hunger ?? { value: 100 } } : {}), lastInput: 0, position: { x: 1, y: 1 }, facing: { dx: 1, dy: 0 }, speed: 0 };
    await db.patch(worldId, { nextId: world.nextId + 1, players: [...world.players, player] });
    await db.insert('playerDescriptions', { worldId, playerId: id, name, description: '', character });
  };
  for (const [i, look] of agentLooks.entries()) await addPlayer(`Agent ${i}`, look);
  const engineStep = async () => {
    const engine = await db.get(engineId);
    const pending = rows('inputs').filter((i) => i.number > (engine.processedInputNumber ?? -1));
    for (const input of pending) if (input.name === 'join') await addPlayer(input.args.name, input.args.character, input.args.tokenIdentifier, input.args.hunger);
    await db.patch(engineId, { processedInputNumber: Math.max(-1, ...rows('inputs').map((i) => i.number)) });
  };
  // Joins as a new player (an invite with no saved look) and returns the look given.
  const joinAs = async (name: string, args: { character?: string } = {}, saved: object = {}) => {
    const token = `invite-${name}`;
    const tokenId = await db.insert('playerTokens', { tokenHash: await hashToken(token), name, ...saved });
    await (join as any)._handler({ db }, { token, contract, ...args });
    return (await db.get(tokenId)).character as string;
  };
  // A player command as `name` (who joined with joinAs).
  const as = (name: string, fn: any, args: object = {}) => fn._handler({ db }, { token: `invite-${name}`, contract, ...args });
  const patchPlayer = async (name: string, fields: object) => {
    const world = await db.get(worldId);
    const id = rows('playerDescriptions').find((d) => d.name === name).playerId;
    await db.patch(worldId, { players: world.players.map((p: any) => (p.id === id ? { ...p, ...fields } : p)) });
  };
  return { joinAs, engineStep, as, patchPlayer };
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
  test('status shows my own hunger, kept from when I left; look shows only that someone in view has fainted', async () => {
    const { joinAs, engineStep, as, patchPlayer } = await town(['f1']);
    // Tess left the town hungry: she comes back as she left.
    await joinAs('Tess', {}, { hunger: { value: 40.2 } });
    await joinAs('Theo');
    await engineStep();
    expect(await as('Tess', status)).toEqual({ name: 'Tess', inWorld: true, hunger: { value: 41, state: 'hungry' } });
    expect(await as('Theo', status)).toMatchObject({ hunger: { value: 100, state: 'fine' } });

    await patchPlayer('Theo', { hunger: { value: 0, faintedFor: 90_000 } });
    expect(await as('Theo', status)).toMatchObject({ hunger: { value: 0, state: 'fainted', wakesIn: 90 } });
    const seen = await as('Tess', look);
    expect(seen.players.find((p: any) => p.name === 'Theo')).toMatchObject({ fainted: true });
    expect(seen.players.find((p: any) => p.name === 'Agent 0').fainted).toBeUndefined();
    // Nobody's hunger is in look, mine included.
    expect(JSON.stringify(seen)).not.toMatch(/hunger|hungry|starving/i);
    await expect(as('Tess', invite, { name: 'Theo' })).rejects.toThrow("Your invite to Theo wasn't sent: Theo has fainted.");
    await expect(as('Theo', move, { x: 3, y: 3 })).rejects.toThrow("You have fainted from hunger and can't move until you wake, in about 90 s.");
  });
});
