import { IncomingWebhook } from '@slack/webhook';

import {
  allocateBucketSlots,
  allocateProjectSlots,
  formatFlakyHistory,
  formatRunRate,
  groupSummaryByProject,
} from './classify-report-buckets.mjs';
import { normalizeRepoFilePath } from './normalize-repo-file-path.mjs';

export function normalizeErrorForSlack(message, maxLength = 120) {
  if (!message) {
    return 'No error details';
  }

  const withoutEmojiShortcodes = String(message).replace(
    /:[a-z0-9_+-]+:/giu,
    ' ',
  );
  const firstMeaningfulLine = withoutEmojiShortcodes
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .find(Boolean);
  const normalized = (firstMeaningfulLine || withoutEmojiShortcodes)
    .replace(/\s+/gu, ' ')
    .trim();

  if (!normalized) {
    return 'No error details';
  }

  return normalized.length > maxLength
    ? `${normalized.substring(0, maxLength - 3)}...`
    : normalized;
}

export function truncateError(message, maxLength = 120) {
  return normalizeErrorForSlack(message, maxLength);
}

function flakyPreferenceOrder(test) {
  const brokenTime = test.lastBrokenDate
    ? new Date(test.lastBrokenDate).getTime()
    : Number.NaN;
  const flakyTime = test.lastFlakyDate
    ? new Date(test.lastFlakyDate).getTime()
    : Number.NaN;

  if (
    !Number.isNaN(brokenTime) &&
    (Number.isNaN(flakyTime) || brokenTime > flakyTime)
  ) {
    return ['broken', 'flaky'];
  }

  return ['flaky', 'broken'];
}

function buildRunUrl(owner, repository, test, kind) {
  const kindsToTry = kind === 'flaky' ? flakyPreferenceOrder(test) : [kind];
  const runUrlFields = {
    broken: 'lastBrokenRunUrl',
    flaky: 'lastFlakyRunUrl',
    infra: 'lastInfraRunUrl',
  };
  const runIdFields = {
    broken: 'lastBrokenRunId',
    flaky: 'lastFlakyRunId',
    infra: 'lastInfraRunId',
  };

  for (const candidate of kindsToTry) {
    const url = test[runUrlFields[candidate]];
    if (url) {
      return url;
    }
    const runId = test[runIdFields[candidate]];
    if (runId) {
      return `https://github.com/${owner}/${repository}/actions/runs/${runId}`;
    }
  }

  return null;
}

function pushSectionHeader(blocks, emoji, title) {
  blocks.push({
    type: 'rich_text',
    elements: [
      {
        type: 'rich_text_section',
        elements: [
          ...(emoji ? [{ type: 'emoji', name: emoji }] : []),
          ...(emoji ? [{ type: 'text', text: ' ' }] : []),
          { type: 'text', text: title, style: { bold: true } },
        ],
      },
    ],
  });
}

function pushTestLine(
  blocks,
  {
    index,
    owner,
    repository,
    branch,
    test,
    statusText,
    runKind,
    testSourcePrefix,
    includeProjectName = true,
  },
) {
  const repoPath = normalizeRepoFilePath(test.path, {
    prefix: testSourcePrefix,
  });
  const fileUrl = `https://github.com/${owner}/${repository}/blob/${branch}/${repoPath}`;
  const runUrl = buildRunUrl(owner, repository, test, runKind);

  blocks.push({
    type: 'rich_text',
    elements: [
      {
        type: 'rich_text_section',
        elements: [
          { type: 'text', text: `${index}. ` },
          { type: 'link', url: fileUrl, text: test.name },
          ...(includeProjectName
            ? [{ type: 'text', text: ` (${test.projectName}) ` }]
            : [{ type: 'text', text: ' ' }]),
          { type: 'text', text: statusText, style: { bold: true } },
          ...(runUrl
            ? [
                { type: 'text', text: ' - ' },
                { type: 'link', url: runUrl, text: 'run log' },
              ]
            : []),
        ],
      },
    ],
  });
}

