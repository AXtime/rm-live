// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// No trailing slash: older git compares safe.directory with the folder's path as written.
const REPO_ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

/** The version in the root package.json (server and web share one version). */
export const PACKAGE_VERSION = /** @type {string} */ (
  JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version
);

/**
 * @typedef {object} GitBuild
 * @property {number} count Commits up to and including HEAD: one more for every merge to main.
 * @property {string} sha HEAD's short commit id.
 */

/**
 * The checkout the server runs from, read with `git`, or null when there is none (a copy without
 * `.git`, or no `git` installed).
 *
 * The server is deployed with `git clone` as root and runs as the `rmlive` user (docs/deploy.md),
 * so git would refuse the repository as "dubious ownership". `safe.directory` on the command line
 * trusts this one folder for these two read-only commands, without changing any config file.
 *
 * @param {string} [dir] The repository's root folder.
 * @param {typeof execFileSync} [run]
 * @returns {GitBuild | null}
 */
export function readGitBuild(dir = REPO_ROOT, run = execFileSync) {
  /** @param {string[]} args */
  const git = (args) =>
    String(
      run('git', ['-c', `safe.directory=${dir}`, '-C', dir, ...args], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 5000,
      }),
    ).trim();
  try {
    const count = Number(git(['rev-list', '--count', 'HEAD']));
    const sha = git(['rev-parse', '--short=7', 'HEAD']);
    if (!Number.isInteger(count) || count < 1 || !/^[0-9a-f]{7,}$/.test(sha)) return null;
    return { count, sha };
  } catch {
    return null;
  }
}

/**
 * The version the server reports: the package version plus, from git, the commit count and id as
 * semver build metadata, e.g. `0.1.0+412.abc1234`. Every merge to main raises the count, so the
 * version moves on with each deploy without a bump commit (which branch protection and the DCO
 * sign-off would make awkward). The package version itself still changes by hand for a release.
 *
 * @param {string} base The package version.
 * @param {GitBuild | null} build
 * @returns {string}
 */
export function formatVersion(base, build) {
  return build ? `${base}+${build.count}.${build.sha}` : base;
}

/** The app version, read once at start. */
export const VERSION = formatVersion(PACKAGE_VERSION, readGitBuild());
