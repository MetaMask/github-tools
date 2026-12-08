import { Octokit } from 'octokit';

/**
 * Creates an Octokit client. It retries every method, writes included, so pass
 * `request: { retries: 0 }` on a request that must not be repeated.
 *
 * This is used instead of the client from `@actions/github` because that one
 * does not retry requests. Don't swap it for that client without keeping the
 * retries.
 *
 * @param token - The GitHub token to authenticate with.
 * @param options - Extra Octokit options.
 * @returns The Octokit client.
 */
export function createOctokit(
  token: string,
  options: ConstructorParameters<typeof Octokit>[0] = {},
): Octokit {
  return new Octokit({ auth: token, ...options });
}
