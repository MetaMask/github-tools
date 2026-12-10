import type { Octokit } from 'octokit';
import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

import { fetchDependabotPullRequests } from './github-api.mts';
import type { PullRequest } from './types.mts';

type Node = {
  number: number;
  title: string;
  url: string;
  commits: {
    nodes: { commit: { statusCheckRollup: { state: string } | null } }[];
  };
};

type Reviewer = { __typename: string; slug?: string } | null;

type ReviewNode = {
  number: number;
  reviewRequests: { nodes: { requestedReviewer: Reviewer }[] };
};

function node(overrides: Partial<Node> = {}): Node {
  return {
    number: 7,
    title: 'Bump foo',
    url: 'https://github.com/MetaMask/example/pull/7',
    commits: { nodes: [{ commit: { statusCheckRollup: null } }] },
    ...overrides,
  };
}

function reviewNode(number: number, reviewers: Reviewer[]): ReviewNode {
  return {
    number,
    reviewRequests: {
      nodes: reviewers.map((requestedReviewer) => ({ requestedReviewer })),
    },
  };
}

type Paginate = (query: string, variables: object) => Promise<unknown>;

function clientReturning(nodes: object[]): {
  octokit: Octokit;
  paginate: Mock<Paginate>;
} {
  const paginate = vi.fn<Paginate>().mockResolvedValue({
    search: { pageInfo: { hasNextPage: false, endCursor: null }, nodes },
  });
  return { octokit: { graphql: { paginate } } as unknown as Octokit, paginate };
}

async function fetchFrom(
  nodes: Node[],
  reviewNodes: ReviewNode[] = [],
): Promise<PullRequest[]> {
  return await fetchDependabotPullRequests(
    clientReturning(nodes).octokit,
    clientReturning(reviewNodes).octokit,
    'MetaMask/core',
  );
}

describe('github-api', () => {
  describe('fetchDependabotPullRequests', () => {
    it('searches for open Dependabot PRs with both clients', async () => {
      const pullRequests = clientReturning([node()]);
      const reviews = clientReturning([]);

      await fetchDependabotPullRequests(
        pullRequests.octokit,
        reviews.octokit,
        'MetaMask/core',
      );

      const variables = {
        searchQuery:
          'repo:MetaMask/core is:pr is:open draft:false author:app/dependabot',
      };
      expect(pullRequests.paginate.mock.calls[0]?.[1]).toStrictEqual(variables);
      expect(reviews.paginate.mock.calls[0]?.[1]).toStrictEqual(variables);
    });

    it('reads the PRs and the requested teams with different clients', async () => {
      const pullRequests = clientReturning([node()]);
      const reviews = clientReturning([]);

      await fetchDependabotPullRequests(
        pullRequests.octokit,
        reviews.octokit,
        'MetaMask/core',
      );

      expect(pullRequests.paginate.mock.calls[0]?.[0]).not.toContain(
        'reviewRequests',
      );
      expect(reviews.paginate.mock.calls[0]?.[0]).toContain('reviewRequests');
      expect(reviews.paginate.mock.calls[0]?.[0]).not.toContain(
        'statusCheckRollup',
      );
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
      const pullRequests = await fetchFrom(
        [node({ number: 7 }), node({ number: 8 })],
        [
          reviewNode(7, [
            { __typename: 'Team', slug: 'wallet' },
            { __typename: 'User' },
            null,
          ]),
          reviewNode(8, [{ __typename: 'Team', slug: 'core-platform' }]),
        ],
      );

      expect(pullRequests.map((pr) => pr.requestedTeams)).toStrictEqual([
        ['wallet'],
        ['core-platform'],
      ]);
    });

    it('gives a PR with no review request entry no teams', async () => {
      const pullRequests = await fetchFrom(
        [node({ number: 7 })],
        [reviewNode(9, [{ __typename: 'Team', slug: 'other' }])],
      );

      expect(pullRequests[0]?.requestedTeams).toStrictEqual([]);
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