function pushErrorLine(blocks, message) {
  blocks.push({
    type: 'rich_text',
    elements: [
      {
        type: 'rich_text_section',
        elements: [
          {
            type: 'text',
            text: truncateError(message),
            style: { italic: true },
          },
        ],
      },
    ],
  });
}

function infraSection(items) {
  return {
    items,
    emoji: 'warning',
    title: 'Infra (setup failed, no tests ran)',
    runKind: 'infra',
    statusText: (test) =>
      `setup failed ${formatRunRate(test.historicalInfraCount ?? test.infraCount, test.totalRuns)}`,
    error: (test) => test.lastInfraError,
  };
}

function failingSection(items) {
  return {
    items,
    emoji: 'x',
    title: 'Failing (failed in the latest run, or in every run in the window)',
    runKind: 'broken',
    statusText: (test) => {
      const broken = test.historicalBrokenCount ?? test.brokenCount ?? 0;
      return broken > 0
        ? formatFlakyHistory(test)
        : `failed ${formatRunRate(broken, test.totalRuns)}`;
    },
    error: (test) => test.lastBrokenError,
  };
}

function flakySection(items) {
  return {
    items,
    emoji: 'large_yellow_circle',
    title: 'Flaky (passed on retry or failed some runs, but not all)',
    runKind: 'flaky',
    statusText: (test) => formatFlakyHistory(test),
    error: (test) => {
      const [primary, fallback] = flakyPreferenceOrder(test);
      const errorByKind = {
        broken: test.lastBrokenError,
        flaky: test.lastFlakyError,
      };
      return errorByKind[primary] || errorByKind[fallback];
    },
  };
}

// Single list: failing, infra, and flaky compete for one shared topN budget.
function planFlatGroups(topN, { brokenItems, flakyItems, infraItems }) {
  const { maxBroken, maxFlaky, maxInfra } = allocateBucketSlots(topN, {
    broken: brokenItems.length,
    flaky: flakyItems.length,
    infra: infraItems.length,
  });

  const shown = {
    broken: brokenItems.slice(0, maxBroken),
    infra: infraItems.slice(0, maxInfra),
    flaky: flakyItems.slice(0, maxFlaky),
  };

  return {
    shown: {
      broken: shown.broken.length,
      infra: shown.infra.length,
      flaky: shown.flaky.length,
    },
    groups: [
      {
        headerTitle: null,
        includeProjectName: true,
        sections: [
          failingSection(shown.broken),
          infraSection(shown.infra),
          flakySection(shown.flaky),
        ],
      },
    ],
  };
}

// One list per project, each with its own equal share of topN. Infra is shared
// across projects and is reserved first so it cannot starve failing tests.
function planProjectGroups(
  topN,
  { brokenItems, flakyItems, infraItems, projectGroups },
) {
  const { maxInfra } = allocateBucketSlots(topN, {
    broken: brokenItems.length,
    flaky: flakyItems.length,
    infra: infraItems.length,
  });
  const infra = infraItems.slice(0, maxInfra);

  const projectSlots = allocateProjectSlots(
    Math.max(0, topN - infra.length),
    projectGroups.map((group) => ({
      projectName: group.projectName,
      total: group.brokenItems.length + group.flakyItems.length,
    })),
  );

  const shown = { broken: 0, infra: infra.length, flaky: 0 };
  const groups = [];

  if (infra.length > 0) {
    groups.push({
      headerTitle: null,
      includeProjectName: true,
      sections: [infraSection(infra)],
    });
  }

  for (const group of projectGroups) {
    const budget = projectSlots.get(group.projectName) ?? 0;
    const { maxBroken, maxFlaky } = allocateBucketSlots(budget, {
      broken: group.brokenItems.length,
      flaky: group.flakyItems.length,
      infra: 0,
    });
    const broken = group.brokenItems.slice(0, maxBroken);
    const flaky = group.flakyItems.slice(0, maxFlaky);

    shown.broken += broken.length;
    shown.flaky += flaky.length;

    if (broken.length + flaky.length === 0) {
      continue;
    }

    groups.push({
      headerTitle: `${group.projectName} (${group.brokenItems.length} failing, ${group.flakyItems.length} flaky)`,
      includeProjectName: false,
      sections: [failingSection(broken), flakySection(flaky)],
    });
  }

  return { shown, groups };
}

