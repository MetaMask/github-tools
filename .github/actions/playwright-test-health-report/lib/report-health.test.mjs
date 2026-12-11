import { describe, expect, it } from 'vitest';

import {
  allocateBucketSlots,
  allocateProjectSlots,
  formatFlakyHistory,
  groupSummaryByProject,
  partitionSummary,
} from './classify-report-buckets.mjs';
import { normalizeRepoFilePath } from './normalize-repo-file-path.mjs';
import { createSlackBlocks } from './slack-test-health-blocks.mjs';
import { summarizeTestHealth } from './summarize-test-health.mjs';

function collectTextNodes(blocks) {
  return blocks
    .flatMap((block) => block.elements ?? [])
    .flatMap((element) => element.elements ?? []);
}

function collectTextValues(blocks) {
  return collectTextNodes(blocks)
    .filter((element) => element.type === 'text' || element.type === 'link')
    .map((element) => element.text);
}

function findLinkByText(blocks, linkText) {
  return collectTextNodes(blocks).find(
    (element) => element.type === 'link' && element.text === linkText,
  );
}

function findLinksByText(blocks, linkText) {
  return collectTextNodes(blocks).filter(
    (element) => element.type === 'link' && element.text === linkText,
  );
}

function flakyOnlyItem(overrides) {
  return {
    name: 'import wallet',
    path: 'onboarding/import.spec.ts',
    projectName: 'ios',
    latestClassification: 'flaky',
    historicalBrokenCount: 1,
    historicalFlakyCount: 2,
    historicalInfraCount: 0,
    brokenCount: 1,
    flakyCount: 2,
    infraCount: 0,
    passedCount: 2,
    totalRuns: 4,
    ...overrides,
  };
}

function renderSingleFlakyItem(item) {
  return createSlackBlocks([item], '2026-06-24', {
    owner: 'MetaMask',
    repository: 'metamask-mobile',
    branch: 'main',
    reportTitle: 'Playwright Test Health Report',
    topN: 15,
    workflowsScanned: ['ci.yml'],
    workflowCount: 1,
    testFailureRunCount: 1,
    otherFailedRunCount: 0,
    lookbackDays: 1,
    groupByProject: false,
  });
}

function runLogUrlFor(blocks) {
  return findLinkByText(blocks, 'run log')?.url;
}

function errorLineFor(blocks) {
  return collectTextNodes(blocks).find((element) => element.style?.italic)
    ?.text;
}

describe('section titles', () => {
  it('explains what each section means for readers of the report', () => {
    const blocks = createSlackBlocks(
      [
        flakyOnlyItem({ name: 'flaky one' }),
        flakyOnlyItem({
          name: 'broken one',
          latestClassification: 'broken',
          historicalBrokenCount: 3,
          historicalFlakyCount: 0,
          passedCount: 1,
          totalRuns: 4,
          lastBrokenError: 'boom',
          lastBrokenRunUrl:
            'https://github.com/MetaMask/metamask-mobile/actions/runs/10',
        }),
        flakyOnlyItem({
          name: 'infra one',
          latestClassification: 'infra',
          historicalBrokenCount: 0,
          historicalFlakyCount: 0,
          brokenCount: 0,
          flakyCount: 0,
          historicalInfraCount: 1,
          infraCount: 1,
          lastInfraError: 'setup failed',
          lastInfraRunUrl:
            'https://github.com/MetaMask/metamask-mobile/actions/runs/11',
        }),
      ],
      '2026-06-24',
      {
        owner: 'MetaMask',
        repository: 'metamask-mobile',
        branch: 'main',
        reportTitle: 'Playwright Test Health Report',
        topN: 15,
        workflowsScanned: ['ci.yml'],
        workflowCount: 1,
        testFailureRunCount: 1,
        otherFailedRunCount: 0,
        lookbackDays: 1,
        groupByProject: false,
      },
    );

    const headers = collectTextNodes(blocks)
      .filter((element) => element.style?.bold)
      .map((element) => element.text);

    expect(headers).toContain(
      'Failing (failed in the latest run, or in every run in the window)',
    );
    expect(headers).toContain(
      'Flaky (passed on retry or failed some runs, but not all)',
    );
    expect(headers).toContain('Infra (setup failed, no tests ran)');
  });
});

