# Audit autofix

Scripts that prepare a draft pull request fixing the advisories in a repository's Yarn audit tracking issues, and that repair that pull request when CI goes red. A person always reviews and merges. They were written for `MetaMask/metamask-extension`, which owns the workflows that call them.

## Layout

| Path                                                       | Purpose                                                                      |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `*.mts`                                                    | Entry points, one per workflow step                                          |
| `lib/*.mts`                                                | The logic the entry points call, each with a `*.test.mts` next to it         |
| `../shared/cli.mts`, `../shared/gh-api.mts`                | Argument, JSON and `git` helpers and a `gh api` wrapper; tests in `../tests` |
| `progress.jq`                                              | Filter that prints the agent's progress to the log                           |
| `../../actions/claude-sandbox-setup`, `claude-sandbox-run` | Run one prompt in Claude Code's sandbox; shared by the fix and the repair    |

## Running a script

Install this repository's dependencies, then run the script with plain `node` from a checkout of the repository being fixed. The scripts read and write files relative to that checkout, and they call `git`, `yarn` and `gh`.

```bash
corepack yarn install --immutable   # in the github-tools checkout
node "$GITHUB_TOOLS/.github/scripts/audit-autofix/resolutions-lint.mts" --fix   # in the target checkout
```

Set `AUDIT_AUTOFIX_YARN_COMMAND="corepack yarn"` where plain `yarn` is not on `PATH`. `ISSUES_REPO` makes the scripts read the tracking issues from another repository, which a fork test needs.

## What the calling repository provides

- Its own audit scripts, which write `.tmp/audit-current.json` as a JSON array of `ParsedAdvisory` (`lib/audit-advisories.mts`). `lib/audit-advisories.mts` copies the part of that format these scripts read.
- Tracking issues posted by `github-actions[bot]` whose body lists `- **pkg** (severity) — title` followed by the advisory URL.
- The agent prompts, since they name the repository's own tooling.
- The workflows, so that each consumer keeps its own `job_workflow_ref` and token policy.

## Environment the calling repository sets

- `AUDIT_CANONICAL_REPO`: the real repository (`owner/name`). Only there does a stopped repair ping the Slack group, so a fork test never notifies anyone. It is also the repository used when `GITHUB_REPOSITORY` is not set.
- `AUDIT_ISSUE_TITLE_PREFIX`: what the audit workflow starts its tracking issue titles with. Required.
- `AUDIT_SLACK_GROUP`: the handle of the Slack user group to ping when the repair stops. Without it nobody is pinged.

## Values that are not configurable yet

These still match `metamask-extension`:

- the issue author in `lib/audit-autofix.mts` (`github-actions[bot]`)
- the allowed paths in `lib/audit-autofix.mts`, which include the LavaMoat policy files
- the job-name patterns in `lib/audit-repair.mts`