function renderGroupSections(
  blocks,
  sections,
  { owner, repository, branch, testSourcePrefix, includeProjectName },
) {
  let itemIndex = 0;
  let previousSectionHadItems = false;

  for (const section of sections) {
    if (section.items.length === 0) {
      continue;
    }

    if (previousSectionHadItems) {
      blocks.push({ type: 'divider' });
    }

    pushSectionHeader(blocks, section.emoji, section.title);

    for (const test of section.items) {
      itemIndex += 1;
      pushTestLine(blocks, {
        index: itemIndex,
        owner,
        repository,
        branch,
        test,
        statusText: section.statusText(test),
        runKind: section.runKind,
        testSourcePrefix,
        includeProjectName,
      });

      const error = section.error(test);
      if (error) {
        pushErrorLine(blocks, error);
      }
    }

    previousSectionHadItems = true;
  }
}

export function createSlackBlocks(summary, dateDisplay, options) {
  const {
    owner,
    repository,
    branch,
    reportTitle,
    topN,
    workflowsScanned,
    workflowCount,
    testFailureRunCount,
    otherFailedRunCount,
    lookbackDays = 1,
    testSourcePrefix,
    groupByProject = true,
  } = options;

  const classified = groupSummaryByProject(summary);
  const { brokenItems, flakyItems, infraItems } = classified;

  const useProjectGroups =
    groupByProject && classified.projectGroups.length > 1;
  const { shown, groups } = useProjectGroups
    ? planProjectGroups(topN, classified)
    : planFlatGroups(topN, classified);

  const totalShown = shown.broken + shown.infra + shown.flaky;

  const blocks = [
    {
      type: 'header',
      text: {
        type: 'plain_text',
        text: `${reportTitle} - Top ${topN}`,
        emoji: true,
      },
    },
    {
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text:
            `Period (UTC): ${dateDisplay} | Lookback: ${lookbackDays} day(s) | Repo: ${repository} | Workflows: ${workflowsScanned.join(', ')}` +
            `\nCI runs: ${workflowCount} on ${branch} | Test-failure runs: ${testFailureRunCount} | Other CI failures: ${otherFailedRunCount}` +
            `\nTests: ${brokenItems.length} failing, ${infraItems.length} infra, ${flakyItems.length} flaky` +
            ` | Showing ${shown.broken}, ${shown.infra}, ${shown.flaky}`,
        },
      ],
    },
    { type: 'divider' },
  ];

  if (totalShown === 0) {
    blocks.push({
      type: 'rich_text',
      elements: [
        {
          type: 'rich_text_section',
          elements: [
            {
              type: 'text',
              text: 'No failing, infra, or flaky issues found ✅',
            },
          ],
        },
      ],
    });
    return blocks;
  }

  groups.forEach((group, groupIndex) => {
    if (groupIndex > 0) {
      blocks.push({ type: 'divider' });
    }
    if (group.headerTitle) {
      pushSectionHeader(blocks, null, group.headerTitle);
    }
    renderGroupSections(blocks, group.sections, {
      owner,
      repository,
      branch,
      testSourcePrefix,
      includeProjectName: group.includeProjectName,
    });
  });

  return blocks;
}

export async function sendSlackBatched(webhookUrl, blocks) {
  const webhook = new IncomingWebhook(webhookUrl);
  const batchSize = 50;

  for (let i = 0; i < blocks.length; i += batchSize) {
    const batch = blocks.slice(i, i + batchSize);
    await webhook.send({ blocks: batch });
  }
}
