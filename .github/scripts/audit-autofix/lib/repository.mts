import { git } from '../../shared/cli.mts';

/** The repository these scripts are written for; a fork run must not act like it. */
export const CANONICAL_REPO = 'MetaMask/metamask-extension';

// The repository the workflow runs in, or the canonical one when run by hand.
export function currentRepo(): string {
  const repository = process.env.GITHUB_REPOSITORY ?? '';
  return repository.length > 0 ? repository : CANONICAL_REPO;
}

// The repository whose issues hold the audit tracking issues: `ISSUES_REPO` when set (a fork test reads
// the upstream issues), else `fallback`.
export function issuesRepo(fallback: string = currentRepo()): string {
  const configured = process.env.ISSUES_REPO ?? '';
  return configured.length > 0 ? configured : fallback;
}

// What the working tree changed in `yarn.lock` against HEAD, with no context lines.
export function lockfileDiff(): string {
  return git('diff', 'HEAD', '-U0', '--no-color', '--', 'yarn.lock');
}
