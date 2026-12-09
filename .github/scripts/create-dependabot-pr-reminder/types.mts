/**
 * An open Dependabot pull request.
 *
 * @property number - The pull request number.
 * @property title - The pull request title.
 * @property url - The link to the pull request.
 * @property requestedTeams - The slugs of the teams still requested as reviewers.
 * @property ciState - The state of the latest commit's checks, `unknown` when there are none.
 */
export type PullRequest = {
  number: number;
  title: string;
  url: string;
  requestedTeams: string[];
  ciState: 'passing' | 'failing' | 'pending' | 'unknown';
};

/**
 * The PRs to remind about, grouped by who owns them.
 *
 * @property byOwner - The PRs each owner has, keyed by team slug.
 * @property sharedByManyOwners - The PRs with more owners than the shared team threshold.
 * @property withNoOwners - The PRs with no owner.
 */
export type PullRequests = {
  byOwner: Map<string, PullRequest[]>;
  sharedByManyOwners: PullRequest[];
  withNoOwners: PullRequest[];
};
