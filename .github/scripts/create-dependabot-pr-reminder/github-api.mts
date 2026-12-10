import type { Octokit } from 'octokit';

import type { PullRequest } from './types.mts';

/**
 * The part of the GraphQL search response with the pull requests and their CI
 * state.
 *
 * @property search - The search result.
 * @property search.pageInfo - Tells whether another page follows and where it starts.
 * @property search.pageInfo.hasNextPage - Whether more results remain after this page.
 * @property search.pageInfo.endCursor - The cursor to pass to get the next page.
 * @property search.nodes - The matching pull requests.
 * @property search.nodes.number - The pull request number.
 * @property search.nodes.title - The pull request title.
 * @property search.nodes.url - The link to the pull request.
 * @property search.nodes.commits - The latest commit, which holds the checks state.
 */
type PullRequestsResult = {
  search: {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: {
      number: number;
      title: string;
      url: string;
      commits: {
        nodes: { commit: { statusCheckRollup: { state: string } | null } }[];
      };
    }[];
  };
};

/**
 * The part of the GraphQL search response with the requested reviewers.
 *
 * @property search - The search result.
 * @property search.pageInfo - Tells whether another page follows and where it starts.
 * @property search.pageInfo.hasNextPage - Whether more results remain after this page.
 * @property search.pageInfo.endCursor - The cursor to pass to get the next page.
 * @property search.nodes - The matching pull requests.
 * @property search.nodes.number - The pull request number.
 * @property search.nodes.reviewRequests - The reviewers still requested.
 */
type ReviewRequestsResult = {
  search: {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: {
      number: number;
      reviewRequests: {
        nodes: {
          requestedReviewer: { __typename: string; slug?: string } | null;
        }[];
      };
    }[];
  };
};

const PULL_REQUESTS_QUERY = `
query($searchQuery: String!, $cursor: String) {
  search(query: $searchQuery, type: ISSUE, first: 100, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        number
        title
        url
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      }
    }
  }
}`;

/** Team reviewers resolve only for a token with the `members: read` permission. */
const REVIEW_REQUESTS_QUERY = `
query($searchQuery: String!, $cursor: String) {
  search(query: $searchQuery, type: ISSUE, first: 100, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        number
        reviewRequests(first: 100) {
          nodes { requestedReviewer { __typename ... on Team { slug } } }
        }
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
 * The PRs and their CI state are read with one client and the requested teams
 * with another, because the token that can read the checks of a repository
 * cannot read team reviewers.
 *
 * @param octokit - The Octokit client that reads the PRs and their CI state.
 * @param teamsOctokit - The Octokit client that reads the requested teams.
 * @param repository - The repository as `owner/name`.
 * @returns The PRs with their requested teams and CI state.
 */
export async function fetchDependabotPullRequests(
  octokit: Octokit,
  teamsOctokit: Octokit,
  repository: string,
): Promise<PullRequest[]> {
  const variables = {
    searchQuery: `repo:${repository} is:pr is:open draft:false author:app/dependabot`,
  };
  const [{ search }, { search: reviewSearch }] = await Promise.all([
    octokit.graphql.paginate<PullRequestsResult>(
      PULL_REQUESTS_QUERY,
      variables,
    ),
    teamsOctokit.graphql.paginate<ReviewRequestsResult>(
      REVIEW_REQUESTS_QUERY,
      variables,
    ),
  ]);

  const requestedTeams = new Map(
    reviewSearch.nodes.map((node) => [
      node.number,
      node.reviewRequests.nodes.flatMap(({ requestedReviewer }) =>
        requestedReviewer?.__typename === 'Team' && requestedReviewer.slug
          ? [requestedReviewer.slug]
          : [],
      ),
    ]),
  );

  return search.nodes.map((node) => {
    const rollupState = node.commits.nodes[0]?.commit.statusCheckRollup?.state;
    return {
      number: node.number,
      title: node.title,
      url: node.url,
      requestedTeams: requestedTeams.get(node.number) ?? [],
      ciState: CI_STATES[rollupState as keyof typeof CI_STATES] ?? 'unknown',
    };
  });
}
