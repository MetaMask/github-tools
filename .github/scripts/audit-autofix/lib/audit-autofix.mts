// Only these paths may change in an audit fix; anything else needs a human.
const DEFAULT_ALLOWED_PATHS: RegExp[] = [
  /^package\.json$/u,
  /^yarn\.lock$/u,
  /^\.yarn\/patches\/[^/]+\.patch$/u,
  /^lavamoat\/webpack\/.+\/policy\.json$/u,
];

// Files the Claude Code sandbox creates (empty) in the repo root.
const SANDBOX_LEFTOVERS = new Set([
  '.bash_profile',
  '.bashrc',
  '.gitconfig',
  '.mcp.json',
  '.profile',
  '.ripgreprc',
  '.zprofile',
  '.zshrc',
]);

// `AUDIT_ALLOWED_PATHS` replaces the default list: a JSON array of regular expression sources
// matched against repository-relative paths (for example a repository that keeps patches in `patches/`).
export function allowedPaths(): RegExp[] {
  const configured = process.env.AUDIT_ALLOWED_PATHS;
  if (!configured) {
    return DEFAULT_ALLOWED_PATHS;
  }
  const sources: unknown = JSON.parse(configured);
  if (
    !Array.isArray(sources) ||
    sources.some((source) => typeof source !== 'string')
  ) {
    throw new Error('AUDIT_ALLOWED_PATHS must be a JSON array of strings.');
  }
  return (sources as string[]).map((source) => new RegExp(source, 'u'));
}

export type StatusEntry = { path: string; untracked: boolean };

export type PathClassification = {
  allowed: string[];
  /** Untracked sandbox dotfiles to delete before committing. */
  leftovers: string[];
  forbidden: string[];
};

// Reads `git status --porcelain=v1 -uall`; a rename lists both sides.
export function parsePorcelain(text: string): StatusEntry[] {
  const entries: StatusEntry[] = [];
  for (const line of text.split(/\r?\n/u)) {
    if (line.length < 4) {
      continue;
    }
    const untracked = line.startsWith('??');
    for (const path of line.slice(3).split(' -> ')) {
      entries.push({ path: path.replace(/^"(.*)"$/u, '$1'), untracked });
    }
  }
  return entries;
}

export function classifyPaths(entries: StatusEntry[]): PathClassification {
  const result: PathClassification = {
    allowed: [],
    leftovers: [],
    forbidden: [],
  };
  const allowed = allowedPaths();
  for (const { path, untracked } of entries) {
    if (untracked && SANDBOX_LEFTOVERS.has(path)) {
      result.leftovers.push(path);
    } else if (allowed.some((pattern) => pattern.test(path))) {
      result.allowed.push(path);
    } else {
      result.forbidden.push(path);
    }
  }
  return result;
}

