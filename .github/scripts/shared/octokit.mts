import { Octokit } from '@octokit/rest';

import { retry } from './retry.mts';

export function createOctokit(token: string): Octokit {
  return new Octokit({ auth: token });
}

// Octokit doesn't retry. Only retry what can succeed later: rate limits and
// server errors, which is also how Octokit reports network failures. A 401, 403
// or 404 can't, and retrying would only use up the rate limit.
function isTransient(error: unknown): boolean {
  const { status, message } = error as { status?: number; message?: string };
  if (typeof status !== 'number') {
    return false;
  }
  return (
    status === 429 ||
    status >= 500 ||
    (status === 403 && /rate limit/iu.test(message ?? ''))
  );
}

// For requests that are safe to repeat, such as reads and queries. Never wrap a
// write, since a retried request could be applied twice.
export async function retryTransient<Result>(
  request: () => Promise<Result>,
  sleep?: (milliseconds: number) => Promise<void>,
): Promise<Result> {
  return await retry(request, {
    maxAttempts: 3,
    delayMilliseconds: 2_000,
    shouldRetry: isTransient,
    sleep,
  });
}
