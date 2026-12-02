import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

import { fetchDependabotPullRequests } from '../../dependabot-pr-reminder/github-api.mts';
import type { PullRequest } from '../../dependabot-pr-reminder/types.mts';

type Node = {
  number: number;
  title: string;
  url: string;
  reviewRequests: {
    nodes: {
      requestedReviewer: { __typename: string; slug?: string } | null;
    }[];
  };
  commits: {
    nodes: { commit: { statusCheckRollup: { state: string } | null } }[];
  };
};

function node(overrides: Partial<Node> = {}): Node {
  return {
    number: 7,
    title: 'Bump foo',
    url: 'https://github.com/MetaMask/example/pull/7',
    reviewRequests: { nodes: [] },
    commits: { nodes: [{ commit: { statusCheckRollup: null } }] },
    ...overrides,
  };
}

type Run = (args: string[]) => Promise<string>;

function runReturning(...pages: Node[][]): Mock<Run> {
  return vi
    .fn<Run>()
    .mockResolvedValue(
      JSON.stringify(pages.map((nodes) => ({ data: { search: { nodes } } }))),
    );
}

async function fetchFrom(...pages: Node[][]): Promise<PullRequest[]> {
  return await fetchDependabotPullRequests('MetaMask/core', {
    environment: {},
    run: runReturning(...pages),
  });
}

describe('github-api', () => {
  describe('fetchDependabotPullRequests', () => {
    it('needs one request for one page and searches for open Dependabot PRs', async () => {
      const run = runReturning([node()]);
      await fetchDependabotPullRequests('MetaMask/core', {
        environment: {},
        run,
      });

      expect(run).toHaveBeenCalledTimes(1);
      expect(run.mock.calls[0]?.[0]).toContain(
        'searchQuery=repo:MetaMask/core is:pr is:open draft:false author:app/dependabot',
      );
    });

    it('maps the PRs of every page', async () => {
      const pullRequests = await fetchFrom(
        [node({ number: 1 })],
        [node({ number: 2 })],
      );

      expect(pullRequests.map(({ number }) => number)).toStrictEqual([1, 2]);
      expect(pullRequests[0]).toStrictEqual({
        number: 1,
        title: 'Bump foo',
        url: 'https://github.com/MetaMask/example/pull/7',
        requestedTeams: [],
        ciState: 'unknown',
      });
    });

    it('keeps requested teams and ignores requested users', async () => {
      const pullRequests = await fetchFrom([
        node({
          reviewRequests: {
            nodes: [
              { requestedReviewer: { __typename: 'Team', slug: 'wallet' } },
              { requestedReviewer: { __typename: 'User' } },
              { requestedReviewer: null },
            ],
          },
        }),
      ]);

      expect(pullRequests[0]?.requestedTeams).toStrictEqual(['wallet']);
    });

    it.each([
      [{ state: 'SUCCESS' }, 'passing'],
      [{ state: 'FAILURE' }, 'failing'],
      [{ state: 'ERROR' }, 'failing'],
      [{ state: 'PENDING' }, 'pending'],
      [{ state: 'EXPECTED' }, 'pending'],
      [null, 'unknown'],
    ])('maps the status %j to %s', async (statusCheckRollup, ciState) => {
      const pullRequests = await fetchFrom([
        node({
          commits: { nodes: [{ commit: { statusCheckRollup } }] },
        }),
      ]);

      expect(pullRequests[0]?.ciState).toBe(ciState);
    });
  });
});