describe('flaky run log selection', () => {
  const brokenRunUrl =
    'https://github.com/MetaMask/metamask-mobile/actions/runs/10';
  const flakyRunUrl =
    'https://github.com/MetaMask/metamask-mobile/actions/runs/9';

  it('uses the broken run when it is more recent than the flaky run', () => {
    const blocks = renderSingleFlakyItem(
      flakyOnlyItem({
        lastBrokenDate: new Date('2026-06-17T10:00:00Z'),
        lastFlakyDate: new Date('2026-06-16T10:00:00Z'),
        lastBrokenRunUrl: brokenRunUrl,
        lastFlakyRunUrl: flakyRunUrl,
        lastBrokenError: 'broken boom',
        lastFlakyError: 'flaky retry',
      }),
    );

    expect(runLogUrlFor(blocks)).toBe(brokenRunUrl);
    expect(errorLineFor(blocks)).toBe('broken boom');
  });

  it('uses the flaky run when it is more recent than the broken run', () => {
    const blocks = renderSingleFlakyItem(
      flakyOnlyItem({
        lastBrokenDate: new Date('2026-06-16T10:00:00Z'),
        lastFlakyDate: new Date('2026-06-17T10:00:00Z'),
        lastBrokenRunUrl: brokenRunUrl,
        lastFlakyRunUrl: flakyRunUrl,
        lastBrokenError: 'broken boom',
        lastFlakyError: 'flaky retry',
      }),
    );

    expect(runLogUrlFor(blocks)).toBe(flakyRunUrl);
    expect(errorLineFor(blocks)).toBe('flaky retry');
  });

  it('prefers the broken run when the flaky run has no date', () => {
    const blocks = renderSingleFlakyItem(
      flakyOnlyItem({
        lastBrokenDate: new Date('2026-06-16T10:00:00Z'),
        lastFlakyDate: undefined,
        lastBrokenRunUrl: brokenRunUrl,
        lastFlakyRunUrl: flakyRunUrl,
        lastBrokenError: 'broken boom',
        lastFlakyError: 'flaky retry',
      }),
    );

    expect(runLogUrlFor(blocks)).toBe(brokenRunUrl);
    expect(errorLineFor(blocks)).toBe('broken boom');
  });

  it('prefers the flaky run when the broken run has no date', () => {
    const blocks = renderSingleFlakyItem(
      flakyOnlyItem({
        lastBrokenDate: undefined,
        lastFlakyDate: new Date('2026-06-16T10:00:00Z'),
        lastBrokenRunUrl: brokenRunUrl,
        lastFlakyRunUrl: flakyRunUrl,
        lastBrokenError: 'broken boom',
        lastFlakyError: 'flaky retry',
      }),
    );

    expect(runLogUrlFor(blocks)).toBe(flakyRunUrl);
    expect(errorLineFor(blocks)).toBe('flaky retry');
  });

  it('falls back to the other run kind when the preferred one has no run link', () => {
    const blocks = renderSingleFlakyItem(
      flakyOnlyItem({
        lastBrokenDate: new Date('2026-06-17T10:00:00Z'),
        lastFlakyDate: new Date('2026-06-16T10:00:00Z'),
        lastBrokenRunUrl: undefined,
        lastBrokenRunId: undefined,
        lastFlakyRunUrl: flakyRunUrl,
        lastBrokenError: undefined,
        lastFlakyError: 'flaky retry',
      }),
    );

    expect(runLogUrlFor(blocks)).toBe(flakyRunUrl);
    expect(errorLineFor(blocks)).toBe('flaky retry');
  });
});

describe('summarizeTestHealth', () => {
  it('keeps historical counts when latest run passed', () => {
    const summary = summarizeTestHealth([
      {
        key: 'ios::file.spec.ts::deletes account',
        name: 'deletes account',
        path: 'file.spec.ts',
        projectName: 'ios-smoke',
        classification: 'broken',
        retries: 1,
        error: 'timeout',
        runId: '1',
        runUrl: 'https://example.com/1',
        date: new Date('2026-06-16T10:00:00Z'),
      },
      {
        key: 'ios::file.spec.ts::deletes account',
        name: 'deletes account',
        path: 'file.spec.ts',
        projectName: 'ios-smoke',
        classification: 'flaky',
        retries: 1,
        error: 'timeout',
        runId: '2',
        runUrl: 'https://example.com/2',
        date: new Date('2026-06-16T12:00:00Z'),
      },
      {
        key: 'ios::file.spec.ts::deletes account',
        name: 'deletes account',
        path: 'file.spec.ts',
        projectName: 'ios-smoke',
        classification: 'passed',
        retries: 0,
        error: '',
        runId: '3',
        runUrl: 'https://example.com/3',
        date: new Date('2026-06-17T10:00:00Z'),
      },
    ]);

    const test = summary[0];
    expect(test.latestClassification).toBe('passed');
    expect(test.historicalBrokenCount).toBe(1);
    expect(test.historicalFlakyCount).toBe(1);
    expect(test.totalRuns).toBe(3);
  });
});

