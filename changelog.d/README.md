# Changelog entries

Each pull request that changes something people would notice adds **one small file here** instead of editing [CHANGELOG.md](../CHANGELOG.md). Two PRs never touch the same file, so they never conflict over the changelog.

## Adding an entry
Name the file `<short-name>.<type>.md`, where `<type>` is the Keep a Changelog section it belongs in:

| Type | For |
|---|---|
| `added` | new features |
| `changed` | changes to how something works or looks |
| `deprecated` | features that will go away |
| `removed` | features taken out |
| `fixed` | bug fixes |
| `security` | security fixes |

Start the name with the issue or PR number when you know it (`72-club-photos.added.md`), or anything short and unique (`claim-backup-count.fixed.md`). Lowercase letters, digits, `-`, `_` and `.` only.

Write the entry as it should read in the changelog: one list item, in the same style as the ones there (a bold lead-in, then what users see):

```markdown
- **Claiming an old club:** the backup count includes RM 2.3 backups the import already gave it by cloud key (it said "0 backups").
```

A file may hold more than one list item when one PR makes changes of the same type. If a PR makes changes of two types, add two files. To change an entry before release, edit its file.

`npm run changelog` shows every waiting entry as it will read in CHANGELOG.md, and `npm run check` fails on a file with a wrong name or no text.

The `before-changelog-d.*.md` files hold everything from before this folder existed (L0 to L34), in the order CHANGELOG.md listed it.

## At release time
RM Live deploys from `main`, and each deploy's version already names its commit (`0.1.0+412.abc1234`), so a release here is a new package version, cut when it's worth a line in CHANGELOG.md (for example at launch). The release PR, titled `chore(release): <version>`, bumps `version` in `package.json` and runs `npm run changelog:release -- <version>` (add `--date YYYY-MM-DD` for a date other than today). It writes every file here under `## [<version>] - <date>` in CHANGELOG.md, grouped by type with the newest entry first, and deletes the files. Then write the version's short intro under its heading and commit them (`git add -A package.json CHANGELOG.md changelog.d`).

Every file in this folder is unreleased, by definition. If more PRs merge while the release PR is open, merge `main` into it and run the same command again: their entries join the version's sections and nothing already there changes.
