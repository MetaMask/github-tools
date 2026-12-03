import { normalizeTeamSlug } from '../shared/topology.mts';
import type { PullRequest, Reminder } from './types.mts';

/**
 * Groups PRs by the teams still requested as reviewers. A PR with more than
 * `sharedTeamThreshold` teams has no single owner, so it goes to the maintainer
 * team, like a PR with no team.
 *
 * @param pullRequests - The open Dependabot PRs.
 * @param options - The options.
 * @param options.ownerTeams - Only these teams are reminded, or every team when omitted.
 * @param options.sharedTeamThreshold - The most teams a PR can have and still be owned by them.
 * @returns The PRs grouped by team, plus the ones the maintainer team handles.
 */
export function classifyPullRequests(
  pullRequests: PullRequest[],
  {
    ownerTeams,
    sharedTeamThreshold,
  }: { ownerTeams?: string[] | undefined; sharedTeamThreshold: number },
): Reminder {
  const owners = ownerTeams?.map(normalizeTeamSlug);
  const reminder: Reminder = {
    byTeam: new Map(),
    maintainer: { sharedByManyTeams: [], noTeam: [] },
  };

  for (const pullRequest of pullRequests) {
    const teams = new Set(
      pullRequest.requestedTeams
        .map(normalizeTeamSlug)
        .filter((team) => !owners || owners.includes(team)),
    );

    if (teams.size > sharedTeamThreshold) {
      reminder.maintainer.sharedByManyTeams.push(pullRequest);
    } else if (teams.size > 0) {
      for (const team of teams) {
        const teamPullRequests = reminder.byTeam.get(team);
        if (teamPullRequests) {
          teamPullRequests.push(pullRequest);
        } else {
          reminder.byTeam.set(team, [pullRequest]);
        }
      }
    } else {
      reminder.maintainer.noTeam.push(pullRequest);
    }
  }

  return reminder;
}
