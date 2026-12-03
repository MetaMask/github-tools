import type { Octokit } from 'octokit';

import type { PullRequest } from './types.mts';

/** The part of the GraphQL search response the reminder reads. */
type SearchResult = {
  search: {
    /** Tells whether another page follows and where it starts. */
    pageInfo: {
      /** Whether more results remain after this page. */
      hasNextPage: boolean;
      /** The cursor to pass to get the next page. */
      endCursor: string | null;
    };
    /** The matching pull requests. */
    nodes: {
      /** The pull request number. */
      number: number;
      /** The pull request title. */
      title: string;
      /** The link to the pull request. */
      url: string;
      /** The reviewers still requested. */
      reviewRequests: {
        nodes: {
          /** The requested user or team, `null` when it can't be read. */
          requestedReviewer: {
            /** The kind of reviewer, such as `Team` or `User`. */
            __typename: string;
            /** The team slug, only set for a team. */
            slug?: string;
          } | null;
        }[];
      };
      /** The latest commit, which holds the checks state. */
      commits: {
        nodes: {
          commit: {
            /** The combined state of the checks, `null` when there are none. */
            statusCheckRollup: { state: string } | null;
          };
        }[];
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
