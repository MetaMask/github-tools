import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

import { createOctokit } from '../shared/octokit.mts';

type Fetch = () => Promise<Response>;

// Answers with each status in turn, then keeps answering with the last one.
function fetchRespondingWith(...statuses: number[]): Mock<Fetch> {
  const respond = vi.fn<Fetch>();
  statuses.forEach((status) => {
    respond.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'reply' }), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  });
  return respond;
}

describe('octokit', () => {
  describe('createOctokit', () => {
    function clientUsing(
      respond: Mock<Fetch>,
    ): ReturnType<typeof createOctokit> {
      return createOctokit('token', {
        request: { fetch: respond },
        retry: { retryAfterBaseValue: 1 },
      });
    }

    it('retries a server error', async () => {
      const respond = fetchRespondingWith(502, 200);
      const octokit = clientUsing(respond);

      await octokit.rest.repos.get({ owner: 'o', repo: 'r' });

      expect(respond).toHaveBeenCalledTimes(2);
    });

    it('does not retry a request that cannot succeed later', async () => {
      const respond = fetchRespondingWith(404);
      const octokit = clientUsing(respond);

      const result = octokit.rest.repos.get({ owner: 'o', repo: 'r' });

      await expect(result).rejects.toMatchObject({ status: 404 });
      expect(respond).toHaveBeenCalledTimes(1);
    });

    it('does not retry when the request opts out, for a write', async () => {
      const respond = fetchRespondingWith(502, 200);
      const octokit = clientUsing(respond);

      const result = octokit.rest.issues.createComment({
        owner: 'o',
        repo: 'r',
        issue_number: 1,
        body: 'hi',
        request: { retries: 0 },
      });

      await expect(result).rejects.toMatchObject({ status: 502 });
      expect(respond).toHaveBeenCalledTimes(1);
    });
  });
});
