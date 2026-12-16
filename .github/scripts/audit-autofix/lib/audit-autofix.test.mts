import { describe, expect, it, vi } from 'vitest';

import {
  advisoriesNamedBy,
  allowedPaths,
  withoutPublishedSection,
  appendSection,
  isGeneratedTitle,
  prTitle,
  unmergedReleases,
  fitBody,
  buildPrBody,
  autofixRunIds,
  buildPrSection,
  missingEarlierItems,
  reportItems,
  sameBody,
  classifyPaths,
  mentionedIssues,
  parsePorcelain,
  selectIssues,
  stripClosingKeywords,
  auditIssueFilter,
} from './audit-autofix.mts';

const TITLE_PREFIX = 'Yarn Audit: new or newly blocking advisories on main';
vi.stubEnv('AUDIT_ISSUE_TITLE_PREFIX', TITLE_PREFIX);

describe('parsePorcelain', () => {
  it('reads modified, untracked and renamed entries', () => {
    expect(
      parsePorcelain(
        [
          ' M package.json',
          '?? .bashrc',
          'R  old.txt -> new.txt',
          'A  "quoted name.txt"',
          '',
        ].join('\n'),
      ),
    ).toStrictEqual([
      { path: 'package.json', untracked: false },
      { path: '.bashrc', untracked: true },
      { path: 'old.txt', untracked: false },
      { path: 'new.txt', untracked: false },
      { path: 'quoted name.txt', untracked: false },
    ]);
  });
});

describe('classifyPaths', () => {
  it('allows the dependency files and separates sandbox leftovers', () => {
    const result = classifyPaths(
      parsePorcelain(
        [
          ' M package.json',
          ' M yarn.lock',
          '?? .yarn/patches/dompurify-npm-3.4.17-abc.patch',
          ' M lavamoat/webpack/mv3/main/policy.json',
          '?? .bashrc',
          '?? .gitconfig',
          ' M app/scripts/background.js',
          ' M .yarnrc.yml',
          '?? sub/.bashrc',
        ].join('\n'),
      ),
    );

    expect(result.allowed).toStrictEqual([
      'package.json',
      'yarn.lock',
      '.yarn/patches/dompurify-npm-3.4.17-abc.patch',
      'lavamoat/webpack/mv3/main/policy.json',
    ]);
    expect(result.leftovers).toStrictEqual(['.bashrc', '.gitconfig']);
    expect(result.forbidden).toStrictEqual([
      'app/scripts/background.js',
      '.yarnrc.yml',
      'sub/.bashrc',
    ]);
  });

  it('allows only .patch files directly under .yarn/patches', () => {
    const { allowed, forbidden } = classifyPaths(
      parsePorcelain(
        [
          '?? .yarn/patches/a.patch',
          '?? .yarn/patches/a.sh',
          '?? .yarn/patches/dir/a.patch',
          ' M lavamoat/webpack/mv3/main/policy-override.json',
        ].join('\n'),
      ),
    );
    expect(allowed).toStrictEqual(['.yarn/patches/a.patch']);
    expect(forbidden).toHaveLength(3);
  });

  it('does not excuse a tracked dotfile edit', () => {
    expect(
      classifyPaths([{ path: '.bashrc', untracked: false }]).forbidden,
    ).toStrictEqual(['.bashrc']);
  });
});

describe('stripClosingKeywords', () => {
  it('drops lines that would close issues', () => {
    expect(
      stripClosingKeywords(
        'Fixed dompurify.\nFixes: #1\n- Closes #2\nresolves https://github.com/o/r/issues/3\nKept line',
      ),
    ).toBe('Fixed dompurify.\nKept line');
  });

  it('finds the keyword anywhere in the line and in any form', () => {
    const text = [
      'This change resolves #2.',
      '- see: fixes #3',
      '**Closes** #4',
      'Closes: o/r#5',
      'closed https://github.com/o/r/issues/6',
      'It fixes the issue in #7 without closing it.',
      'The prefix #8 and unfixes nothing.',
    ].join('\n');
    expect(stripClosingKeywords(text)).toBe(
      'It fixes the issue in #7 without closing it.\nThe prefix #8 and unfixes nothing.',
    );
  });

  it('keeps a same-repository reference the caller accepts', () => {
    const keep = (issue: number): boolean => issue === 10;
    expect(
      stripClosingKeywords('Closes: #10\nCloses: #11\nCloses: o/r#10', keep),
    ).toBe('Closes: #10');
  });
});

