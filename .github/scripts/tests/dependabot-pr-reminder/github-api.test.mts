import type { Octokit } from '@octokit/rest';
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

type Graphql = (query: string, variables: object) => Promise<unknown>;

// One response per page, each pointing at the next one except the last.
function octokitReturning(...pages: Node[][]): {
  octokit: Octokit;
  graphql: Mock<Graphql>;
} {
  const graphql = vi.fn<Graphql>();
  pages.forEach((nodes, index) => {
    const hasNextPage = index < pages.length - 1;
    graphql.mockResolvedValueOnce({
      search: {
        pageInfo: {
          hasNextPage,
          endCursor: hasNextPage ? `cursor-${index}` : null,
        },
        nodes,
      },
    });
  });
  return { octokit: { graphql } as unknown as Octokit, graphql };
}

async function fetchFrom(...pages: Node[][]): Promise<PullRequest[]> {
  return await fetchDependabotPullRequests(
    octokitReturning(...pages).octokit,
    'MetaMask/core',
  );
}

describe('github-api', () => {
  describe('fetchDependabotPullRequests', () => {
    it('needs one request for one page and searches for open Dependabot PRs', async () => {
      const { octokit, graphql } = octokitReturning([node()]);

      await fetchDependabotPullRequests(octokit, 'MetaMask/core');

      expect(graphql).toHaveBeenCalledTimes(1);
      expect(graphql.mock.calls[0]?.[1]).toStrictEqual({
        searchQuery:
          'repo:MetaMask/core is:pr is:open draft:false author:app/dependabot',
        endCursor: null,
      });
    });

    it('follows the cursor to the next page and maps the PRs of every page', async () => {
      const { octokit, graphql } = octokitReturning(
        [node({ number: 1 })],
        [node({ number: 2 })],
      );

      const pullRequests = await fetchDependabotPullRequests(
        octokit,
        'MetaMask/core',
      );

      expect(pullRequests.map(({ number }) => number)).toStrictEqual([1, 2]);
      expect(graphql).toHaveBeenCalledTimes(2);
      expect(graphql.mock.calls[1]?.[1]).toMatchObject({
        endCursor: 'cursor-0',
      });
    });

    it('maps a PR', async () => {
      const pullRequests = await fetchFrom([node()]);

      expect(pullRequests[0]).toStrictEqual({
        number: 7,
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
        node({ commits: { nodes: [{ commit: { statusCheckRollup } }] } }),
      ]);

      expect(pullRequests[0]?.ciState).toBe(ciState);
    });
  });
});
