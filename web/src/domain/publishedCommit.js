// SPDX-License-Identifier: AGPL-3.0-only

// The commit the server runs, read from its version, and where to see it on GitHub. Pure: no I/O.

/**
 * @typedef {object} PublishedCommit
 * @property {string} sha The short commit id the version ends with.
 * @property {string} commitUrl The commit on GitHub.
 * @property {string} compareUrl What `main` has that the server doesn't run yet.
 */

/**
 * The published commit, from a version like `0.1.0+412.abc1234` (server/src/version.js). Null when
 * the version names no commit (a copy without git) or the source isn't a GitHub repository, whose
 * addresses are the only ones we know how to make.
 *
 * @param {{ url: string, version: string } | null | undefined} source
 * @returns {PublishedCommit | null}
 */
export function publishedCommit(source) {
  const sha = source?.version.match(/\+\d+\.([0-9a-f]{7,40})$/)?.[1];
  const repo = source?.url.match(
    /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+?(?=(?:\.git)?\/?$)/,
  )?.[0];
  if (!sha || !repo) return null;
  return {
    sha,
    commitUrl: `${repo}/commit/${sha}`,
    compareUrl: `${repo}/compare/${sha}...main`,
  };
}
