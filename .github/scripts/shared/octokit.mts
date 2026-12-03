import { Octokit } from 'octokit';

// Retries server errors and network failures, for every method. Pass
// `request: { retries: 0 }` on a request that is not safe to repeat.
export function createOctokit(
  token: string,
  options: ConstructorParameters<typeof Octokit>[0] = {},
): Octokit {
  return new Octokit({ auth: token, ...options });
}
