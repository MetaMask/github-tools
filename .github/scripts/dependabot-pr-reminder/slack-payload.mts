import {
  MAX_SECTION_LENGTH,
  escapeAndTruncate,
  escapeSlack,
  section,
} from '../shared/slack-blocks.mts';
import type { SlackBlock } from '../shared/slack-blocks.mts';
import { getSlackHandle, normalizeTeamSlug } from '../shared/topology.mts';
import type { Topology } from '../shared/topology.mts';
import { describeUpdate } from './dependabot-title.mts';
import type { PullRequest, PullRequests } from './types.mts';

/**
 * A Slack block the reminder uses: a text block, a header whose `text` is the
 * heading, a context block whose `elements` are the small text, or a divider.
 */
type ReminderBlock =
  | SlackBlock
  | {
      type: 'header';
      text: { type: 'plain_text'; text: string; emoji: true };
    }
  | { type: 'context'; elements: { type: 'mrkdwn'; text: string }[] }
  | { type: 'divider' };

const CI: Record<
  PullRequest['ciState'],
  { icon: string; count: string; legend: string }
> = {
  passing: {
    icon: ':white_check_mark:',
    count: 'passing',
    legend: 'CI passes',
  },
  failing: { icon: ':x:', count: 'failing', legend: 'CI fails' },
  pending: {
    icon: ':hourglass_flowing_sand:',
    count: 'running',
    legend: 'CI running',
  },
  unknown: { icon: ':white_circle:', count: 'no checks', legend: 'no checks' },
};

const NOTE =
  ':wave: *Is your team tagged?* Check the changelogs, fix CI if it fails, and get approval from every tagged team before merging. Pushing to a PR yourself is fine, but Dependabot stops updating it after that.';

const MAX_TITLE_LENGTH = 200;

const divider: ReminderBlock = { type: 'divider' };

const context = (text: string): ReminderBlock => ({
  type: 'context',
  elements: [{ type: 'mrkdwn', text }],
});

const describePullRequest = ({ title }: PullRequest): string =>
  describeUpdate(title) ?? escapeAndTruncate(title, MAX_TITLE_LENGTH);

/**
 * Packs items into sections. A section holds at most 3000 characters, so a long
 * group continues in a new section with the heading repeated.
 *
 * @param heading - The group heading.
 * @param items - The group items.
 * @returns One or more sections.
 */
function packItems(heading: string, items: string[]): ReminderBlock[] {
  const budget = MAX_SECTION_LENGTH - heading.length - 1;
  const chunks: string[][] = [];
  let length = 0;
  for (const item of items) {
    const chunk = chunks.at(-1);
    if (chunk && length + item.length + 2 <= budget) {
      chunk.push(item);
      length += item.length + 2;
    } else {
      chunks.push([item]);
      length = item.length;
    }
  }
  return chunks.map((chunk) => section(`${heading}\n${chunk.join('\n\n')}`));
}

/**
 * Builds the Slack message, tagging the teams that own each PR.
 *
 * @param pullRequests - The PRs grouped by owner.
 * @param topology - The parsed `topology.json`, used for the Slack handles.
 * @param options - The options.
 * @param options.maintainerTeam - The team that coordinates PRs with no single owner.
 * @param options.repository - The repository as `owner/name`.
 * @param options.guideUrl - A link to a guide, shown under the note.
 * @param options.note - Replaces the default note.
 * @returns The message text and blocks.
 */
