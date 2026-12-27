// What a CLI from before the smithy (0.4.17) is told of rocks, a furnace and an anvil (epics town-beo, town-r1r): nothing. The rest
// of the spot is held to the letter in olderCli.test.ts.
import { jest } from '@jest/globals';
import { BUSY_NOW, RELEASED_CONTRACT, busySpot } from './aiTown/busySpot.forTests';
import { metalSpot } from './aiTown/metalSpot.forTests';
import { gut, look, make, mine, put, smelt } from './town';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(BUSY_NOW));
afterEach(() => void jest.restoreAllMocks());

const older = async () => (await metalSpot(await busySpot(), {}, { furnace: { 'copper ore': 1, wood: 1 }, anvil: { copper: 1 }, mined: true })).on(RELEASED_CONTRACT);

test('look tells it of none of them', async () => {
  const seen = await (await older())('Tess', look);
  const { things } = seen;
  expect(things.map((t: { kind: string }) => t.kind).filter((kind: string) => /rock|rubble|furnace|anvil/.test(kind))).toEqual([]);
  // Nor of what they are for, or of the knife, in the rest of the reply.
  expect(JSON.stringify(seen)).not.toMatch(/\bore\b|copper|iron|rubble|anvil|furnace|smelt|knife|gutted/i);
});

test('its commands for them are refused, and it can put nothing into them', async () => {
  const tell = await older();
  for (const [fn, args] of [[mine, {}], [smelt, {}], [gut, {}], [make, { what: 'copper axe' }]] as const) {
    await expect(tell('Tess', fn, args)).rejects.toMatchObject({ data: expect.stringMatching(/needs a newer town CLI\. Update the town CLI\.$/) });
  }
  await expect(tell('Tess', put, { kind: 'furnace' })).rejects.toMatchObject({ data: '"furnace" is nothing you can put things into.' });
});
