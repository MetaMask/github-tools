export type PullRequest = {
  number: number;
  title: string;
  url: string;
  requestedTeams: string[];
  ciState: 'passing' | 'failing' | 'pending' | 'unknown';
};

export type Reminder = {
  byTeam: Map<string, PullRequest[]>;
  maintainer: {
    sharedByManyTeams: PullRequest[];
    noTeam: PullRequest[];
  };
};
