// Prints the title for the audit autofix PR: the base title plus one `cp-<version>` token for every
// release branch that is not merged into `stable` yet. With --current <title>, prints nothing when a
// person has edited the title, so a rolling run leaves it alone.
//   node .github/scripts/audit-autofix/audit-pr-title.mts [--current <title>]
// Runs in the trusted publish job, so it imports nothing that needs an install.
import { argValue } from '../shared/cli.mts';
import { ghApi } from '../shared/gh-api.mts';
import {
  isGeneratedTitle,
  prTitle,
  unmergedReleases,
} from './lib/audit-autofix.mts';

const STABLE_BRANCH = 'stable';
const repo = process.env.GH_REPO ?? process.env.GITHUB_REPOSITORY;

const current = argValue('--current');
if (current !== undefined && !isGeneratedTitle(current)) {
  console.error('::notice::The PR title was edited; leaving it alone.');
} else {
  console.log(prTitle(releases()));
}

function releases(): string[] {
  try {
    const stable = JSON.parse(
      Buffer.from(
        ghApi(`/repos/${repo}/contents/package.json?ref=${STABLE_BRANCH}`, {
          jq: '.content',
        }).trim(),
        'base64',
      ).toString('utf8'),
    ) as { version: string };
    const refs = ghApi(`/repos/${repo}/git/matching-refs/heads/release/`, {
      paginate: true,
      jq: '.[].ref',
    })
      .split('\n')
      .filter(Boolean);
    return unmergedReleases(refs, stable.version);
  } catch (error) {
    // A title without tokens is better than no PR.
    console.error(
      `::warning::Could not list the unmerged releases: ${String(error)}`,
    );
    return [];
  }
}
