/** An open Dependabot pull request. */
export type PullRequest = {
  /** The pull request number. */
  number: number;
  /** The pull request title. */
  title: string;
  /** The link to the pull request. */
  url: string;
  /** The slugs of the teams still requested as reviewers. */
  requestedTeams: string[];
  /** The state of the latest commit's checks, `unknown` when there are none. */
  ciState: 'passing' | 'failing' | 'pending' | 'unknown';
};

/** The PRs to remind about, grouped by who handles them. */
export type Reminder = {
  /** The PRs each team owns, keyed by team slug. */
  byTeam: Map<string, PullRequest[]>;
  /** The PRs the maintainer team handles. */
  maintainer: {
    /** The PRs with more teams than the shared team threshold. */
    sharedByManyTeams: PullRequest[];
    /** The PRs with no team to own them. */
    noTeam: PullRequest[];
  };
};
