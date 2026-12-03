import { normalizeTeamSlug } from '../shared/topology.mts';
import type { PullRequest, PullRequests } from './types.mts';

/**
 * Groups PRs by the teams still requested as reviewers. A PR with more than
 * `sharedTeamThreshold` owners has no single owner, so the maintainer team
 * handles it, like a PR with no owner.
 *
 * @param pullRequests - The open Dependabot PRs.
 * @param options - The options.
 * @param options.ownerTeams - Only these teams are reminded, or every team when omitted.
 * @param options.sharedTeamThreshold - The most owners a PR can have and still be owned by them.
 * @returns The PRs grouped by owner.
 */
export function classifyPullRequests(
  pullRequests: PullRequest[],
  {
    ownerTeams,
    sharedTeamThreshold,
  }: { ownerTeams?: string[] | undefined; sharedTeamThreshold: number },
): PullRequests {
  const allowedOwners = ownerTeams?.map(normalizeTeamSlug);
  const grouped: PullRequests = {
    byOwner: new Map(),
    sharedByManyOwners: [],
    withNoOwners: [],
  };

  for (const pullRequest of pullRequests) {
    const requestedOwners = new Set(
      pullRequest.requestedTeams
        .map(normalizeTeamSlug)
        .filter((team) => !allowedOwners || allowedOwners.includes(team)),
    );

    if (requestedOwners.size > sharedTeamThreshold) {
      grouped.sharedByManyOwners.push(pullRequest);
    } else if (requestedOwners.size > 0) {
      for (const owner of requestedOwners) {
        const ownerPullRequests = grouped.byOwner.get(owner);
        if (ownerPullRequests) {
          ownerPullRequests.push(pullRequest);
        } else {
          grouped.byOwner.set(owner, [pullRequest]);
        }
      }
    } else {
      grouped.withNoOwners.push(pullRequest);
    }
  }

  return grouped;
}
