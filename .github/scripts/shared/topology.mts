import type { Octokit } from './octokit.mts';

/**
 * A team's entry in `topology.json`.
 *
 * @property githubHandle - The team's GitHub handle, such as `@MetaMask/core-platform`.
 * @property slackHandle - The team's Slack handles.
 * @property slackHandle.team - The team's Slack user group handle, such as `@core-platform-team`.
 */
type TopologyTeam = {
  githubHandle?: string;
  slackHandle?: { team?: string };
};

/** `topology.json` from MetaMask-planning, keyed by team. */
export type Topology = Record<string, TopologyTeam | null>;

/**
 * Turns `@MetaMask/Core-Platform` into `core-platform`.
 *
 * @param team - The team handle or slug.
 * @returns The lowercase slug without the `@` or the `metamask/` prefix.
 */
export function normalizeTeamSlug(team: string): string {
  return team
    .trim()
    .toLowerCase()
    .replace(/^@/u, '')
    .replace(/^metamask\//u, '');
}

export async function fetchTopology(octokit: Octokit): Promise<Topology> {
  const { data } = await octokit.rest.repos.getContent({
    owner: 'MetaMask',
    repo: 'MetaMask-planning',
    path: 'topology.json',
    mediaType: { format: 'raw' },
  });
  if (typeof data !== 'string') {
    throw new Error('topology.json was not returned as raw text');
  }
  const topology: unknown = JSON.parse(data);
  if (
    typeof topology !== 'object' ||
    topology === null ||
    Array.isArray(topology)
  ) {
    throw new Error('topology.json is not a JSON object');
  }
  return topology as Topology;
}

/**
 * Finds the team's Slack user group handle, such as `@core-platform-team`.
 *
 * @param topology - The parsed `topology.json`.
 * @param slug - The team handle or slug to look up.
 * @returns The Slack handle, or `undefined` when the team has none.
 */
export function getSlackHandle(
  topology: Topology,
  slug: string,
): string | undefined {
  const wanted = normalizeTeamSlug(slug);
  const team = Object.values(topology).find(
    (candidate) =>
      typeof candidate?.githubHandle === 'string' &&
      normalizeTeamSlug(candidate.githubHandle) === wanted,
  );
  const handle = team?.slackHandle?.team;
  return typeof handle === 'string' && handle.trim()
    ? handle.trim()
    : undefined;
}
