// SPDX-License-Identifier: AGPL-3.0-only

// Runs the unit and integration tests with Node's built-in coverage and writes
// coverage/lcov.info, which CI uploads to Codecov. Tests themselves are left out of the report.
// Node counts only the files the tests load: that is all of server/src, but in web/src only the
// plain JS modules that have node:test tests. The Vue screens (and the modules only they load)
// aren't in the numbers; the README says so next to the badge.
// Usage: npm run test:coverage
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
mkdirSync(new URL('../coverage', import.meta.url), { recursive: true });
const result = spawnSync(
  process.execPath,
  [
    '--test',
    '--experimental-test-coverage',
    '--test-coverage-include=server/src/**',
    '--test-coverage-include=web/src/**',
    '--test-coverage-exclude=server/test/**',
    '--test-coverage-exclude=web/test/**',
    '--test-reporter=spec',
    '--test-reporter-destination=stdout',
    '--test-reporter=lcov',
    '--test-reporter-destination=coverage/lcov.info',
    'server/test/**/*.test.js',
    'web/test/**/*.test.js',
  ],
  { cwd: root, stdio: 'inherit' },
);
process.exit(result.status ?? 1);
