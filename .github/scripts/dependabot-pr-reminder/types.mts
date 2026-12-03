/** An open Dependabot pull request. */
export type PullRequest = {
  number: number;
  title: string;
  url: string;
  requestedTeams: string[];
  ciState: 'passing' | 'failing' | 'pending' | 'unknown';
};

/** The PRs to remind about, grouped by who handles them. */
export type Reminder = {
  byTeam: Map<string, PullRequest[]>;
  maintainer: {
    sharedByManyTeams: PullRequest[];
    noTeam: PullRequest[];
  };
};
