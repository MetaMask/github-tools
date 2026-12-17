# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.33.0]

### Added

- Add the dependency guard modules of the audit autofix: the age gate, the `allowScripts` reconcile, the dead-pin and resolution checks, the lockfile churn guard and the patch guard ([#369](https://github.com/MetaMask/github-tools/pull/369))
- Add the core of the audit autofix: select the open audit issues, check the agent's result, write the pull request body and reply in the Slack thread of the audit post ([#370](https://github.com/MetaMask/github-tools/pull/370))
- Add the audit repair loop, which plans a repair of a failed `Main` run on an audit pull request: a retry, a deterministic repair or an agent repair, up to a cap of rounds ([#371](https://github.com/MetaMask/github-tools/pull/371))
- Add the `claude-sandbox-setup` and `claude-sandbox-run` actions, which run Claude Code in a sandbox with a deny-write option for protected paths, and the audit autofix README ([#372](https://github.com/MetaMask/github-tools/pull/372))

## [1.32.0]

### Changed

- Explain what each section means in its title in the `playwright-test-health-report` workflow ([#365](https://github.com/MetaMask/github-tools/pull/365))
- Classify over lookback window and split by project in the `playwright-test-health-report` workflow ([#362](https://github.com/MetaMask/github-tools/pull/362))
- Show packages that failed to publish in a warning alert in the preview build comment of the `publish-preview-oidc` workflow ([#366](https://github.com/MetaMask/github-tools/pull/366))

## [1.31.1]

### Fixed

- Fix `send-dependabot-pr-reminders` not tagging teams and listing every PR under the maintainer team instead ([#361](https://github.com/MetaMask/github-tools/pull/361))
  - The action now gets a token from the token exchange that can read teams.
  - The calling repository needs a token exchange policy that grants `checks`, `members`, `pull_requests` and `statuses` read.
  - The `github-token` input is removed.

## [1.31.0]

### Added

- Add the `send-dependabot-pr-reminders` action, which posts a weekly Slack reminder listing the open Dependabot PRs of a repository, grouped by team ([#305](https://github.com/MetaMask/github-tools/pull/305))
  - It reads `topology.json` from `MetaMask/MetaMask-planning` to tag each team's Slack user group, so the calling repository needs a token-exchange grant for that read.
  - A PR requested from more than `shared-team-threshold` teams (default `5`) is listed under the team named by the `maintainer-team` input, which also looks after PRs with no team requested.

### Fixed

- Stop the `update-release-changelog` action from restoring entries that an earlier release already lists ([#358](https://github.com/MetaMask/github-tools/pull/358))
  - A reviewed section kept from the open changelog PR, or the section already on the release branch, could still list PRs that a sync later moved to an earlier release, so they appeared under two versions. Those entries are now dropped when the section is restored.

## [1.30.0]

### Changed

- Support multiple comma- or newline-separated repositories in the `get-token` action's `target-repository` input ([#354](https://github.com/MetaMask/github-tools/pull/354))

## [1.29.0]

### Added

- Add a `skip-if-tag-exists` input to the `update-release-changelog` action, defaulting to `true` ([#351](https://github.com/MetaMask/github-tools/pull/351))
  - When the release tag (`v<version>`, derived from a `release/X.Y.Z` or `release/X.Y.Z-ota` branch name) already exists, the action skips the update and finishes successfully, instead of failing in `auto-changelog` with "Current version already has a tag". Pushes that land after tagging, such as the merge of the changelog PR or a merge of `stable`, no longer cause failed runs.
  - The skip is reported in the job summary, with the number of commits on the branch after the tag.
  - The skip applies whenever the tag exists, including a release that is not the most recent one. `auto-changelog` only rejected the most recent tag, so pushes to an older tagged release branch are now skipped too.
  - The check runs before the repository checkout, uses one GitHub API call, and falls back to running the update if the tag cannot be checked.
  - Set `skip-if-tag-exists: 'false'` to keep the previous behaviour.

## [1.28.0]

### Added

- Comment on the pull request when the `publish-preview-oidc` workflow fails ([#349](https://github.com/MetaMask/github-tools/pull/349))

### Changed

- Publish tarballs packed in the build job in the `publish-preview-oidc` workflow, instead of the workspace ([#348](https://github.com/MetaMask/github-tools/pull/348))
  - The publish job no longer checks out the repository or runs Yarn. It publishes the tarballs with `npm publish`, after checking that each package is in the preview scope and has a preview version.
  - Add a `pack` input to the `prepare-preview` workflow, to upload the tarballs instead of the workspace.

## [1.27.0]

### Added

- Add `packages` and `only-changed-packages` inputs to the `publish-preview-oidc` workflow, to publish a subset of the packages in a monorepo ([#346](https://github.com/MetaMask/github-tools/pull/346))
  - `packages` takes a comma-separated list of package names. Names without a scope get the source scope, e.g., `foo` becomes `@metamask/foo`.
  - `only-changed-packages` publishes only the packages changed compared to the base branch of the pull request, or the default branch.
  - All packages are still built.

## [1.26.1]

### Fixed

- Enable Corepack before the Yarn cache setup in the `flaky-test-report`, `post-merge-validation`, `playwright-test-health-report` and `publish-slack-release-testing-status` actions ([#342](https://github.com/MetaMask/github-tools/pull/342), [#343](https://github.com/MetaMask/github-tools/pull/343))
  - The cache setup ran with Yarn 1, which refuses a `package.json` that declares `yarn@4.18.1`.
- Continue publishing the remaining packages in the `publish-preview-oidc` workflow when one package fails, and list the failed packages in the preview build message ([#344](https://github.com/MetaMask/github-tools/pull/344))

## [1.26.0]

### Changed

- `merge-approved-pr` only merges when a release-team member approved the current head commit, and the head branch is in the same repository ([#324](https://github.com/MetaMask/github-tools/pull/324))
  - An approval of an earlier commit no longer counts after new commits are pushed, and heads from forks are refused.
  - The merge is pinned to the verified head commit, so GitHub refuses it if the branch moves during the run.
- `merge-approved-pr` with `verify-version-bump: true` accepts the Mobile native version fields ([#324](https://github.com/MetaMask/github-tools/pull/324))
  - `versionName` in `android/app/build.gradle` and `MARKETING_VERSION` in `ios/MetaMask.xcodeproj/project.pbxproj` may change alongside `package.json`, to the same version. Nothing else may change.

## [1.25.0]

### Fixed

- Fall back to the `team-bots` label in `add-team-label` for bot authors missing from `topology.json` ([#327](https://github.com/MetaMask/github-tools/pull/327))
- Point the `[Unreleased]` changelog link at a restored release in `merge-previous-releases` ([#326](https://github.com/MetaMask/github-tools/pull/326))
  - When the merge restores a release newer than the one the `[Unreleased]` compare link starts from, the link now starts from the restored release.

## [1.24.0]

### Changed

- Support dispatching previews by pull request or branch in `publish-preview-oidc` workflow ([#323](https://github.com/MetaMask/github-tools/pull/323))

## [1.23.0]

### Added

- Add `create-signed-commit` composite action ([#320](https://github.com/MetaMask/github-tools/pull/320))
- Add `publish-preview-oidc`, an OIDC variant of the `publish-preview` workflow ([#311](https://github.com/MetaMask/github-tools/pull/311))

## [1.22.2]

### Changed

- Count the earlier release's open changelog PR before `update-release-changelog` warns about left-out PRs ([#309](https://github.com/MetaMask/github-tools/pull/309))
  - A PR that the earlier release branch cherry-picked is no longer reported as missing when the earlier release's open changelog PR already lists it.
- Warn in the changelog PR when restoring from the baseline drops entries that the release branch lists under earlier releases ([#309](https://github.com/MetaMask/github-tools/pull/309))
  - An entry counts as kept when the restored version lists any of its PRs, so rewording is not reported.
- Remove generated "left out" and "dropped entries" warnings from an open changelog PR body once they no longer hold ([#309](https://github.com/MetaMask/github-tools/pull/309))
  - Only whole lines that match a generated warning are removed; text a reviewer added stays.
- Stop `update-release-changelog` quietly, instead of failing, when the release branch moved during generation and the push that moved it started its own run ([#309](https://github.com/MetaMask/github-tools/pull/309))
  - That run publishes the changelog for the new tip. If no such run is found, the run still fails as before.
- Update the changelog proofreader model from `gpt-5.6-terra` to `gpt-6.1-terra` ([#309](https://github.com/MetaMask/github-tools/pull/309))

## [1.22.1]

### Fixed

- Leave PRs already cherry-picked onto the baseline release out of the generated section in `update-release-changelog` ([#307](https://github.com/MetaMask/github-tools/pull/307))
  - While the new release has no section of its own on the release branch, a PR whose cherry-pick is already on the older release's branch is not listed again, even if the older changelog is stale.
  - Entries a reviewer already approved in the open changelog PR are kept, and an entry that also lists another PR is kept.
  - The log and the changelog PR body warn about any left-out PR that the older release's changelog does not list.
- Restore the executable bit on `.github/scripts/update-release-changelog.sh`, which #303 dropped ([#307](https://github.com/MetaMask/github-tools/pull/307))

## [1.22.0]

### Added

- Add an AI changelog proofreader to `update-release-changelog` ([#301](https://github.com/MetaMask/github-tools/pull/301))
  - It runs when `AI_ANALYZER_LITELLM_KEY` is set in the calling workflow's environment.
  - If it fails or no key is set, the changelog PR is still opened, with the title suffix "AI automation failed, not proofread".

### Changed

- Rebuild release changelogs deterministically from a predecessor release baseline in `update-release-changelog` ([#303](https://github.com/MetaMask/github-tools/pull/303))
  - Updater commits record the release commit they cover in a `Changelog-Generated-Through` trailer.
  - `.github/scripts/update-release-changelog.sh` now forwards to the new updater, so existing callers keep working.
  - The `previous-version-ref` input is no longer used and can be removed from callers.
- Preserve finalized changelog history when `merge-previous-releases` merges older release branches ([#300](https://github.com/MetaMask/github-tools/pull/300))

## [1.21.0]

### Added

- feat: add draft-segment-schema-pr action ([#294](https://github.com/MetaMask/github-tools/pull/294))

## [1.20.0]

### Added

- feat(MMQA-1951): add new action to download segment analytics contracts ([#296](https://github.com/MetaMask/github-tools/pull/296))

## [1.19.0]

### Changed

- Tag QA team in feature flag drift Slack notification ([#289](https://github.com/MetaMask/github-tools/pull/289))

### Fixed

- Fix `publish-preview` workflow to target only workspaces when adding resolutions ([#290](https://github.com/MetaMask/github-tools/pull/290))
- Include `src` in preview build artifacts in `publish-preview` workflow ([#291](https://github.com/MetaMask/github-tools/pull/291))

## [1.18.2]

### Fixed

- Count changed lines in `pr-line-check` from the pull request files API, so the count always reflects the pull request's current base branch ([#273](https://github.com/MetaMask/github-tools/pull/273))
- Fix `merge-previous-releases` creating duplicate content when git auto-merges identical changes from both branches ([#283](https://github.com/MetaMask/github-tools/pull/283))

## [1.18.1]

### Fixed

- Include `.yarn/patches` in `publish-preview` build artifacts ([#284](https://github.com/MetaMask/github-tools/pull/284))
- Restrict `merge-previous-releases` to older branches that still have an open/draft release PR targeting `stable`, instead of every older `release/*` branch ([#282](https://github.com/MetaMask/github-tools/pull/282))

## [1.18.0]

### Changed

- Bump `@metamask/auto-changelog` to `^6.2.0` ([#279](https://github.com/MetaMask/github-tools/pull/279), [#281](https://github.com/MetaMask/github-tools/pull/281))

## [1.17.0]

### Fixed

- Prefer manually added team labels (or `external-contributor`) over topology lookup in `add-team-label` ([#272](https://github.com/MetaMask/github-tools/pull/272))
- pass github-token to primary checkout in stable-sync action ([#276](https://github.com/MetaMask/github-tools/pull/276))
- normalize Slack blob links in Playwright test health report ([#274](https://github.com/MetaMask/github-tools/pull/274))
- removed schedule trigger from post-relay-subsidy-balance ([#271](https://github.com/MetaMask/github-tools/pull/271))

## [1.16.0]

### Changed

- chore: Remove `bitrise.yml` dependency and source mobile version from build.gradle/pbxproj instead ([#269](https://github.com/MetaMask/github-tools/pull/269))

## [1.15.0]

### Added

- Add `update-major-version-tag` reusable composite action ([#267](https://github.com/MetaMask/github-tools/pull/267))
  - This action can be used to update the major version tag (e.g., `v1`) for repositories containing GitHub Actions.

## [1.14.0]

### Added

- Support OTA branches in `release-branch-sync` action ([#263](https://github.com/MetaMask/github-tools/pull/263))
- Add `playwright-test-health-report` action for creating reports for Playwright tests, and posting to Slack ([#262](https://github.com/MetaMask/github-tools/pull/262))

### Fixed

- Allow `release-branch-sync` action to reuse branch ([#264](https://github.com/MetaMask/github-tools/pull/264))

## [1.13.0]

### Added

- Add `rename-after-install-and-build` input to the `publish-preview` reusable workflow ([#254](https://github.com/MetaMask/github-tools/pull/254))
  - When set to `true`, the workflow installs dependencies and runs the build _before_ renaming workspace manifests to the preview NPM scope. This ensures snap artifacts (e.g. `dist/bundle.js`, `snap.manifest.json` and its `source.shasum`) are produced with the original `@metamask/...` package name.
  - Defaults to `false` to preserve existing behavior for non-snap consumers.
- Add `BUILD_ENV` secret input to the `publish-preview` reusable workflow
  - Accepts a JSON object of environment variables that will be passed to the build step (e.g. `'{"API_URL":"https://...","LOG_LEVEL":"all"}'`). Useful when the build command needs additional configuration or secret values to produce a valid preview build.

## [1.12.0]

### Changed

- Bump `actionlint` from `1.7.7` to `1.7.12` in the `lint-workflows` workflow ([#259](https://github.com/MetaMask/github-tools/pull/259))

## [1.11.0]

### Added

- Add optional `planning-token` to `add-team-label` action ([#257](https://github.com/MetaMask/github-tools/pull/257))

## [1.10.0]

### Added

- Add `get-token` action to get short-lived access token using OIDC ([#255](https://github.com/MetaMask/github-tools/pull/255))

## [1.9.4]

### Fixed

- fix: drop deleted bitrise.yml from stable-sync preserve list ([#251](https://github.com/MetaMask/github-tools/pull/251))
- ci: fix the announce-release Slack post ([#250](https://github.com/MetaMask/github-tools/pull/250))

## [1.9.3]

### Fixed

- fix: fix `release-branch-sync` failure when there are too many open PRs more recent than the release PR ([#247](https://github.com/MetaMask/github-tools/pull/247))

## [1.9.2]

### Changed

- chore: bump Yarn to 4.14.1 ([#244](https://github.com/MetaMask/github-tools/pull/244))

## [1.9.1]

### Changed

- chore: use single header row for post merge spreadsheet ([#242](https://github.com/MetaMask/github-tools/pull/242))

## [1.9.0]

### Changed

- ci: update all actions to their newest versions to solve "Node.js 20 actions are deprecated" (#234)
- test: multi label + update title (#233)
- test: MMQA-1609 - feature flag registry slack notification and create PR (#229)
- Auto-skip release validation columns from PR labels on main release tabs (#231)

## [1.8.0]

### Added

- Add reusable `publish-preview` workflow for publishing preview builds ([#223](https://github.com/MetaMask/github-tools/pull/223), [#227](https://github.com/MetaMask/github-tools/pull/227))

## [1.7.1]

### Fixed

- fix: resolve merge-approved-pr action path for cross-repo workflow calls ([#224](https://github.com/MetaMask/github-tools/pull/224))

## [1.7.0]

### Changed

- chore: get latest ruby versions and sets the default ruby version to 3.2.9 ([#220](https://github.com/MetaMask/github-tools/pull/220))
- Improve `merge-approved-pr` action with `merge-method` and `verify-version-bump` inputs, and harden bash inputs as env vars ([#201](https://github.com/MetaMask/github-tools/pull/201))

## [1.6.0]

### Changed

- Rename changelog branches to release-changelog/${version} ([#217](https://github.com/MetaMask/github-tools/pull/217))

## [1.5.0]

### Added

- Add workflow **post-relay-subsidy-balance** to post Relay subsidy balance reports to Slack ([#211](https://github.com/MetaMask/github-tools/pull/211))

### Changed

- chore: removes restore-keys from yarn install to prevent cache pollution ([#213](https://github.com/MetaMask/github-tools/pull/213))
- feat: updated replay balance tracker workflow to run at 11:53 and 23:53 ([#212](https://github.com/MetaMask/github-tools/pull/212))

### Fixed

- fix: create_pr_if_not_exists check for closed/merged branches too ([#208](https://github.com/MetaMask/github-tools/pull/208))

## [1.4.4]

### Changed

- add refactor items to release tracker ([#209](https://github.com/MetaMask/github-tools/pull/209))

## [1.4.3]

### Changed

- add chore items to release tracker ([#206](https://github.com/MetaMask/github-tools/pull/206))

### Fixed

- fix: consolidate release scripts and shared git utilities ([#195](https://github.com/MetaMask/github-tools/pull/195))

## [1.4.2]

### Fixed

- Remove need for fetching repository by using GitHub API in skip merge queue check ([#204](https://github.com/MetaMask/github-tools/pull/204))

## [1.4.1]

### Fixed

- Replace CocoaPods specs cache with Pods cache to prevent stale trunk errors in `setup-e2e-env` action ([#202](https://github.com/MetaMask/github-tools/pull/202))

## [1.4.0]

### Changed

- Updated setup-e2e-env action for iOS builds by adding CocoaPods specs caching and enabling Yarn global cache ([#197](https://github.com/MetaMask/github-tools/pull/197))

## [1.3.0]

### Added

- Add action which determines if the merge queue can be safely skipped ([#191](https://github.com/MetaMask/github-tools/pull/191))

## [1.2.0]

### Added

- Created workflow **release-branch-sync** to sync release, stable branches in ([#189](https://github.com/MetaMask/github-tools/pull/189))
- Create workflow **merge-previous-releases** to automate Merging old release branches into new release branches workflow in ([#186](https://github.com/MetaMask/github-tools/pull/186))

## [1.1.4]

### Fixed

- Checkout GitHub tools using ref instead of main branch in `flaky-test-report` and `update-release-changelog` actions ([#184](https://github.com/MetaMask/github-tools/pull/184))

## [1.1.3]

### Fixed

- Prevent changelog PR creation when branches are in sync ([#177](https://github.com/MetaMask/github-tools/pull/177))

## [1.1.2]

### Added

- Adds ability to merge Version Bump PRs with PR comment ([#179](https://github.com/MetaMask/github-tools/pull/179))

### Changed

- Update to use topology.json instead of old teams.json for commits.csv during create release pr ([#180](https://github.com/MetaMask/github-tools/pull/180))

## [1.1.0]

### Added

- Add merging GitHub action ([#172](https://github.com/MetaMask/github-tools/pull/172))

### Changed

- Bump `@metamask/auto-changelog` from `^5.1.0` to `^5.2.0` ([#175](https://github.com/MetaMask/github-tools/pull/175))
  - Adds deduplication for commits with no PR number in subject (non-"Squash & Merge" commits)
  - Merge commits are now deduplicated using commit body instead of the generic merge subject

## [1.0.0]

### Added

- Initial release of `github-tools` ([#174](https://github.com/MetaMask/github-tools/pull/174))
  - `github-tools` was previously used by referencing commit hashes, but this is no longer recommended.

### Changed

- **BREAKING:** Migrate all reusable workflows to composite actions ([#164](https://github.com/MetaMask/github-tools/pull/164), [#166](https://github.com/MetaMask/github-tools/pull/166), [#167](https://github.com/MetaMask/github-tools/pull/167), [#168](https://github.com/MetaMask/github-tools/pull/168), [#169](https://github.com/MetaMask/github-tools/pull/169))
  - All actions are now in the `.github/actions` folder.
  - Instead of passing secrets, actions now use inputs for things like tokens.
  - The `github-tools-version` input of some workflows was removed, since the actions can now determine which version to use automatically.
  - Some inputs were renamed for consistency across actions.
- Bump `actions/checkout` and `actions/setup-node` to `v6` ([#173](https://github.com/MetaMask/github-tools/pull/173))

[Unreleased]: https://github.com/MetaMask/github-tools/compare/v1.33.0...HEAD
[1.33.0]: https://github.com/MetaMask/github-tools/compare/v1.32.0...v1.33.0
[1.32.0]: https://github.com/MetaMask/github-tools/compare/v1.31.1...v1.32.0
[1.31.1]: https://github.com/MetaMask/github-tools/compare/v1.31.0...v1.31.1
[1.31.0]: https://github.com/MetaMask/github-tools/compare/v1.30.0...v1.31.0
[1.30.0]: https://github.com/MetaMask/github-tools/compare/v1.29.0...v1.30.0
[1.29.0]: https://github.com/MetaMask/github-tools/compare/v1.28.0...v1.29.0
[1.28.0]: https://github.com/MetaMask/github-tools/compare/v1.27.0...v1.28.0
[1.27.0]: https://github.com/MetaMask/github-tools/compare/v1.26.1...v1.27.0
[1.26.1]: https://github.com/MetaMask/github-tools/compare/v1.26.0...v1.26.1
[1.26.0]: https://github.com/MetaMask/github-tools/compare/v1.25.0...v1.26.0
[1.25.0]: https://github.com/MetaMask/github-tools/compare/v1.24.0...v1.25.0
[1.24.0]: https://github.com/MetaMask/github-tools/compare/v1.23.0...v1.24.0
[1.23.0]: https://github.com/MetaMask/github-tools/compare/v1.22.2...v1.23.0
[1.22.2]: https://github.com/MetaMask/github-tools/compare/v1.22.1...v1.22.2
[1.22.1]: https://github.com/MetaMask/github-tools/compare/v1.22.0...v1.22.1
[1.22.0]: https://github.com/MetaMask/github-tools/compare/v1.21.0...v1.22.0
[1.21.0]: https://github.com/MetaMask/github-tools/compare/v1.20.0...v1.21.0
[1.20.0]: https://github.com/MetaMask/github-tools/compare/v1.19.0...v1.20.0
[1.19.0]: https://github.com/MetaMask/github-tools/compare/v1.18.2...v1.19.0
[1.18.2]: https://github.com/MetaMask/github-tools/compare/v1.18.1...v1.18.2
[1.18.1]: https://github.com/MetaMask/github-tools/compare/v1.18.0...v1.18.1
[1.18.0]: https://github.com/MetaMask/github-tools/compare/v1.17.0...v1.18.0
[1.17.0]: https://github.com/MetaMask/github-tools/compare/v1.16.0...v1.17.0
[1.16.0]: https://github.com/MetaMask/github-tools/compare/v1.15.0...v1.16.0
[1.15.0]: https://github.com/MetaMask/github-tools/compare/v1.14.0...v1.15.0
[1.14.0]: https://github.com/MetaMask/github-tools/compare/v1.13.0...v1.14.0
[1.13.0]: https://github.com/MetaMask/github-tools/compare/v1.12.0...v1.13.0
[1.12.0]: https://github.com/MetaMask/github-tools/compare/v1.11.0...v1.12.0
[1.11.0]: https://github.com/MetaMask/github-tools/compare/v1.10.0...v1.11.0
[1.10.0]: https://github.com/MetaMask/github-tools/compare/v1.9.4...v1.10.0
[1.9.4]: https://github.com/MetaMask/github-tools/compare/v1.9.3...v1.9.4
[1.9.3]: https://github.com/MetaMask/github-tools/compare/v1.9.2...v1.9.3
[1.9.2]: https://github.com/MetaMask/github-tools/compare/v1.9.1...v1.9.2
[1.9.1]: https://github.com/MetaMask/github-tools/compare/v1.9.0...v1.9.1
[1.9.0]: https://github.com/MetaMask/github-tools/compare/v1.8.0...v1.9.0
[1.8.0]: https://github.com/MetaMask/github-tools/compare/v1.7.1...v1.8.0
[1.7.1]: https://github.com/MetaMask/github-tools/compare/v1.7.0...v1.7.1
[1.7.0]: https://github.com/MetaMask/github-tools/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/MetaMask/github-tools/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/MetaMask/github-tools/compare/v1.4.4...v1.5.0
[1.4.4]: https://github.com/MetaMask/github-tools/compare/v1.4.3...v1.4.4
[1.4.3]: https://github.com/MetaMask/github-tools/compare/v1.4.2...v1.4.3
[1.4.2]: https://github.com/MetaMask/github-tools/compare/v1.4.1...v1.4.2
[1.4.1]: https://github.com/MetaMask/github-tools/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/MetaMask/github-tools/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/MetaMask/github-tools/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/MetaMask/github-tools/compare/v1.1.4...v1.2.0
[1.1.4]: https://github.com/MetaMask/github-tools/compare/v1.1.3...v1.1.4
[1.1.3]: https://github.com/MetaMask/github-tools/compare/v1.1.2...v1.1.3
[1.1.2]: https://github.com/MetaMask/github-tools/compare/v1.1.0...v1.1.2
[1.1.0]: https://github.com/MetaMask/github-tools/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/MetaMask/github-tools/releases/tag/v1.0.0
