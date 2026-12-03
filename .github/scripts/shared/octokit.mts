import type { getOctokit } from '@actions/github';
import { GitHub, getOctokitOptions } from '@actions/github/lib/utils';
import { paginateGraphQL } from '@octokit/plugin-paginate-graphql';
import type { paginateGraphQLInterface } from '@octokit/plugin-paginate-graphql';
import { retry } from '@octokit/plugin-retry';

type OctokitPlugin = Parameters<typeof getOctokit>[2];

// The plugins' types come from the root @octokit/core, which is not the one
// @actions/github uses, so they are cast to its plugin type.
const RetryingOctokit = GitHub.plugin(
  retry as unknown as OctokitPlugin,
  paginateGraphQL as unknown as OctokitPlugin,
);

/** An Octokit client that retries failed requests and paginates GraphQL. */
export type Octokit = InstanceType<typeof GitHub> & paginateGraphQLInterface;

/**
 * Creates an Octokit client. It retries every method, writes included, so pass
 * `request: { retries: 0 }` on a request that must not be repeated.
 *
 * @param token - The GitHub token to authenticate with.
 * @param options - Extra Octokit options.
 * @returns The Octokit client.
 */
export function createOctokit(
  token: string,
  options: Parameters<typeof getOctokitOptions>[1] = {},
): Octokit {
  return new RetryingOctokit(getOctokitOptions(token, options)) as Octokit;
}
