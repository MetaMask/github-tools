import type { Octokit } from 'octokit';

import type { PullRequest } from './types.mts';

/**
 * The part of the GraphQL search response the reminder reads.
 *
 * @property search - The search result.
 * @property search.pageInfo - Tells whether another page follows and where it starts.
 * @property search.pageInfo.hasNextPage - Whether more results remain after this page.
 * @property search.pageInfo.endCursor - The cursor to pass to get the next page.
 * @property search.nodes - The matching pull requests.
 * @property search.nodes.number - The pull request number.
 * @property search.nodes.title - The pull request title.
 * @property search.nodes.url - The link to the pull request.
 * @property search.nodes.reviewRequests - The reviewers still requested.
 * @property search.nodes.commits - The latest commit, which holds the checks state.
 */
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

/** One query returns everything needed, so a run costs one request per 100 PRs. */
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

const CI_STATES = {
  SUCCESS: 'passing',
  FAILURE: 'failing',
  ERROR: 'failing',
  PENDING: 'pending',
  EXPECTED: 'pending',
} as const satisfies Record<string, PullRequest['ciState']>;

/**
 * Fetches the open, non draft Dependabot PRs of a repository.
 *
 * @param octokit - The Octokit client.
 * @param repository - The repository as `owner/name`.
 * @returns The PRs with their requested teams and CI state.
 */
export async function fetchDependabotPullRequests(
  octokit: Octokit,
  repository: string,
): Promise<PullRequest[]> {
  const searchQuery = `repo:${repository} is:pr is:open draft:false author:app/dependabot`;
  const fetchPage = async (
    endCursor: string | null,
  ): Promise<SearchResult['search']> => {
    const { search } = await octokit.graphql<SearchResult>(QUERY, {
      searchQuery,
      endCursor,
    });
    return search;
  };

  let page = await fetchPage(null);
  const nodes = [...page.nodes];
  while (page.pageInfo.hasNextPage) {
    page = await fetchPage(page.pageInfo.endCursor);
    nodes.push(...page.nodes);
  }

  return nodes.map((node) => {
    const rollupState = node.commits.nodes[0]?.commit.statusCheckRollup?.state;
    return {
      number: node.number,
      title: node.title,
      url: node.url,
      requestedTeams: node.reviewRequests.nodes.flatMap(
        ({ requestedReviewer }) =>
          requestedReviewer?.__typename === 'Team' && requestedReviewer.slug
            ? [requestedReviewer.slug]
            : [],
      ),
      ciState: CI_STATES[rollupState as keyof typeof CI_STATES] ?? 'unknown',
    };
  });
}
