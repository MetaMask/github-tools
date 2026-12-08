import {
  create,
  nullable,
  optional,
  record,
  string,
  type,
} from '@metamask/superstruct';
import type { Infer } from '@metamask/superstruct';
import type { Octokit } from 'octokit';

const TopologyStruct = record(
  string(),
  nullable(
    type({
      githubHandle: optional(string()),
      slackHandle: optional(type({ team: optional(string()) })),
    }),
  ),
);

/**
 * The teams in `MetaMask/MetaMask-planning`'s `topology.json`, keyed by team
 * key. Only the fields that the scripts read are typed: a team's
 * `githubHandle` (such as `@MetaMask/core-platform`) and its
 * `slackHandle.team` (the Slack user group handle, such as
 * `@core-platform-team`).
 */
export type Topology = Infer<typeof TopologyStruct>;

/**
 * Checks the fields of `topology.json` that the scripts read.
 *
 * @param text - The content of the topology file.
 * @returns The topology.
 * @throws When the JSON is invalid or a team has a field of the wrong type.
 */
export function parseTopology(text: string): Topology {
  try {
    const parsed: unknown = JSON.parse(text);
    // A superstruct `record` also accepts an array, so rule it out here.
    if (Array.isArray(parsed)) {
      throw new Error('expected an object of teams, but received an array');
    }
    return create(parsed, TopologyStruct);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`topology.json is invalid: ${message}`);
  }
}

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

/**
 * Fetches and checks `topology.json` from `MetaMask-planning`'s default branch.
 *
 * @param octokit - The Octokit client to read the file with.
 * @returns The topology.
 */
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
  return parseTopology(data);
}

/**
 * Uses the topology to look up a team's Slack handle (e.g.
 * `@core-platform-team`) by its GitHub handle.
 *
 * @param topology - The parsed `topology.json`.
 * @param githubHandle - The GitHub team handle or slug to look up.
 * @returns The Slack handle, or `undefined` when the team has none.
 */
export function getTeamSlackHandle(
  topology: Topology,
  githubHandle: string,
): string | undefined {
  const normalizedGithubHandle = normalizeTeamSlug(githubHandle);
  const team = Object.values(topology).find(
    (candidate) =>
      typeof candidate?.githubHandle === 'string' &&
      normalizeTeamSlug(candidate.githubHandle) === normalizedGithubHandle,
  );
  const slackHandle = team?.slackHandle?.team?.trim();
  return slackHandle === '' ? undefined : slackHandle;
}