export function buildSlackPayload(
  pullRequests: PullRequests,
  topology: Topology,
  {
    maintainerTeam,
    repository,
    guideUrl,
    note,
  }: {
    maintainerTeam: string;
    repository: string;
    guideUrl?: string | undefined;
    note?: string | undefined;
  },
): { text: string; blocks: ReminderBlock[] } {
  // A handle in the text becomes a Slack mention. Teams without one stay plain.
  const mentions = new Set<string>();
  const tag = (team: string): string => {
    const handle = getSlackHandle(topology, team);
    if (!handle) {
      return escapeSlack(normalizeTeamSlug(team));
    }
    mentions.add(escapeSlack(handle));
    return escapeSlack(handle);
  };

  const tags = (teams: string[]): string => teams.map(tag).join(' ');

  // Each PR is listed once, with every team it was requested from.
  const pullRequestsWithOwners = new Map<
    number,
    { pullRequest: PullRequest; teams: string[] }
  >();
  const addOwner = (pullRequest: PullRequest, team: string): void => {
    const entry = pullRequestsWithOwners.get(pullRequest.number);
    if (entry) {
      entry.teams.push(team);
    } else {
      pullRequestsWithOwners.set(pullRequest.number, {
        pullRequest,
        teams: [team],
      });
    }
  };
  for (const [team, ownedPullRequests] of pullRequests.byOwner) {
    for (const pullRequest of ownedPullRequests) {
      addOwner(pullRequest, team);
    }
  }
  for (const pullRequest of pullRequests.withNoOwners) {
    addOwner(pullRequest, maintainerTeam);
  }

  // When every PR belongs to the same teams, tag them once instead of under
  // each PR.
  const sharedTeams =
    pullRequestsWithOwners.size > 1 &&
    new Set(
      [...pullRequestsWithOwners.values()].map(({ teams }) =>
        [...teams].sort().join(','),
      ),
    ).size === 1
      ? [...pullRequestsWithOwners.values()][0]?.teams
      : undefined;

  const link = ({ url, number }: PullRequest): string => `<${url}|#${number}>`;
  const ownedItems = (
    states: PullRequest['ciState'][],
    withIcon: boolean,
  ): string[] =>
    [...pullRequestsWithOwners.values()]
      .filter(({ pullRequest }) => states.includes(pullRequest.ciState))
      .map(
        ({ pullRequest, teams }) =>
          `${withIcon ? `${CI[pullRequest.ciState].icon} ` : ''}${link(pullRequest)} ${describePullRequest(pullRequest)}${sharedTeams ? '' : `\n${tags(teams)}`}`,
      );

  const shared = pullRequests.sharedByManyOwners;
  const groups = [
    packItems(
      `*${CI.passing.icon} CI passing*`,
      ownedItems(['passing'], false),
    ),
    packItems(
      `*${CI.failing.icon} Needs a fix*`,
      ownedItems(['failing'], false),
    ),
    packItems(
      `*${CI.pending.icon} In progress*`,
      ownedItems(['pending', 'unknown'], true),
    ),
    shared.length > 0
      ? packItems(
          `*:busts_in_silhouette: Shared by many teams*\nCoordinated by ${tags([maintainerTeam])}`,
          shared.map(
            (pullRequest) =>
              `${CI[pullRequest.ciState].icon} ${link(pullRequest)} ${describePullRequest(pullRequest)} · ${pullRequest.requestedTeams.length} teams`,
          ),
        )
      : [],
  ].filter((group) => group.length > 0);

  const all = [...pullRequestsWithOwners.values()]
    .map(({ pullRequest }) => pullRequest)
    .concat(shared);
  const counts = (Object.keys(CI) as PullRequest['ciState'][]).flatMap(
    (state) => {
      const total = all.filter(({ ciState }) => ciState === state).length;
      return total > 0 ? [`${CI[state].icon} ${total} ${CI[state].count}`] : [];
    },
  );

  const noteText = note?.trim() ? note : NOTE;
  const noteSectionText = [
    sharedTeams ? `${tags(sharedTeams)} ${noteText}` : noteText,
    ...(guideUrl ? [`<${guideUrl}|Read the full guide>`] : []),
  ].join('\n');
  if (noteSectionText.length > MAX_SECTION_LENGTH) {
    throw new Error(
      `The reminder note is too long with its team tags and guide link: ${noteSectionText.length} characters, the limit is ${MAX_SECTION_LENGTH}`,
    );
  }
  const noteSection = section(noteSectionText);

  return {
    text: [`Open Dependabot pull requests in ${repository}`, ...mentions].join(
      ' ',
    ),
    blocks: [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: ':dependabot: Open Dependabot pull requests',
          emoji: true,
        },
      },
      context(
        [
          `<https://github.com/${repository}|${escapeSlack(repository)}>`,
          `*${all.length}* open`,
          ...counts,
        ].join(' · '),
      ),
      noteSection,
      divider,
      ...groups.flatMap((group, index) =>
        index > 0 ? [divider, ...group] : group,
      ),
      divider,
      context(
        Object.values(CI)
          .map(({ icon, legend }) => `${icon} ${legend}`)
          .join(' · '),
      ),
    ],
  };
}
