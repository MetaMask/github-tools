// Posts or updates the audit repair status comment on the PR of the audit-autofix branch.
//   node .github/scripts/audit-autofix/audit-repair-report.mts --repo <owner/repo> --branch <audit-autofix>
//     --run-id <id> --run-url <url> --repairs <n> --cap <n> --outcome <name> [--sha <sha>]
//     [--in-dir .tmp/report-in] [--append <file of lines the trusted job worked out>] [--dry-run]
// Sets already-green=true when the comment already ended in green on this --sha and this outcome is green again.
// A dry run only prints the comment. Reads <in-dir>/audit-repair/plan.json and claude-run.json from the audit-repair artifact when present.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

import { argValue, jsonLines, requiredArg } from '../shared/cli.mts';
import { ghApi, headRefFilter } from '../shared/gh-api.mts';
import { BY_AUDIT_BOT } from './lib/audit-autofix.mts';
import {
  alreadyGreen,
  buildReport,
  parseAutofixCost,
  parseState,
  REPORT_MARKER,
} from './lib/audit-repair-report.mts';

function readJson<Shape>(path: string): Shape | undefined {
  // A step that died mid-write leaves an empty file, so treat it as missing.
  if (!existsSync(path)) {
    return undefined;
  }
  const text = readFileSync(path, 'utf8').trim();
  try {
    return text ? (JSON.parse(text) as Shape) : undefined;
  } catch {
    // The agent can write this artifact, so a corrupt file must not stop the report.
    return undefined;
  }
}

const repo = requiredArg('--repo');
const branch = requiredArg('--branch');
const dir = `${argValue('--in-dir') ?? '.tmp/report-in'}/audit-repair`;
const plan = readJson<{
  plan: { action: string; steps: string[]; reason: string };
}>(`${dir}/plan.json`)?.plan;
const { total_cost_usd: rawCost } =
  readJson<Record<string, unknown>>(`${dir}/claude-run.json`) ?? {};
const cost =
  typeof rawCost === 'number' && Number.isFinite(rawCost) ? rawCost : undefined;

const [pr] = jsonLines<{ number: number; body: string | null }>(
  ghApi(`repos/${repo}/pulls?state=open&per_page=100`, {
    paginate: true,
    jq: headRefFilter(branch, '{number, body} | tojson'),
  }),
);
const prNumber = pr ? String(pr.number) : '';
const [comment] = prNumber
  ? jsonLines<{ id: number; body: string }>(
      ghApi(`repos/${repo}/issues/${prNumber}/comments`, {
        paginate: true,
        // Only the workflow's own comment: anyone else could plant the marker.
        jq: `.[] | ${BY_AUDIT_BOT} | select(.body | contains("${REPORT_MARKER}")) | {id, body} | tojson`,
      }),
    )
  : [];

// The workflow replies to the audit post once per commit that goes green, not on every green Main.
const previous = parseState(comment?.body);
if (
  requiredArg('--outcome') === 'green' &&
  alreadyGreen(previous, argValue('--sha')) &&
  process.env.GITHUB_OUTPUT
) {
  appendFileSync(process.env.GITHUB_OUTPUT, 'already-green=true\n');
}

const reportFile = `${argValue('--in-dir') ?? '.tmp/report-in'}/audit-autofix/repair-report.md`;
const dryRun = process.argv.includes('--dry-run');
const notesFile = argValue('--append') ?? '';
const body = buildReport({
  plan,
  outcome: requiredArg('--outcome'),
  sha: argValue('--sha'),
  repairsSoFar: Number(requiredArg('--repairs')),
  cap: Number(requiredArg('--cap')),
  costUsd: cost,
  runId: requiredArg('--run-id'),
  runUrl: requiredArg('--run-url'),
  previous,
  dryRun,
  agentReport: existsSync(reportFile)
    ? readFileSync(reportFile, 'utf8')
    : undefined,
  autofixCostUsd: parseAutofixCost(pr?.body ?? undefined),
  trustedNotes: existsSync(notesFile)
    ? readFileSync(notesFile, 'utf8')
    : undefined,
});

if (dryRun) {
  console.log(body);
} else if (!prNumber) {
  console.log(
    `::warning::No open PR for ${branch}; the status comment is only printed.`,
  );
  console.log(body);
} else if (comment) {
  ghApi(`repos/${repo}/issues/comments/${comment.id}`, {
    method: 'PATCH',
    body: { body },
  });
  console.log(`Updated comment ${comment.id} on PR #${prNumber}.`);
} else {
  ghApi(`repos/${repo}/issues/${prNumber}/comments`, {
    method: 'POST',
    body: { body },
  });
  console.log(`Commented on PR #${prNumber}.`);
}