describe('partitionSummary', () => {
  it('puts passed tests with flaky or failure history into flakyItems and excludes clean passes', () => {
    const { flakyItems, brokenItems, infraItems } = partitionSummary([
      {
        latestClassification: 'passed',
        historicalBrokenCount: 0,
        historicalFlakyCount: 4,
        brokenCount: 0,
        flakyCount: 4,
        passedCount: 6,
        totalRuns: 10,
        name: 'exports srp',
      },
      {
        latestClassification: 'passed',
        historicalBrokenCount: 0,
        historicalFlakyCount: 0,
        brokenCount: 0,
        flakyCount: 0,
        passedCount: 10,
        totalRuns: 10,
        name: 'always passes',
      },
    ]);

    expect(flakyItems).toHaveLength(1);
    expect(flakyItems[0].name).toBe('exports srp');
    expect(brokenItems).toHaveLength(0);
    expect(infraItems).toHaveLength(0);
  });

  it('classifies latest-failed or all-failed tests as broken and orders by severity', () => {
    const { brokenItems, flakyItems } = partitionSummary([
      {
        latestClassification: 'broken',
        historicalBrokenCount: 1,
        historicalFlakyCount: 0,
        passedCount: 4,
        totalRuns: 5,
        name: 'low fail rate',
      },
      {
        latestClassification: 'broken',
        historicalBrokenCount: 4,
        historicalFlakyCount: 0,
        passedCount: 1,
        totalRuns: 5,
        name: 'high fail rate',
      },
      {
        latestClassification: 'passed',
        historicalBrokenCount: 1,
        historicalFlakyCount: 0,
        passedCount: 4,
        totalRuns: 5,
        name: 'mild flake',
      },
      {
        latestClassification: 'passed',
        historicalBrokenCount: 3,
        historicalFlakyCount: 1,
        passedCount: 1,
        totalRuns: 5,
        name: 'severe flake',
      },
    ]);

    expect(brokenItems.map((item) => item.name)).toStrictEqual([
      'high fail rate',
      'low fail rate',
    ]);
    expect(flakyItems.map((item) => item.name)).toStrictEqual([
      'severe flake',
      'mild flake',
    ]);
  });

  it('prevents small-sample 1/1 failures from outranking chronic 9/10 failures', () => {
    const { brokenItems } = partitionSummary([
      {
        latestClassification: 'broken',
        historicalBrokenCount: 1,
        historicalFlakyCount: 0,
        passedCount: 0,
        totalRuns: 1,
        name: 'single run failure',
      },
      {
        latestClassification: 'broken',
        historicalBrokenCount: 9,
        historicalFlakyCount: 0,
        passedCount: 1,
        totalRuns: 10,
        name: 'chronic failure',
      },
    ]);

    expect(brokenItems.map((item) => item.name)).toStrictEqual([
      'chronic failure',
      'single run failure',
    ]);
  });
});

describe('allocateBucketSlots', () => {
  it('gives spare capacity to flaky when nothing is broken or infra', () => {
    const slots = allocateBucketSlots(15, { broken: 0, flaky: 13, infra: 0 });

    expect(slots.maxBroken).toBe(0);
    expect(slots.maxInfra).toBe(0);
    expect(slots.maxFlaky).toBe(13);
    expect(slots.maxBroken + slots.maxFlaky + slots.maxInfra).toBe(13);
  });

  it('prioritizes broken over infra over flaky when distributing spare capacity', () => {
    const slots = allocateBucketSlots(10, { broken: 10, flaky: 1, infra: 0 });

    expect(slots.maxBroken).toBe(9);
    expect(slots.maxFlaky).toBe(1);
    expect(slots.maxInfra).toBe(0);
  });

  it('returns zero slots when topN is zero or negative', () => {
    expect(
      allocateBucketSlots(0, { broken: 3, flaky: 2, infra: 1 }),
    ).toStrictEqual({
      maxBroken: 0,
      maxFlaky: 0,
      maxInfra: 0,
    });
    expect(
      allocateBucketSlots(-5, { broken: 3, flaky: 2, infra: 1 }),
    ).toStrictEqual({
      maxBroken: 0,
      maxFlaky: 0,
      maxInfra: 0,
    });
  });
});

