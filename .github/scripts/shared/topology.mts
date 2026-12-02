import { ghApi } from './github-cli.mts';
import type { GhOptions } from './github-cli.mts';

/** `topology.json` from MetaMask-planning, keyed by team. */
export type Topology = Record<
  string,
  { githubHandle?: string; slackHandle?: { team?: string } } | null
>;

// Turns `@MetaMask/Core-Platform` into `core-platform`.
export function normalizeTeamSlug(team: string): string {
  return team
    .trim()
    .toLowerCase()
    .replace(/^@/u, '')
    .replace(/^metamask\//u, '');
}

export async function fetchTopology({
  ref = 'main',
  gh,
}: {
  ref?: string;
  gh: GhOptions;
}): Promise<Topology> {
  const output = await ghApi(
    [
      '-H',
      'Accept: application/vnd.github.raw',
      `repos/MetaMask/MetaMask-planning/contents/topology.json?ref=${encodeURIComponent(ref)}`,
    ],
    { ...gh, retry: true },
  );
  const topology: unknown = JSON.parse(output);
  if (
    typeof topology !== 'object' ||
    topology === null ||
    Array.isArray(topology)
  ) {
    throw new Error('topology.json is not a JSON object');
  }
  return topology as Topology;
}

// The team's Slack user group handle, such as `@core-platform-team`.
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
