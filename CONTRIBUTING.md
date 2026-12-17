# Contributing to RM Live

Thanks for helping. RM Live is the online companion to [AXti.me RM](https://github.com/AXtime/axtime-rm); see the [README](README.md) for what it does and [AGENTS.md](AGENTS.md) for how the code is organized and the rules every change follows.

## License
RM Live is licensed under the [GNU Affero General Public License v3.0 only](LICENSE) (`AGPL-3.0-only`). By contributing, you agree that your contribution is licensed under it too.

The AGPL works like the GPL, with one more rule: if you run a changed copy of RM Live for other people over a network, you must offer them its source code. Every page links to the source in its footer; if you run a fork, set `sourceUrl` (or `RMLIVE_SOURCE_URL`) to where your changed source is published.

The AXti.me name and logo are not covered by the code license. A fork that is run for others needs its own name.

## Sign off your commits (DCO)
Every commit must carry a sign-off certifying the [Developer Certificate of Origin](https://developercertificate.org/), version 1.1: that you wrote the change, or otherwise have the right to submit it under the project's license.

Add it with `git commit -s`, which appends a line with your name and email:

```
Signed-off-by: Your Name <you@example.org>
```

Use your real name. If you forgot, `git commit --amend -s` fixes the last commit, and `git rebase --signoff main` fixes a branch.

**Changes made with an AI coding agent** are signed off by the person who directs the agent and takes responsibility for the change, never by the agent on someone's behalf. If an agent opened the pull request, the maintainer adds their sign-off when merging (for example in the squash commit message).

## How to make a change
1. Read [AGENTS.md](AGENTS.md) and find the chunk or feature in [conversion/plan.md](conversion/plan.md).
2. Write tests with the change, and run `npm run check` before you push.
3. If people would notice the change, add a changelog entry: a new file `changelog.d/<short-name>.<type>.md` (type `added`, `changed`, `fixed`…) with one list item, as [changelog.d/README.md](changelog.d/README.md) explains. Don't edit `CHANGELOG.md` itself; a release PR gathers the files into it, so pull requests don't conflict there.
4. Open one pull request per change, describe what it does and how you tested it, and list any new dependency with its license and why it's needed.
5. Never include secrets or real people's data in code, tests, fixtures, logs or screenshots.
