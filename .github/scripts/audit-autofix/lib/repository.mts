import { git } from '../../shared/cli.mts';

// The repository the caller runs this for (`AUDIT_CANONICAL_REPO`); a fork run must not act like it.
export function canonicalRepo(): string | undefined {
  const configured = process.env.AUDIT_CANONICAL_REPO ?? '';
  return configured.length > 0 ? configured : undefined;
}

// The repository the workflow runs in, or the canonical one when run by hand.
export function currentRepo(): string {
  const repository = process.env.GITHUB_REPOSITORY ?? '';
  const found = repository.length > 0 ? repository : canonicalRepo();
  if (found === undefined) {
    throw new Error('Set GITHUB_REPOSITORY or AUDIT_CANONICAL_REPO.');
  }
  return found;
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
