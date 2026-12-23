// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publishedCommit } from '../../src/domain/publishedCommit.js';

const REPO = 'https://github.com/AXtime/rm-live';

test('the version’s commit links to GitHub and to what main has since', () => {
  const expected = {
    sha: 'abc1234',
    commitUrl: `${REPO}/commit/abc1234`,
    compareUrl: `${REPO}/compare/abc1234...main`,
  };
  for (const url of [REPO, `${REPO}/`, `${REPO}.git`]) {
    assert.deepEqual(publishedCommit({ url, version: '0.1.0+412.abc1234' }), expected, url);
  }
});

test('no links without a commit in the version', () => {
  assert.equal(publishedCommit(null), null);
  assert.equal(publishedCommit({ url: REPO, version: '0.1.0' }), null);
  assert.equal(publishedCommit({ url: REPO, version: '0.1.0+412.main' }), null);
});

test('no links when the source is not a GitHub repository', () => {
  for (const url of ['https://example.org/fork', 'https://github.com/AXtime', 'javascript:x']) {
    assert.equal(publishedCommit({ url, version: '0.1.0+412.abc1234' }), null, url);
  }
});