describe('buildPrBody', () => {
  const body = buildPrBody({
    runUrl: 'https://github.com/o/r/actions/runs/1',
    closes: 'Closes: #10\nNot closed: #11',
    report: 'Bumped dompurify.\nFixes: #99',
    advisoriesBefore: 5,
    advisoriesAfter: 2,
    necessityLines: ['- `a@npm:^1` -> `^2`: needed.'],
    deadPinLines: [],
    churnLines: ['- child: 1.0.0 -> 2.0.0 [production] [major jump]'],
    ageGateBypassed: ['dompurify'],
    costUsd: 1.234,
  });

  it('carries the evidence and the computed Closes lines', () => {
    expect(body).toContain('Closes: #10');
    expect(body).toContain('5 before, 2 after');
    expect(body).toContain('bypassed for: dompurify');
    expect(body).toContain('**LLM spend:** approximately $1.23');
    expect(body.indexOf('LLM spend')).toBeLessThan(
      body.indexOf('### Evidence'),
    );
    expect(body).toContain('  - `a@npm:^1` -> `^2`: needed.');
    expect(body).toContain(
      '  - child: 1.0.0 -> 2.0.0 [production] [major jump]',
    );
    expect(body).toContain('CHANGELOG entry: null');
    expect(body).toContain('Not run by the workflow');
  });

  it('does not let the agent report add closing keywords', () => {
    expect(body).not.toContain('#99');
  });

  it('lists removed dead pins only when there are some', () => {
    const input = {
      runUrl: 'u',
      closes: '',
      report: 'r',
      advisoriesBefore: 1,
      advisoriesAfter: 0,
      necessityLines: [],
      churnLines: [],
      ageGateBypassed: [],
      costUsd: undefined,
    };
    expect(buildPrBody({ ...input, deadPinLines: [] })).not.toContain(
      'Cleaned up',
    );
    expect(
      buildPrBody({ ...input, deadPinLines: ['- Removed dead pin `a`.'] }),
    ).toContain('  - Removed dead pin `a`.');
  });
});

describe('buildPrSection', () => {
  const section = buildPrSection({
    runUrl: 'https://github.com/o/r/actions/runs/2',
    closes: 'Closes: #20',
    report: 'Bumped nanoid.\nFixes: #98',
    advisoriesBefore: 3,
    advisoriesAfter: 2,
    necessityLines: [],
    deadPinLines: [],
    churnLines: [],
    ageGateBypassed: [],
    costUsd: 0.5,
  });

  it('adds the run, its spend and its Closes line under one heading', () => {
    expect(section).toContain('### Added by the [audit autofix run]');
    expect(section).toContain('**LLM spend:** approximately $0.50');
    expect(section).toContain('Closes: #20');
    expect(section).toContain('3 before, 2 after');
  });

  it('strips closing keywords the agent wrote itself', () => {
    expect(section).not.toContain('Fixes: #98');
  });
});

describe('buildPrBody over several runs', () => {
  const input = {
    runUrl: 'https://x/runs/3',
    runUrls: ['https://x/runs/1', 'https://x/runs/3'],
    closes: 'Closes: #1',
    report: 'r',
    advisoriesBefore: 5,
    advisoriesAfter: 1,
    necessityLines: [],
    deadPinLines: [],
    churnLines: [],
    ageGateBypassed: [],
    costUsd: 2.5,
  };

  it('links every run and sums the spend over them', () => {
    const body = buildPrBody(input);
    expect(body).toContain(
      '([run 1](https://x/runs/1), [run 2](https://x/runs/3))',
    );
    expect(body).toContain('approximately $2.50 in total over 2 autofix runs');
    expect(body).toContain('5 before, 1 after');
  });

  it('keeps the single-run wording without runUrls', () => {
    const body = buildPrBody({ ...input, runUrls: undefined });
    expect(body).toContain('[audit autofix workflow](https://x/runs/3)');
    expect(body).not.toContain('in total over');
  });
});

describe('autofixRunIds', () => {
  it('reads the trailers oldest first and skips repeats and other commits', () => {
    expect(
      autofixRunIds([
        'bump: fix audit advisories\n\nAudit-Autofix: 11',
        'bump: repair audit fix (lavamoat-policy)',
        'bump: fix audit advisories\n\nAudit-Autofix: 22\n',
        'again\n\nAudit-Autofix: 11',
      ]),
    ).toStrictEqual(['11', '22']);
  });
});

