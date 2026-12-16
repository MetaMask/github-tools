// Deterministic steps around the audit autofix agent.
//
//   select --issues <open|1,2> [--existing-pr-head audit-autofix] [--rolling-pr <number>]
//       Picks the open issues posted by the audit bot that still have advisories (from AUDIT_CURRENT_FILE), writes
//       .tmp/audit-autofix/issues.json and sets has-work for the workflow. Stops when an open
//       PR from the audit-autofix branch already exists, except the --rolling-pr one: a rolling run
//       adds to that PR and skips the issues its body already mentions.
//   gate
//       Fails when the agent changed anything outside the allowed paths; deletes the empty
//       dotfiles the sandbox leaves behind. Exit 3 means the agent changed nothing.
//   previous --pr <number>
//       For a rolling run: downloads the artifacts of the autofix runs named by the
//       Audit-Autofix trailers on the PR, and writes what the next steps need (the earlier report,
//       the first run's audit, the union of targets, the summed spend).
//   body --run-url <url>
//       Writes .tmp/audit-autofix/pr-body.md (the whole description, covering every round) and
//       pr-section.md (this run alone) from the agent report and the command outputs.
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';

import { argValue, readJsonFile, readTextIfExists } from '../shared/cli.mts';
import { ghApi, headRefFilter } from '../shared/gh-api.mts';
import { retry } from '../shared/retry.mts';
import { AUDIT_CURRENT_FILE, readAdvisories } from './lib/audit-advisories.mts';
import {
  advisoriesNamedBy,
  autofixRunIds,
  buildPrBody,
  buildPrSection,
  classifyPaths,
  mentionedIssues,
  missingEarlierItems,
  fitBody,
  parsePorcelain,
  selectIssues,
} from './lib/audit-autofix.mts';
import type { SelectableIssue } from './lib/audit-autofix.mts';
import { computeCloses } from './lib/audit-closes.mts';
import { fetchAuditIssues } from './lib/audit-issues.mts';
import { currentRepo, issuesRepo } from './lib/repository.mts';

// The delay between attempts is 5 s, then 10 s.
const withRetry = async <Result,>(
  operation: () => Result | Promise<Result>,
): Promise<Result> =>
  await retry(async () => (await operation()) as Result, {
    delayMilliseconds: 5000,
  });

const DIR = '.tmp/audit-autofix';
// Outside DIR, so the earlier runs' files are not uploaded again with this run.
const PREVIOUS_DIR = '.tmp/audit-autofix-previous';
// URLs of the advisories a run was scoped to by naming issues; absent when every advisory is in scope.
const SCOPE_FILE = `${DIR}/scope-urls.json`;
const EXIT_NO_CHANGES = 3;