describe('formatFlakyHistory', () => {
  it('includes both broken and flaky history', () => {
    const text = formatFlakyHistory({
      historicalBrokenCount: 2,
      historicalFlakyCount: 3,
      totalRuns: 8,
    });

    expect(text).toMatch(/failed 2\/8 runs/u);
    expect(text).toMatch(/flaky 3\/8 runs/u);
  });

  it('returns non-empty fallback when counts are zero', () => {
    expect(
      formatFlakyHistory({ historicalBrokenCount: 0, historicalFlakyCount: 0 }),
    ).toBe('flaky');
  });
});

describe('normalizeRepoFilePath', () => {
  it('prefixes testDir-relative paths', () => {
    expect(
      normalizeRepoFilePath(
        'accounts/account-syncing-settings-toggle.spec.ts',
        {
          prefix: 'tests/smoke-appium',
        },
      ),
    ).toBe(
      'tests/smoke-appium/accounts/account-syncing-settings-toggle.spec.ts',
    );
  });

  it('strips CI absolute checkout paths to repo-relative', () => {
    expect(
      normalizeRepoFilePath(
        '/Users/runner/work/metamask-mobile/metamask-mobile/tests/framework/config/global.setup.ts',
      ),
    ).toBe('tests/framework/config/global.setup.ts');
  });

  it('leaves paths already under tests/ unchanged when prefix is set', () => {
    expect(
      normalizeRepoFilePath('tests/smoke-appium/accounts/foo.spec.ts', {
        prefix: 'tests/smoke-appium',
      }),
    ).toBe('tests/smoke-appium/accounts/foo.spec.ts');
  });

  it('does not double-apply an identical prefix', () => {
    expect(
      normalizeRepoFilePath('tests/smoke-appium/accounts/foo.spec.ts', {
        prefix: 'tests/smoke-appium',
      }),
    ).toBe('tests/smoke-appium/accounts/foo.spec.ts');
  });

  it('returns relative paths unchanged when no prefix is set', () => {
    expect(normalizeRepoFilePath('accounts/foo.spec.ts')).toBe(
      'accounts/foo.spec.ts',
    );
  });
});

