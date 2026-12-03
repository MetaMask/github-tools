import type { Octokit } from '@octokit/rest';

import { retryTransient } from '../shared/octokit.mts';
import type { PullRequest } from './types.mts';

type SearchResult = {
  search: {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: {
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
    }[];
  };
};

// One query returns everything needed, so a run costs one request per 100 PRs.
const QUERY = `
query($searchQuery: String!, $endCursor: String) {
  search(query: $searchQuery, type: ISSUE, first: 100, after: $endCursor) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        number
        title
        url
        reviewRequests(first: 100) {
          nodes { requestedReviewer { __typename ... on Team { slug } } }
        }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      }
    }
  }
}`;

const CI_STATES: Record<string, PullRequest['ciState']> = {
  SUCCESS: 'passing',
  FAILURE: 'failing',
  ERROR: 'failing',
  PENDING: 'pending',
  EXPECTED: 'pending',
};

export async function fetchDependabotPullRequests(
  octokit: Octokit,
  repository: string,
): Promise<PullRequest[]> {
  const searchQuery = `repo:${repository} is:pr is:open draft:false author:app/dependabot`;
  const fetchPage = async (
    endCursor: string | null,
  ): Promise<SearchResult['search']> => {
    const { search } = await retryTransient(
      async () =>
        await octokit.graphql<SearchResult>(QUERY, { searchQuery, endCursor }),
    );
    return search;
  };

  let page = await fetchPage(null);
  const nodes = [...page.nodes];
  while (page.pageInfo.hasNextPage) {
    page = await fetchPage(page.pageInfo.endCursor);
    nodes.push(...page.nodes);
  }

  return nodes.map((node) => ({
    number: node.number,
    title: node.title,
    url: node.url,
    requestedTeams: node.reviewRequests.nodes.flatMap(
      ({ requestedReviewer }) =>
        requestedReviewer?.__typename === 'Team' && requestedReviewer.slug
          ? [requestedReviewer.slug]
          : [],
    ),
    ciState:
      CI_STATES[node.commits.nodes[0]?.commit.statusCheckRollup?.state ?? ''] ??
      'unknown',
  }));
}
