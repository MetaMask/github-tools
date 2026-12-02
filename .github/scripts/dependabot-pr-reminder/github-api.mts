import { ghGraphqlPages } from '../shared/github-cli.mts';
import type { GhOptions } from '../shared/github-cli.mts';
import type { PullRequest } from './types.mts';

type SearchPage = {
  data: {
    search: {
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
  repository: string,
  gh: GhOptions,
): Promise<PullRequest[]> {
  const pages = await ghGraphqlPages<SearchPage>(
    QUERY,
    {
      searchQuery: `repo:${repository} is:pr is:open draft:false author:app/dependabot`,
    },
    gh,
  );

  return pages
    .flatMap((page) => page.data.search.nodes)
    .map((node) => ({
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
        CI_STATES[
          node.commits.nodes[0]?.commit.statusCheckRollup?.state ?? ''
        ] ?? 'unknown',
    }));
}