describe('missingEarlierItems', () => {
  const earlier =
    '### B\n- **fast-xml-parser** (low)\n  - **not a package line**\n- **hono** (low)\n\n### C\n- **nanoid** (high)\n';

  it('lists items at any depth', () => {
    expect(reportItems(earlier)).toStrictEqual([
      'fast-xml-parser',
      'not a package line',
      'hono',
      'nanoid',
    ]);
  });

  it('finds the items a merged report dropped', () => {
    const merged =
      '### B\n- **fast-xml-parser** (low)\n- **hono** (low)\n- **nanoid** (high)\n  - **not a package line**\n- **new-one** (low)\n';
    expect(missingEarlierItems(earlier, merged)).toStrictEqual([]);
    expect(missingEarlierItems(earlier, '- **hono** (low)\n')).toStrictEqual([
      'fast-xml-parser',
      'not a package line',
      'nanoid',
    ]);
  });
});

describe('sameBody', () => {
  it('ignores CRLF and surrounding whitespace', () => {
    expect(sameBody('a\r\nb\r\n', 'a\nb')).toBe(true);
    expect(sameBody('a\nb', 'a\nc')).toBe(false);
  });
});

describe('mentionedIssues', () => {
  it('collects the issues the close gate covered', () => {
    expect(
      mentionedIssues(
        'Closes: #10\n\nNot closed:\n- #11: 1 of 2 still reported',
      ),
    ).toStrictEqual(new Set([10, 11]));
    expect(mentionedIssues('nothing here')).toStrictEqual(new Set());
  });

  it('ignores an issue only mentioned in prose', () => {
    expect(
      mentionedIssues('See #12 and the notes on #13.\nCloses: #10'),
    ).toStrictEqual(new Set([10]));
  });
});

describe('selectIssues', () => {
  const issues = [
    {
      number: 1,
      title: 'Yarn Audit: new or newly blocking advisories on main',
      body: '',
    },
    {
      number: 2,
      title: 'Yarn Audit: new or newly blocking advisories on main',
      body: '',
    },
    { number: 3, title: 'Something else', body: '' },
  ];

  it('takes every audit issue for "open"', () => {
    expect(
      selectIssues(issues, 'open').map(({ number }) => number),
    ).toStrictEqual([1, 2]);
  });

  it('takes the listed numbers and ignores non-audit issues', () => {
    expect(
      selectIssues(issues, '#2, 3, x').map(({ number }) => number),
    ).toStrictEqual([2]);
  });
});

describe('fitBody', () => {
  it('keeps a short text and cuts a long one with a note', () => {
    expect(fitBody('short', 100)).toBe('short');
    const cut = fitBody('x'.repeat(500), 200);
    expect(cut).toHaveLength(200);
    expect(cut).toContain('cut to fit');
  });

  it('cuts at a line break, not inside a line', () => {
    const text = Array.from({ length: 50 }, (_, i) => `line ${i}`).join('\n');
    const cut = fitBody(text, 250);
    expect(cut.length).toBeLessThanOrEqual(250);
    expect(cut.split('\n\n…')[0]).toMatch(/line \d+$/u);
    expect(text).toContain(cut.split('\n\n…')[0]);
  });
});

describe('appendSection', () => {
  it('joins the section with a rule when it fits', () => {
    expect(appendSection('body\n', 'more', 100)).toBe('body\n\n---\n\nmore');
  });

  it('cuts the section so the whole stays within the limit', () => {
    const result = appendSection('body', 'y'.repeat(500), 200);
    expect(result.length).toBeLessThanOrEqual(200);
    expect(result).toContain('cut to fit');
  });

  it('leaves the body alone when nothing fits', () => {
    expect(appendSection('z'.repeat(190), 'more', 200)).toBe('z'.repeat(190));
  });
});

describe('advisoriesNamedBy', () => {
  it('keeps only the advisories whose URL an issue body names', () => {
    const advisories = [
      { url: 'https://x/GHSA-1' },
      { url: 'https://x/GHSA-2' },
    ];
    expect(
      advisoriesNamedBy(advisories, [{ body: 'see https://x/GHSA-2 here' }]),
    ).toStrictEqual([{ url: 'https://x/GHSA-2' }]);
  });
});

