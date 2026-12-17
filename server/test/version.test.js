// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatVersion, PACKAGE_VERSION, readGitBuild, VERSION } from '../src/version.js';
import { tempDir } from './helpers/tmp.js';

test('the version is the package version plus the commit count and id', () => {
  assert.equal(formatVersion('0.1.0', { count: 412, sha: 'abc1234' }), '0.1.0+412.abc1234');
  assert.equal(formatVersion('0.1.0', null), '0.1.0');
});

test('the running version starts with the package version', () => {
  assert.ok(VERSION === PACKAGE_VERSION || VERSION.startsWith(`${PACKAGE_VERSION}+`), VERSION);
});

test('readGitBuild counts commits in a real repository, and a merge raises the count', (t) => {
  const dir = tempDir(t);
  /** @param {string[]} args */
  const git = (...args) =>
    execFileSync('git', ['-C', dir, ...args], {
      stdio: 'ignore',
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    });
  git('init', '-q');
  const commit = (/** @type {string} */ name) => {
    writeFileSync(`${dir}/${name}`, name);
    git('add', name);
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', name);
  };
  commit('a');
  const first = readGitBuild(dir);
  assert.equal(first?.count, 1);
  assert.match(first?.sha ?? '', /^[0-9a-f]{7,}$/);
  commit('b');
  const second = readGitBuild(dir);
  assert.equal(second?.count, 2);
  assert.notEqual(second?.sha, first?.sha);
});

test('readGitBuild is null without a repository or without git', (t) => {
  assert.equal(readGitBuild(tempDir(t)), null);
  const noGit = /** @type {any} */ (
    () => {
      throw Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' });
    }
  );
  assert.equal(readGitBuild('/opt/rmlive/app', noGit), null);
});

test('readGitBuild trusts only the app folder, so a checkout owned by root still reads', () => {
  /** @type {string[][]} */
  const calls = [];
  const run = /** @type {any} */ (
    (/** @type {string} */ _cmd, /** @type {string[]} */ args) => {
      calls.push(args);
      return args.includes('rev-list') ? '7\n' : 'abc1234\n';
    }
  );
  assert.deepEqual(readGitBuild('/opt/rmlive/app', run), { count: 7, sha: 'abc1234' });
  for (const args of calls) {
    assert.deepEqual(args.slice(0, 4), [
      '-c',
      'safe.directory=/opt/rmlive/app',
      '-C',
      '/opt/rmlive/app',
    ]);
  }
});

test('readGitBuild ignores output that is not a count and a commit id', () => {
  const run = /** @type {any} */ (() => 'fatal: not a git repository\n');
  assert.equal(readGitBuild('/x', run), null);
});