function setOutput(name: string, value: string): void {
  console.log(`${name}=${value}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
  }
}

async function select(): Promise<void> {
  mkdirSync(DIR, { recursive: true });
  const repo = currentRepo();
  const head = argValue('--existing-pr-head') ?? 'audit-autofix';

  // A single GitHub 5xx must not fail the run.
  const openPrs = (
    await withRetry(() =>
      ghApi(`/repos/${repo}/pulls?state=open&per_page=100`, {
        paginate: true,
        jq: headRefFilter(head, '"#\\(.number) \\(.head.ref)"'),
      }),
    )
  )
    .split('\n')
    .filter(Boolean);
  // A rolling run adds to this one open PR; any other open audit PR still stops the run.
  const rollingPr = argValue('--rolling-pr');
  const blocking = rollingPr
    ? openPrs.filter((line) => !line.startsWith(`#${rollingPr} `))
    : openPrs;
  if (blocking.length > 0) {
    console.log(`An audit fix PR is already open: ${blocking.join(', ')}`);
    setOutput('has-work', 'false');
    setOutput('reason', 'open-pr');
    return;
  }

  // A fork test reads the real bot issues from the upstream repository.
  const issuesSource = issuesRepo(repo);
  const issues = await withRetry(() =>
    fetchAuditIssues<SelectableIssue>(
      issuesSource,
      '{number, title, body: (.body // "")}',
    ),
  );
  const wanted = argValue('--issues') ?? 'open';
  const rolledIn = rollingPr
    ? mentionedIssues(
        await withRetry(() =>
          ghApi(`/repos/${repo}/pulls/${rollingPr}`, { jq: '.body // ""' }),
        ),
      )
    : new Set<number>();
  const selected = selectIssues(issues, wanted).filter(
    ({ number }) => wanted.trim() !== 'open' || !rolledIn.has(number),
  );

  const advisories = readAdvisories(AUDIT_CURRENT_FILE);
  // An empty list is a clean audit: every selected issue then only needs closing.
  if (advisories === null) {
    throw new Error(`Cannot read advisories from ${AUDIT_CURRENT_FILE}`);
  }
  // Issues whose advisories are already gone on main need no fix, only closing.
  const decisions = computeCloses(selected, advisories);
  // An issue with no parseable advisory has nothing for the agent to fix.
  const unreadable = decisions.filter(
    ({ advisoryCount }) => advisoryCount === 0,
  );
  if (unreadable.length > 0) {
    console.log(
      `::warning::No advisories could be read from issue(s) ${unreadable.map(({ number }) => `#${number}`).join(', ')}.`,
    );
  }
  const work = selected.filter((issue) =>
    decisions.some(
      ({ number, closes, advisoryCount }) =>
        number === issue.number && !closes && advisoryCount > 0,
    ),
  );
  console.log(
    `Selected ${selected.length} issues, ${work.length} still have advisories.`,
  );

  writeFileSync(`${DIR}/issues.json`, JSON.stringify(work, null, 2));
  // Naming issues scopes the work to them; `open` leaves every advisory in scope.
  const beforeFile = `${DIR}/audit-before.json`;
  if (wanted.trim() !== 'open' && work.length > 0 && existsSync(beforeFile)) {
    const all = JSON.parse(readFileSync(beforeFile, 'utf8')) as {
      url: string;
    }[];
    const named = advisoriesNamedBy(all, work);
    console.log(
      `Scoped to the named issues: ${named.length} of ${all.length} advisories.`,
    );
    if (named.length > 0) {
      writeFileSync(beforeFile, JSON.stringify(named, null, 2));
      writeFileSync(SCOPE_FILE, JSON.stringify(named.map(({ url }) => url)));
    }
  }
  setOutput('has-work', work.length > 0 ? 'true' : 'false');
  setOutput('reason', work.length > 0 ? 'issues' : 'nothing-to-fix');
}

type PreviousRuns = {
  complete: boolean;
  runUrls: string[];
  costUsd: number;
  bypassed: string[];
};

function readLines(file: string): string[] {
  return readTextIfExists(file)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

// Each run's artifact holds that run's files; the latest one already covers the earlier rounds.
async function previous(): Promise<void> {
  const repo = currentRepo();
  const pr = argValue('--pr');
  if (!pr) {
    throw new Error('previous needs --pr <number>');
  }
  mkdirSync(DIR, { recursive: true });
  rmSync(PREVIOUS_DIR, { recursive: true, force: true });
  mkdirSync(PREVIOUS_DIR, { recursive: true });

  const messages = (
    await withRetry(() =>
      ghApi(`/repos/${repo}/pulls/${pr}/commits?per_page=100`, {
        paginate: true,
        jq: '.[] | .commit.message | @json',
      }),
    )
  )
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as string);
  const runIds = autofixRunIds(messages);

  const downloaded: string[] = [];
  for (const id of runIds) {
    try {
      execFileSync(
        'gh',
        [
          'run',
          'download',
          id,
          '--repo',
          repo,
          '-n',
          'audit-autofix',
          '-D',
          `${PREVIOUS_DIR}/${id}`,
        ],
        { stdio: 'inherit' },
      );
      downloaded.push(id);
    } catch {
      console.log(
        `::warning::The files of autofix run ${id} could not be downloaded.`,
      );
    }
  }
  const complete = runIds.length > 0 && downloaded.length === runIds.length;
  const serverUrl = process.env.GITHUB_SERVER_URL ?? 'https://github.com';
  const runDir = (id: string): string => `${PREVIOUS_DIR}/${id}`;

  const runs: PreviousRuns = {
    complete,
    runUrls: runIds.map((id) => `${serverUrl}/${repo}/actions/runs/${id}`),
    costUsd: downloaded.reduce((sum, id) => {
      const file = `${runDir(id)}/claude-run.json`;
      const cost = existsSync(file)
        ? readJsonFile<Record<string, number>>(file).total_cost_usd
        : undefined;
      return sum + (cost ?? 0);
    }, 0),
    bypassed: [
      ...new Set(
        downloaded.flatMap((id) => readLines(`${runDir(id)}/bypassed.txt`)),
      ),
    ],
  };
  writeFileSync(`${PREVIOUS_DIR}/previous.json`, JSON.stringify(runs, null, 2));
  writeFileSync(
    `${PREVIOUS_DIR}/targets.txt`,
    [
      ...new Set(
        downloaded.flatMap((id) => readLines(`${runDir(id)}/targets.txt`)),
      ),
    ].join('\n'),
  );
  if (!complete) {
    console.log(
      `Earlier runs: ${runIds.length} named, ${downloaded.length} downloaded; the description will be appended to.`,
    );
    return;
  }
  const first = runIds[0];
  const last = runIds[runIds.length - 1];
  if (first === undefined || last === undefined) {
    throw new Error('No earlier autofix run to continue from.');
  }
  writeFileSync(
    `${DIR}/last-body.md`,
    readTextIfExists(`${runDir(last)}/pr-body.md`),
  );
  writeFileSync(
    `${DIR}/previous-report.md`,
    readTextIfExists(`${runDir(last)}/agent-report.md`),
  );
  writeFileSync(
    `${DIR}/audit-initial.json`,
    readTextIfExists(`${runDir(first)}/audit-before.json`),
  );
  console.log(`Earlier runs: ${runIds.join(', ')}.`);
}

function gate(): void {
  const status = execFileSync('git', ['status', '--porcelain=v1', '-uall'], {
    encoding: 'utf8',
  });
  const { allowed, leftovers, forbidden } = classifyPaths(
    parsePorcelain(status),
  );

  for (const file of leftovers) {
    rmSync(file);
  }
  if (forbidden.length > 0) {
    console.error(
      `The agent changed paths that are not allowed:\n${forbidden.join('\n')}`,
    );
    process.exitCode = 1;
    return;
  }
  if (allowed.length === 0) {
    console.error('The agent changed nothing.');
    process.exitCode = EXIT_NO_CHANGES;
    return;
  }
  console.log(`Allowed changes:\n${allowed.join('\n')}`);
}

function body(): void {
  const readJson = <Value,>(file: string): Value | undefined =>
    existsSync(file) ? readJsonFile<Value>(file) : undefined;

  const { total_cost_usd: cost } =
    readJson<Record<string, number>>(`${DIR}/claude-run.json`) ?? {};
  const bypassed = readTextIfExists(`${DIR}/bypassed.txt`)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const runUrl = argValue('--run-url') ?? '';
  const earlier = readJson<PreviousRuns>(`${PREVIOUS_DIR}/previous.json`);
  const rolled = earlier?.complete === true;
  const report = readTextIfExists(`${DIR}/agent-report.md`);
  // The first run's audit is the state of main, so the description counts from there.
  const initialAudit = rolled
    ? readJson<unknown[]>(`${DIR}/audit-initial.json`)
    : undefined;

  // A scoped run counts "after" over the same advisories as "before". A rolled description counts from
  // the first run's whole audit, so it is not scoped.
  const scope = rolled ? undefined : readJson<string[]>(SCOPE_FILE);
  const auditAfter = readJson<{ url: string }[]>(`${DIR}/audit-after.json`);
  const advisoriesAfter = scope
    ? auditAfter?.filter(({ url }) => scope.includes(url))
    : auditAfter;

  const input = {
    runUrl,
    closes: readTextIfExists(`${DIR}/closes.md`),
    report,
    advisoriesBefore:
      (initialAudit ?? readJson<unknown[]>(`${DIR}/audit-before.json`))
        ?.length ?? 0,
    advisoriesAfter: advisoriesAfter?.length ?? 0,
    necessityLines: readTextIfExists(`${DIR}/necessity.md`)
      .split('\n')
      .filter(Boolean),
    churnLines: readTextIfExists(`${DIR}/churn.md`).split('\n').filter(Boolean),
    deadPinLines: readTextIfExists(`${DIR}/dead-pins.md`)
      .split('\n')
      .filter(Boolean),
    ageGateBypassed: [...new Set([...(earlier?.bypassed ?? []), ...bypassed])],
    costUsd: cost,
  };
  // This run alone, for appending when the whole description cannot be replaced.
  writeFileSync(
    `${DIR}/pr-section.md`,
    buildPrSection({ ...input, ageGateBypassed: [...new Set(bypassed)] }),
  );

  const missing = rolled
    ? missingEarlierItems(readTextIfExists(`${DIR}/previous-report.md`), report)
    : [];
  const text = buildPrBody(
    rolled && earlier
      ? {
          ...input,
          runUrls: [...earlier.runUrls, runUrl],
          costUsd:
            cost === undefined && earlier.costUsd === 0
              ? undefined
              : earlier.costUsd + (cost ?? 0),
        }
      : input,
  );
  writeFileSync(`${DIR}/pr-body.md`, fitBody(text));
  writeFileSync(
    `${DIR}/rolled.json`,
    JSON.stringify({ whole: rolled && missing.length === 0, missing }),
  );
  if (missing.length > 0) {
    console.log(
      `::warning::The merged report dropped earlier items: ${missing.join(', ')}.`,
    );
  }
  console.log(
    `Wrote ${DIR}/pr-body.md (${text.length} characters) and pr-section.md.`,
  );
}

const command = process.argv[2];
if (command === 'select') {
  await select();
} else if (command === 'previous') {
  await previous();
} else if (command === 'gate') {
  gate();
} else if (command === 'body') {
  body();
} else {
  throw new Error(
    'Usage: audit-autofix.mts <select|previous|gate|body> [options]',
  );
}
