import { normalizeTeamSlug } from '../shared/topology.mts';
import type { PullRequest, Reminder } from './types.mts';

// Groups PRs by the teams still requested as reviewers. A PR with more than
// `sharedTeamThreshold` teams has no single owner, so it goes to the fallback
// team, like a PR with no team.
export function classifyPullRequests(
  pullRequests: PullRequest[],
  {
    ownerTeams,
    sharedTeamThreshold,
  }: { ownerTeams?: string[] | undefined; sharedTeamThreshold: number },
): Reminder {
  const owners = ownerTeams?.map(normalizeTeamSlug);
  const reminder: Reminder = {
    byTeam: {},
    fallback: { sharedByManyTeams: [], noTeam: [] },
  };

  for (const pullRequest of pullRequests) {
    const teams = new Set(
      pullRequest.requestedTeams
        .map(normalizeTeamSlug)
        .filter((team) => !owners || owners.includes(team)),
    );

    if (teams.size > sharedTeamThreshold) {
      reminder.fallback.sharedByManyTeams.push(pullRequest);
    } else if (teams.size > 0) {
      for (const team of teams) {
        (reminder.byTeam[team] ??= []).push(pullRequest);
      }
    } else {
      reminder.fallback.noTeam.push(pullRequest);
    }
  }

  return reminder;
}
