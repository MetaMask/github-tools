import {
  MAX_SECTION_LENGTH,
  escapeAndTruncate,
  escapeForSlack,
  buildSection,
} from '../shared/slack-blocks.mts';
import type { SlackBlock } from '../shared/slack-blocks.mts';
import { getTeamSlackHandle, normalizeTeamSlug } from '../shared/topology.mts';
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

/**
 * A PR with every team it is listed under.
 *
 * @property pullRequest - The pull request.
 * @property teams - The teams that own it.
 */
type OwnedPullRequest = { pullRequest: PullRequest; teams: string[] };

/** Turns team slugs into the text that tags them. */
type Tags = (teams: string[]) => string;

/**
 * Makes a Slack link.
 *
 * @param url - Where the link goes.
 * @param label - The link text.
 * @returns The Slack link markup.
 */
const link = (url: string, label: string): string => `<${url}|${label}>`;

const describePullRequest = ({ title }: PullRequest): string =>
  describeUpdate(title) ?? escapeAndTruncate(title, MAX_TITLE_LENGTH);

/**
 * Describes a PR as its link and a short summary of the update.
 *
 * @param pullRequest - The pull request.
 * @param withIcon - Whether to start with the CI icon.
 * @returns The line for the PR.
 */
const formatPullRequest = (
  pullRequest: PullRequest,
  withIcon: boolean,
): string =>
  `${withIcon ? `${CI[pullRequest.ciState].icon} ` : ''}${link(pullRequest.url, `#${pullRequest.number}`)} ${describePullRequest(pullRequest)}`;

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
  return chunks.map((chunk) =>
    buildSection(`${heading}\n${chunk.join('\n\n')}`),
  );
}

/**
 * Makes the function that tags teams. A handle in the text becomes a Slack
 * mention, and teams without one stay plain.
 *
 * @param topology - The parsed `topology.json`, used for the Slack handles.
 * @returns The `tags` function and the set of handles it mentioned so far.
 */
function createTagger(topology: Topology): {
  tags: Tags;
  mentions: Set<string>;
} {
  const mentions = new Set<string>();
  const tags: Tags = (teams) =>
    teams
      .map((team) => {
        const handle = getTeamSlackHandle(topology, team);
        if (!handle) {
          return escapeForSlack(team);
        }
        mentions.add(escapeForSlack(handle));
        return escapeForSlack(handle);
      })
      .join(' ');
  return { tags, mentions };
}

/**
 * Lists each PR once, with every team it was requested from.
 *
 * @param pullRequests - The PRs grouped by owner.
 * @param maintainerTeam - The team that owns the PRs with no owner.
 * @returns The PRs with their teams.
 */
function collectOwned(
  pullRequests: PullRequests,
  maintainerTeam: string,
): OwnedPullRequest[] {
  const byNumber = new Map<number, OwnedPullRequest>();
  const addOwner = (pullRequest: PullRequest, team: string): void => {
    const entry = byNumber.get(pullRequest.number);
    if (entry) {
      entry.teams.push(team);
    } else {
      byNumber.set(pullRequest.number, { pullRequest, teams: [team] });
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
  return [...byNumber.values()];
}

/**
 * Finds the teams to tag once when every PR belongs to the same teams, instead
 * of under each PR.
 *
 * @param owned - The PRs with their teams.
 * @returns The shared teams, or `undefined` when the PRs differ.
 */
function findSharedTeams(owned: OwnedPullRequest[]): string[] | undefined {
  const teamSets = new Set(
    owned.map(({ teams }) => [...teams].sort().join(',')),
  );
  return owned.length > 1 && teamSets.size === 1 ? owned[0]?.teams : undefined;
}

/**
 * Builds the groups of PRs, in the order they are shown.
 *
 * @param options - The options.
 * @param options.owned - The PRs with their teams.
 * @param options.shared - The PRs with more owners than the shared team threshold.
 * @param options.sharedTeams - The teams tagged once at the top, if any.
 * @param options.maintainerTeam - The team that coordinates the shared PRs.
 * @param options.tags - Tags teams.
 * @returns The groups, with the empty ones left out.
 */
function buildGroups({
  owned,
  shared,
  sharedTeams,
  maintainerTeam,
  tags,
}: {
  owned: OwnedPullRequest[];
  shared: PullRequest[];
  sharedTeams: string[] | undefined;
  maintainerTeam: string;
  tags: Tags;
}): ReminderBlock[][] {
  const ownedItems = (
    states: PullRequest['ciState'][],
    withIcon: boolean,
  ): string[] =>
    owned
      .filter(({ pullRequest }) => states.includes(pullRequest.ciState))
      .map(
        ({ pullRequest, teams }) =>
          `${formatPullRequest(pullRequest, withIcon)}${sharedTeams ? '' : `\n${tags(teams)}`}`,
      );

  return [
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
              `${formatPullRequest(pullRequest, true)} · ${pullRequest.requestedTeams.length} teams`,
          ),
        )
      : [],
  ].filter((group) => group.length > 0);
}

/**
 * Counts the PRs by CI state.
 *
 * @param pullRequests - The PRs to count.
 * @returns One entry per CI state that has PRs, such as `:x: 2 failing`.
 */
function countByCiState(pullRequests: PullRequest[]): string[] {
  return (Object.keys(CI) as PullRequest['ciState'][]).flatMap((state) => {
    const total = pullRequests.filter(
      ({ ciState }) => ciState === state,
    ).length;
    return total > 0 ? [`${CI[state].icon} ${total} ${CI[state].count}`] : [];
  });
}

/**
 * Builds the note under the header, with the shared teams tagged in front and
 * the guide link below.
 *
 * @param options - The options.
 * @param options.sharedTeams - The teams tagged once at the top, if any.
 * @param options.tags - Tags teams.
 * @param options.note - Replaces the default note.
 * @param options.guideUrl - A link to a guide, shown under the note.
 * @returns The note section.
 * @throws If the note is too long for one section.
 */
function buildNoteSection({
  sharedTeams,
  tags,
  note,
  guideUrl,
}: {
  sharedTeams: string[] | undefined;
  tags: Tags;
  note: string | undefined;
  guideUrl: string | undefined;
}): SlackBlock {
  const noteText = note?.trim() ? note : NOTE;
  const text = [
    sharedTeams ? `${tags(sharedTeams)} ${noteText}` : noteText,
    ...(guideUrl ? [link(guideUrl, 'Read the full guide')] : []),
  ].join('\n');
  if (text.length > MAX_SECTION_LENGTH) {
    throw new Error(
      `The reminder note is too long with its team tags and guide link: ${text.length} characters, the limit is ${MAX_SECTION_LENGTH}`,
    );
  }
  return buildSection(text);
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
  const { tags, mentions } = createTagger(topology);
  const maintainer = normalizeTeamSlug(maintainerTeam);
  const owned = collectOwned(pullRequests, maintainer);
  const shared = pullRequests.sharedByManyOwners;
  const sharedTeams = findSharedTeams(owned);

  const groups = buildGroups({
    owned,
    shared,
    sharedTeams,
    maintainerTeam: maintainer,
    tags,
  });
  const all = owned.map(({ pullRequest }) => pullRequest).concat(shared);
  const noteSection = buildNoteSection({
    sharedTeams,
    tags,
    note,
    guideUrl,
  });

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
          link(`https://github.com/${repository}`, escapeForSlack(repository)),
          `*${all.length}* open`,
          ...countByCiState(all),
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
