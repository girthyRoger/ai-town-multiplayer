import { BODY_CONTRACT, CARE_CONTRACT, NUTRITION_CONTRACT, MERCHANT_CONTRACT, NEWS_CONTRACT, FEWER_REQUESTS_CONTRACT, PLANS_CONTRACT, SWAP_CONTRACT, POSTS_CONTRACT, STAIRS_CONTRACT, JOBS_CONTRACT, COINS_CONTRACT, DEALS_CONTRACT, FISHING_CONTRACT, WOOD_CONTRACT, FIRE_CONTRACT, HEALTH_CONTRACT, COMMITMENTS_CONTRACT, WORK_SPEED_CONTRACT, GROUND_CONTRACT, FURNITURE_CONTRACT, TOOLS_CONTRACT, NEW_TOWN_CONTRACT, SMITHY_CONTRACT, SAWMILL_CONTRACT, HOMES_CONTRACT, NOTICES_CONTRACT, TITLES_CONTRACT, SHELTER_CONTRACT, USED_TO_CONTRACT, DRAUGHTS_CONTRACT, DREAM_CONTRACT, SERVED_CONTRACTS, knows, verdictFor, TERMS_CONTRACT, BETTER_FURNITURE_CONTRACT, PRACTICE_CONTRACT, TABLE_CONTRACT } from './contract';

// Whether a server serving `served` can serve a CLI needing `needed` (docs/DESIGN.md §2, Versions).
describe('player contract: which CLIs a server serves', () => {
  const fits = { compatible: true };
  const updateCli = { compatible: false, update: 'cli' };
  const updateServer = { compatible: false, update: 'server' };

  test.each([
    ['same contract', '0.1.0', ['0.1.0'], fits],
    ['older CLI, server added things since', '0.1.0', ['0.1.3'], fits],
    ['CLI needs an addition the server lacks', '0.1.4', ['0.1.3'], updateServer],
    ['CLI from before versions (no contract)', undefined, ['0.1.0'], fits],
    ['server moved to a breaking line', '0.1.3', ['0.2.0'], updateCli],
    ['server still serves the older line', '0.1.3', ['0.2.0', '0.1.3'], fits],
    ['CLI on a breaking line the server lacks', '0.2.0', ['0.1.3'], updateServer],
    ['from 1.0, MAJOR.MINOR', '1.2', ['1.4'], fits],
    ['from 1.0, a newer MAJOR', '2.0', ['1.4'], updateServer],
    ['a version the server cannot read', 'next', ['0.1.0'], updateServer],
  ])('%s', (_case, needed, served, verdict) => {
    expect(verdictFor(needed, served)).toEqual(verdict);
  });

  test('additions are ordered by number, not as text: each CLI knows its own and those before it', () => {
    const since = [DRAUGHTS_CONTRACT, DREAM_CONTRACT, COINS_CONTRACT, DEALS_CONTRACT, FISHING_CONTRACT, WOOD_CONTRACT, FIRE_CONTRACT, HEALTH_CONTRACT, COMMITMENTS_CONTRACT, WORK_SPEED_CONTRACT, GROUND_CONTRACT, TITLES_CONTRACT, SHELTER_CONTRACT, JOBS_CONTRACT, USED_TO_CONTRACT, FURNITURE_CONTRACT, POSTS_CONTRACT, STAIRS_CONTRACT, TABLE_CONTRACT, PRACTICE_CONTRACT, BETTER_FURNITURE_CONTRACT, TERMS_CONTRACT, MERCHANT_CONTRACT, NEWS_CONTRACT, FEWER_REQUESTS_CONTRACT, PLANS_CONTRACT, SWAP_CONTRACT, BODY_CONTRACT, CARE_CONTRACT, NUTRITION_CONTRACT];
    expect(since).toEqual(['0.4.8', '0.4.9', '0.4.10', '0.4.11', '0.4.12', '0.4.13', '0.4.14', '0.4.15', '0.4.16', '0.4.17', '0.4.18', '0.4.19', '0.4.20', '0.4.21', '0.4.22', '0.4.23', '0.4.24', '0.4.25', '0.4.26', '0.4.27', '0.4.28', '0.4.29', '0.4.31', '0.4.32', '0.4.33', '0.4.34', '0.4.35', '0.4.36', '0.4.37', '0.4.38']);
    expect(since.map((cli) => since.filter((c) => knows(cli, c)).length)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30]);
    expect(since.map((cli) => verdictFor(cli))).toEqual(since.map(() => fits));
    expect(SERVED_CONTRACTS[0]).toBe(NUTRITION_CONTRACT);
  });

  test('the epics that ship together are one addition, which a released CLI does not know', () => {
    const together = [GROUND_CONTRACT, TOOLS_CONTRACT, NEW_TOWN_CONTRACT, SMITHY_CONTRACT, SAWMILL_CONTRACT, HOMES_CONTRACT, NOTICES_CONTRACT];
    expect(new Set(together)).toEqual(new Set([GROUND_CONTRACT]));
    expect(together.some((since) => knows(WORK_SPEED_CONTRACT, since))).toBe(false);
  });
});
