import { retry } from '@octokit/plugin-retry';
import { Octokit } from '@octokit/rest';

// The plugin's types come from a newer @octokit/core than @octokit/rest uses.
const RetryingOctokit = Octokit.plugin(
  retry as unknown as Parameters<typeof Octokit.plugin>[0],
);

// Retries server errors and network failures, for every method. Pass
// `request: { retries: 0 }` on a request that is not safe to repeat.
export function createOctokit(
  token: string,
  options: ConstructorParameters<typeof RetryingOctokit>[0] = {},
): Octokit {
  return new RetryingOctokit({ auth: token, ...options });
}
