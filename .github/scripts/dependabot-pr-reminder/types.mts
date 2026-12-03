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
 * The PRs to remind about, grouped by who handles them.
 *
 * @property byTeam - The PRs each team owns, keyed by team slug.
 * @property maintainer - The PRs the maintainer team handles.
 * @property maintainer.sharedByManyTeams - The PRs with more teams than the shared team threshold.
 * @property maintainer.noTeam - The PRs with no team to own them.
 */
export type Reminder = {
  byTeam: Map<string, PullRequest[]>;
  maintainer: {
    sharedByManyTeams: PullRequest[];
    noTeam: PullRequest[];
  };
};