describe('createSlackBlocks path links', () => {
  it('builds blob URLs with normalized repo-relative paths', () => {
    const blocks = createSlackBlocks(
      [
        {
          name: 'toggles sync',
          path: 'accounts/account-syncing-settings-toggle.spec.ts',
          projectName: 'ios',
          latestClassification: 'broken',
          historicalBrokenCount: 1,
          historicalFlakyCount: 0,
          historicalInfraCount: 0,
          brokenCount: 1,
          flakyCount: 0,
          infraCount: 0,
          totalRuns: 1,
          lastBrokenError: 'timeout',
          lastBrokenRunUrl:
            'https://github.com/MetaMask/metamask-mobile/actions/runs/1',
        },
      ],
      '2026-06-24',
      {
        owner: 'MetaMask',
        repository: 'metamask-mobile',
        branch: 'main',
        reportTitle: 'Playwright Test Health Report',
        topN: 15,
        workflowsScanned: ['ci.yml'],
        workflowCount: 1,
        testFailureRunCount: 1,
        otherFailedRunCount: 0,
        lookbackDays: 1,
        testSourcePrefix: 'tests/smoke-appium',
      },
    );

    const link = findLinkByText(blocks, 'toggles sync');

    expect(link?.url).toBe(
      'https://github.com/MetaMask/metamask-mobile/blob/main/tests/smoke-appium/accounts/account-syncing-settings-toggle.spec.ts',
    );
  });

  it('splits ios and android into equal-weighted per-project lists', () => {
    const makeTest = (name, projectName) => ({
      name,
      path: `${name}.spec.ts`,
      projectName,
      latestClassification: 'broken',
      historicalBrokenCount: 2,
      historicalFlakyCount: 0,
      historicalInfraCount: 0,
      brokenCount: 2,
      flakyCount: 0,
      infraCount: 0,
      passedCount: 0,
      totalRuns: 2,
      lastBrokenError: 'boom',
      lastBrokenRunUrl:
        'https://github.com/MetaMask/metamask-mobile/actions/runs/1',
    });

    const summary = [
      makeTest('android-1', 'android'),
      makeTest('android-2', 'android'),
      makeTest('android-3', 'android'),
      makeTest('android-4', 'android'),
      makeTest('ios-1', 'ios'),
      makeTest('ios-2', 'ios'),
      makeTest('ios-3', 'ios'),
      makeTest('ios-4', 'ios'),
    ];

    const { projectGroups } = groupSummaryByProject(summary);
    expect(projectGroups.map((group) => group.projectName)).toStrictEqual([
      'android',
      'ios',
    ]);

    const slots = allocateProjectSlots(6, [
      { projectName: 'android', total: 4 },
      { projectName: 'ios', total: 4 },
    ]);
    expect(slots.get('android')).toBe(3);
    expect(slots.get('ios')).toBe(3);

    const oddSlots = allocateProjectSlots(7, [
      { projectName: 'android', total: 4 },
      { projectName: 'ios', total: 6 },
    ]);
    expect(oddSlots.get('android')).toBe(3);
    expect(oddSlots.get('ios')).toBe(4);

    const blocks = createSlackBlocks(summary, '2026-06-24', {
      owner: 'MetaMask',
      repository: 'metamask-mobile',
      branch: 'main',
      reportTitle: 'Playwright Test Health Report',
      topN: 6,
      workflowsScanned: ['ci.yml'],
      workflowCount: 4,
      testFailureRunCount: 4,
      otherFailedRunCount: 0,
      lookbackDays: 1,
      testSourcePrefix: 'tests/smoke-appium',
      groupByProject: true,
    });

    const texts = collectTextValues(blocks);

    expect(
      texts.some((text) => text.includes('android (4 failing, 0 flaky)')),
    ).toBe(true);
    expect(
      texts.some((text) => text.includes('ios (4 failing, 0 flaky)')),
    ).toBe(true);
    expect(texts.filter((text) => text.startsWith('android-'))).toHaveLength(3);
    expect(texts.filter((text) => text.startsWith('ios-'))).toHaveLength(3);
  });

  it('includes flaky count on failing items and uses most recent failure for flaky run log', () => {
    const summary = summarizeTestHealth([
      {
        key: 'ios::a.spec.ts::mixed failing',
        name: 'mixed failing',
        path: 'a.spec.ts',
        projectName: 'ios',
        classification: 'flaky',
        retries: 1,
        error: 'early flake',
        runId: '10',
        runUrl: 'https://example.com/10',
        date: new Date('2026-06-20T10:00:00Z'),
      },
      {
        key: 'ios::a.spec.ts::mixed failing',
        name: 'mixed failing',
        path: 'a.spec.ts',
        projectName: 'ios',
        classification: 'broken',
        retries: 1,
        error: 'latest failure',
        runId: '11',
        runUrl: 'https://example.com/11',
        date: new Date('2026-06-24T10:00:00Z'),
      },
      {
        key: 'ios::b.spec.ts::stale flake recent fail',
        name: 'stale flake recent fail',
        path: 'b.spec.ts',
        projectName: 'ios',
        classification: 'flaky',
        retries: 1,
        error: '6 day old flake',
        runId: '20',
        runUrl: 'https://example.com/20',
        date: new Date('2026-06-18T10:00:00Z'),
      },
      {
        key: 'ios::b.spec.ts::stale flake recent fail',
        name: 'stale flake recent fail',
        path: 'b.spec.ts',
        projectName: 'ios',
        classification: 'broken',
        retries: 1,
        error: 'yesterday failure',
        runId: '21',
        runUrl: 'https://example.com/21',
        date: new Date('2026-06-23T10:00:00Z'),
      },
      {
        key: 'ios::b.spec.ts::stale flake recent fail',
        name: 'stale flake recent fail',
        path: 'b.spec.ts',
        projectName: 'ios',
        classification: 'passed',
        retries: 0,
        error: '',
        runId: '22',
        runUrl: 'https://example.com/22',
        date: new Date('2026-06-24T10:00:00Z'),
      },
    ]);

    const blocks = createSlackBlocks(summary, '2026-06-24', {
      owner: 'MetaMask',
      repository: 'metamask-mobile',
      branch: 'main',
      reportTitle: 'Playwright Test Health Report',
      topN: 10,
      workflowsScanned: ['ci.yml'],
      workflowCount: 3,
      testFailureRunCount: 2,
      otherFailedRunCount: 0,
      lookbackDays: 7,
      testSourcePrefix: 'tests/smoke-appium',
    });

    const texts = collectTextValues(blocks);
    expect(
      texts.some((text) => text === 'failed 1/2 runs, flaky 1/2 runs'),
    ).toBe(true);
    expect(texts).toContain('yesterday failure');
    expect(texts).not.toContain('6 day old flake');

    const runLinks = findLinksByText(blocks, 'run log');
    expect(runLinks.map((node) => node.url)).toContain(
      'https://example.com/21',
    );
    expect(runLinks.map((node) => node.url)).not.toContain(
      'https://example.com/20',
    );
  });
});