describe('unmergedReleases', () => {
  it('lists the release branches newer than stable, oldest first', () => {
    expect(
      unmergedReleases(
        [
          'refs/heads/release/13.59.0',
          'refs/heads/release/13.61.0',
          'refs/heads/release/13.60.0',
          'refs/heads/release/13.9.0',
          'refs/heads/release/test',
          'refs/heads/release/13.60.0-rc',
        ],
        '13.59.0',
      ),
    ).toStrictEqual(['13.60.0', '13.61.0']);
  });

  it('compares numbers, not strings, and counts a patch release', () => {
    expect(
      unmergedReleases(
        ['release/13.10.0', 'release/13.9.1', 'release/13.9.0'],
        '13.9.0',
      ),
    ).toStrictEqual(['13.9.1', '13.10.0']);
  });

  it('is empty when every release is merged', () => {
    expect(unmergedReleases(['release/13.59.0'], '13.59.0')).toStrictEqual([]);
  });
});

describe('prTitle', () => {
  it('adds one cp token per release', () => {
    expect(prTitle([])).toBe('bump: fix audit advisories');
    expect(prTitle(['13.60.0', '13.61.0'])).toBe(
      'bump: fix audit advisories cp-13.60.0 cp-13.61.0',
    );
  });

  it('recognizes only titles the workflow wrote', () => {
    expect(isGeneratedTitle('bump: fix audit advisories')).toBe(true);
    expect(isGeneratedTitle('bump: fix audit advisories cp-13.60.0')).toBe(
      true,
    );
    expect(isGeneratedTitle('bump: fix audit advisories for glob')).toBe(false);
  });
});

describe('auditIssueFilter', () => {
  it('keeps only open issues the bot authored with the audit title', () => {
    const filter = auditIssueFilter('.number');
    expect(filter).toContain('.user.login == "github-actions[bot]"');
    expect(filter).toContain('.pull_request == null');
    expect(filter).toContain(
      'startswith("Yarn Audit: new or newly blocking advisories on main")',
    );
    expect(filter.endsWith('| .number')).toBe(true);
  });

  it('quotes the configured prefix and needs it to be set', () => {
    vi.stubEnv('AUDIT_ISSUE_TITLE_PREFIX', 'Audit "quoted"');
    expect(auditIssueFilter('.number')).toContain(
      'startswith("Audit \\"quoted\\"")',
    );
    vi.stubEnv('AUDIT_ISSUE_TITLE_PREFIX', '');
    expect(() => auditIssueFilter('.number')).toThrow(
      'Set AUDIT_ISSUE_TITLE_PREFIX.',
    );
    vi.stubEnv('AUDIT_ISSUE_TITLE_PREFIX', TITLE_PREFIX);
  });
});

describe('withoutPublishedSection', () => {
  it('cuts the section the publish job appended', () => {
    expect(
      withoutPublishedSection(
        'Body\n\n### Checked by the publish job\n\n- ok\n',
      ),
    ).toBe('Body');
  });

  it('leaves a body without the section whole', () => {
    expect(withoutPublishedSection('Body')).toBe('Body');
  });

  it('cuts every section of an appended body', () => {
    const rolled =
      'A\n\n### Checked by the publish job\n\n- 1\n\n---\n\nB\nCloses: #5\n\n### Checked by the publish job\n\n- 2\n\n---\n\nC\n\n### Checked by the publish job\n\n- 3\n';
    expect(withoutPublishedSection(rolled)).toBe(
      'A\n\n---\n\nB\nCloses: #5\n\n---\n\nC',
    );
  });
});

describe('allowedPaths', () => {
  it('replaces the defaults with AUDIT_ALLOWED_PATHS', () => {
    vi.stubEnv('AUDIT_ALLOWED_PATHS', JSON.stringify(['^patches/.+\\.patch$']));
    const classified = classifyPaths([
      { path: 'patches/a.patch', untracked: false },
      { path: 'package.json', untracked: false },
    ]);
    vi.unstubAllEnvs();
    vi.stubEnv('AUDIT_ISSUE_TITLE_PREFIX', TITLE_PREFIX);
    expect(classified.allowed).toStrictEqual(['patches/a.patch']);
    expect(classified.forbidden).toStrictEqual(['package.json']);
  });

  it('rejects a value that is not a JSON array of strings', () => {
    vi.stubEnv('AUDIT_ALLOWED_PATHS', '{"a":1}');
    expect(() => allowedPaths()).toThrow('JSON array of strings');
    vi.unstubAllEnvs();
    vi.stubEnv('AUDIT_ISSUE_TITLE_PREFIX', TITLE_PREFIX);
  });
});
