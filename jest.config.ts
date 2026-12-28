import type { JestConfigWithTsJest } from 'ts-jest';

// Files are turned into JavaScript one by one, without checking their types: `npx tsc --noEmit`
// (-p . and -p convex) does that for the whole project, tests included, and CI runs it after the
// tests. Checking them here as well more than doubles the time of a run without a cache.
const jestConfig: JestConfigWithTsJest = {
  extensionsToTreatAsEsm: ['.ts', '.tsx', '.mts'],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { useESM: true, isolatedModules: true, diagnostics: false }],
  },
};
export default jestConfig;
