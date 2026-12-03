import type { Octokit } from 'octokit';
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

type Paginate = (query: string, variables: object) => Promise<unknown>;

function octokitReturning(nodes: Node[]): {
  octokit: Octokit;
  paginate: Mock<Paginate>;
} {
  const paginate = vi.fn<Paginate>().mockResolvedValue({
    search: { pageInfo: { hasNextPage: false, endCursor: null }, nodes },
  });
  return { octokit: { graphql: { paginate } } as unknown as Octokit, paginate };
}

async function fetchFrom(nodes: Node[]): Promise<PullRequest[]> {
  return await fetchDependabotPullRequests(
    octokitReturning(nodes).octokit,
    'MetaMask/core',
  );
}

describe('github-api', () => {
  describe('fetchDependabotPullRequests', () => {
    it('searches for open Dependabot PRs', async () => {
      const { octokit, paginate } = octokitReturning([node()]);

      await fetchDependabotPullRequests(octokit, 'MetaMask/core');

      expect(paginate.mock.calls[0]?.[1]).toStrictEqual({
        searchQuery:
          'repo:MetaMask/core is:pr is:open draft:false author:app/dependabot',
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