// GitHub closes an issue when one of these keywords is followed by `#N`, `owner/repo#N` or an
// issue URL; a colon and Markdown emphasis may sit in between.
const CLOSING_REFERENCE =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b[*_`]*:?[*_`]*\s+(?:https?:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/(\d+)|([\w.-]+\/[\w.-]+)?#(\d+))/giu;

// Drops every line that would close an issue, wherever the keyword sits in the line. Only a
// same-repository `#N` that `keep` accepts survives; the gate's own `Closes:` lines pass this way.
export function stripClosingKeywords(
  text: string,
  keep: (issue: number) => boolean = () => false,
): string {
  return text
    .split(/\r?\n/u)
    .filter(
      (line) =>
        ![...line.matchAll(CLOSING_REFERENCE)].some(
          ([, , repoPrefix, issue]) =>
            repoPrefix !== undefined ||
            issue === undefined ||
            !keep(Number(issue)),
        ),
    )
    .join('\n');
}

export type PrBodyInput = {
  runUrl: string;
  /** Every autofix run behind the PR, oldest first, when a rolling run rewrites the whole description. */
  runUrls?: string[] | undefined;
  /** Output of `audit-closes` (`Closes: #N` lines and the not-closed notes). */
  closes: string;
  /** The agent's own explanation. */
  report: string;
  advisoriesBefore: number;
  advisoriesAfter: number;
  /** One line per added resolution, from `resolution-necessity`. */
  necessityLines: string[];
  /** Dead pins and unused patches the workflow removed, from `prune-dead-pins`. */
  deadPinLines: string[];
  /** Production packages that moved because a targeted package depends on them, from `lockfile-churn-guard`. */
  churnLines: string[];
  /** Packages whose age gate was bypassed. */
  ageGateBypassed: string[];
  costUsd: number | undefined;
};

function evidenceLines(input: PrBodyInput): string[] {
  return [
    `- Advisories on the branch: ${input.advisoriesBefore} before, ${input.advisoriesAfter} after (\`yarn npm audit --recursive\`).`,
    input.ageGateBypassed.length > 0
      ? `- Age gate (\`npmMinimalAgeGate\`) bypassed for: ${input.ageGateBypassed.join(', ')}.`
      : '- Age gate bypassed for: nothing.',
    ...(input.necessityLines.length > 0
      ? ['- Resolutions added, each tested by removing it:']
      : []),
    ...input.necessityLines.map((line) => `  ${line}`),
    ...(input.deadPinLines.length > 0
      ? ['- Cleaned up by the workflow (the lockfile is unchanged by this):']
      : []),
    ...input.deadPinLines.map((line) => `  ${line}`),
    ...(input.churnLines.length > 0
      ? [
          '- Production packages that moved with a fix (a targeted package depends on them):',
        ]
      : []),
    ...input.churnLines.map((line) => `  ${line}`),
    "- Not run by the workflow: unit and E2E tests, builds, and `yarn lavamoat:auto`. CI decides, and later steps apply CI's LavaMoat policy diff.",
  ];
}

// total_cost_usd is Claude Code's own price-table estimate, not gateway billing.
function spendLine(costUsd: number | undefined, runs = 1): string {
  if (costUsd === undefined) {
    return '**LLM spend:** not reported.';
  }
  const total = runs > 1 ? ` in total over ${runs} autofix runs` : '';
  return `**LLM spend:** approximately $${costUsd.toFixed(2)}${total} (estimated by Claude Code, not the billed amount).`;
}

export function buildPrBody(input: PrBodyInput): string {
  const evidence = evidenceLines(input);
  const runUrls = input.runUrls ?? [input.runUrl];
  const runs =
    runUrls.length > 1
      ? runUrls.map((url, index) => `[run ${index + 1}](${url})`).join(', ')
      : `[audit autofix workflow](${input.runUrl})`;

  return [
    '## **Description**',
    '',
    `This PR was prepared by the audit autofix workflow (${runs}), not by a person. It is a draft until a human has reviewed it.`,
    '',
    spendLine(input.costUsd, runUrls.length),
    '',
    fitReport(input.report),
    '',
    '### Evidence from the workflow',
    '',
    ...evidence,
    '',
    '## **Changelog**',
    '',
    'CHANGELOG entry: null',
    '',
    '## **Related issues**',
    '',
    input.closes.trim(),
    '',
    '<!--',
    '## **Manual testing steps**',
    '## **Screenshots/Recordings**',
    '## **Pre-merge author checklist**',
    '## **Pre-merge reviewer checklist**',
    '-->',
    '',
  ].join('\n');
}

// What a rolling run adds to the open PR's body: the facts of a new PR body under their own heading.
export function buildPrSection(input: PrBodyInput): string {
  return [
    `### Added by the [audit autofix run](${input.runUrl})`,
    '',
    spendLine(input.costUsd),
    '',
    fitReport(input.report),
    '',
    ...evidenceLines(input),
    '',
    input.closes.trim(),
    '',
  ].join('\n');
}

const TITLE_BASE = 'bump: fix audit advisories';

function versionParts(version: string): number[] {
  return version.split('.').map(Number);
}

function isNewer(version: string, other: string): boolean {
  const [left, right] = [versionParts(version), versionParts(other)];
  const at = left.findIndex((part, index) => part !== right[index]);
  return at !== -1 && (left[at] ?? 0) > (right[at] ?? 0);
}

// Versions of the `release/x.y.z` refs newer than `stable`, oldest first: the releases still to be merged.
export function unmergedReleases(
  refs: string[],
  stableVersion: string,
): string[] {
  const versions = refs
    .map((ref) => /(?:^|\/)release\/(\d+\.\d+\.\d+)$/u.exec(ref)?.[1])
    .filter((version): version is string => version !== undefined)
    .filter((version) => isNewer(version, stableVersion));
  return [...new Set(versions)].sort((left, right) =>
    isNewer(left, right) ? 1 : -1,
  );
}

// The release tooling picks `cp-x.y.z` tokens out of a title, one per release the fix goes to.
export function prTitle(releases: string[]): string {
  return `${TITLE_BASE}${releases.map((version) => ` cp-${version}`).join('')}`;
}

// A title this workflow wrote, as opposed to one a person changed.
export function isGeneratedTitle(title: string): boolean {
  return new RegExp(`^${TITLE_BASE}(?: cp-\\d+\\.\\d+\\.\\d+)*$`, 'u').test(
    title.trim(),
  );
}

// Issues a PR body already covers: the `Closes: #N` lines and the `- #N: why` notes of the
// trusted close gate. A rolling run does not retry them; a `#N` in the agent's prose does not count.
export function mentionedIssues(body: string): Set<number> {
  return new Set(
    [...body.matchAll(/^\s*(?:Closes:\s*|[-*]\s+)#(\d+)\b/gmu)].map((match) =>
      Number(match[1]),
    ),
  );
}

// The heading under which the publish job appends what it verified itself.
export const PUBLISHED_HEADING = '### Checked by the publish job';

// The body without the sections the publish job appended (each runs to the next `---` or the end),
// so it compares with what the agent wrote and a new append does not stack a second one.
export function withoutPublishedSection(body: string): string {
  const section = new RegExp(
    `\\n*${PUBLISHED_HEADING}[\\s\\S]*?(?=\\n+---\\n|$)`,
    'gu',
  );
  return body.replace(section, '');
}

// Run ids from the `Audit-Autofix: <run id>` trailers of a PR's commit messages, oldest first.
export function autofixRunIds(messages: string[]): string[] {
  const ids: string[] = [];
  for (const message of messages) {
    for (const match of message.matchAll(/^Audit-Autofix:\s*(\d+)\s*$/gmu)) {
      const [, id] = match;
      if (id !== undefined && !ids.includes(id)) {
        ids.push(id);
      }
    }
  }
  return ids;
}

// The packages a report names as list items (`- **pkg** ...`), at any depth.
export function reportItems(report: string): string[] {
  return [...report.matchAll(/^\s*[-*]\s+\*\*([^*]+)\*\*/gmu)].map((match) =>
    (match[1] ?? '').trim(),
  );
}

// Items the earlier rounds reported that a merged report no longer names.
export function missingEarlierItems(
  earlierReport: string,
  mergedReport: string,
): string[] {
  const kept = new Set(reportItems(mergedReport));
  return reportItems(earlierReport).filter((item) => !kept.has(item));
}

// GitHub may store the body with CRLF and trim it; compare without those.
export function sameBody(left: string, right: string): boolean {
  const normalize = (text: string): string =>
    text.replace(/\r\n/gu, '\n').trim();
  return normalize(left) === normalize(right);
}

// The advisories an explicit issue list names, by advisory URL; the agent fixes only these.
export function advisoriesNamedBy<Advisory extends { url: string }>(
  advisories: Advisory[],
  issues: { body: string }[],
): Advisory[] {
  return advisories.filter(({ url }) =>
    issues.some(({ body }) => body.includes(url)),
  );
}

export type SelectableIssue = { number: number; title: string; body: string };

// What the audit workflow starts its tracking issues' titles with (`AUDIT_ISSUE_TITLE_PREFIX`).
export function auditIssueTitlePrefix(): string {
  const prefix = process.env.AUDIT_ISSUE_TITLE_PREFIX ?? '';
  if (prefix.length === 0) {
    throw new Error('Set AUDIT_ISSUE_TITLE_PREFIX.');
  }
  return prefix;
}

/** The audit posts its issues with the workflow's own GITHUB_TOKEN; anyone else's issue is not a bot issue. */
export const AUDIT_ISSUE_AUTHOR = 'github-actions[bot]';

/** jq step that keeps only what the audit bot authored (an issue or a comment). */
export const BY_AUDIT_BOT = `select(.user.login == "${AUDIT_ISSUE_AUTHOR}")`;

// jq over the issues list: the open audit issues authored by the bot, mapped by `projection`.
export function auditIssueFilter(projection: string): string {
  return `.[] | select(.pull_request == null) | ${BY_AUDIT_BOT} | select(.title | startswith(${JSON.stringify(auditIssueTitlePrefix())})) | ${projection}`;
}

// `open` selects every open bot issue; otherwise a comma-separated list of issue numbers.
export function selectIssues(
  issues: SelectableIssue[],
  input: string,
): SelectableIssue[] {
  const prefix = auditIssueTitlePrefix();
  const audit = issues.filter(({ title }) => title.startsWith(prefix));
  if (input.trim() === 'open') {
    return audit;
  }
  const wanted = new Set(
    input
      .split(',')
      .map((part) => Number(part.trim().replace(/^#/u, '')))
      .filter((number) => Number.isInteger(number) && number > 0),
  );
  return audit.filter(({ number }) => wanted.has(number));
}

// GitHub rejects a pull request description over 65,536 characters; stay well under it.
export const BODY_LIMIT = 60_000;

// The agent's report is the only unbounded part, so it is cut first; the evidence, the changelog
// line and the Closes lines that follow it stay whole.
const REPORT_LIMIT = 40_000;

const CUT_NOTE =
  "\n\n… (cut to fit the description limit; the full report is in the workflow run's `audit-autofix` artifact)";

// The start of the text, ended at a line break so no line or table row is left half written, plus a note.
function cutAtLine(text: string, limit: number): string {
  const kept = text.slice(0, Math.max(0, limit - CUT_NOTE.length));
  const end = kept.lastIndexOf('\n');
  return `${end > 0 ? kept.slice(0, end) : kept}${CUT_NOTE}`;
}

function fitReport(report: string): string {
  const text = stripClosingKeywords(report).trim();
  return text.length <= REPORT_LIMIT ? text : cutAtLine(text, REPORT_LIMIT);
}

// The text itself, or its start plus a note when it would not fit. Last resort after fitReport.
export function fitBody(text: string, limit = BODY_LIMIT): string {
  return text.length <= limit ? text : cutAtLine(text, limit);
}

// The current description plus a new section, cutting the section so the total fits.
export function appendSection(
  current: string,
  section: string,
  limit = BODY_LIMIT,
): string {
  const head = `${current.trimEnd()}\n\n---\n\n`;
  const room = limit - head.length;
  if (section.length <= room) {
    return `${head}${section}`;
  }
  // The current text alone may leave no room; then it stays as it is.
  return room > CUT_NOTE.length
    ? `${head}${cutAtLine(section, room)}`
    : current;
}
