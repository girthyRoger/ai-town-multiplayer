import { verdictFor } from './contract';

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
});
