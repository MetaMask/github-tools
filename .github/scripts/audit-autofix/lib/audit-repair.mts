import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Short stable id of a signature; the full text lists every failed job and is too long for a commit.
export const hashSignature = (signature: string): string =>
  createHash('sha256').update(signature).digest('hex').slice(0, 16);

export type FailedJob = {
  name: string;
  failedSteps: string[];
  id?: number | undefined;
  /** Whole job log; only fetched for jobs whose class depends on it (the failure text sits before the cleanup lines). */
  log?: string | undefined;
};

export type FailureKind =
  | 'cascade'
  | 'allow-scripts'
  | 'dedupe'
  | 'lavamoat-policy'
  | 'depcheck'
  | 'lint'
  | 'lint-heap'
  | 'e2e'
  | 'unit-test'
  | 'build'
  | 'unknown';

/** Repairs a script can apply without an LLM, in the order they must run. */
export type DeterministicRepair =
  | 'allow-scripts'
  | 'dedupe'
  | 'lavamoat-policy';

const DETERMINISTIC_ORDER: DeterministicRepair[] = [
  'allow-scripts',
  'dedupe',
  'lavamoat-policy',
];

type Rule = { kind: FailureKind; job?: RegExp; step?: RegExp; log?: RegExp };

/** Jobs whose class depends on the log, so the caller fetches it for them. */
export const LOG_CLASSIFIED_JOB = /^Test lint\b/iu;

/** The setup action's install step; its log tells a stale allowScripts entry from a real install failure. */
export const SETUP_STEP = /^Checkout and setup environment$/iu;

// The health checks' last step prints `git diff` when an earlier step rewrote a tracked file; the diff names the file.
const HEALTH_JOB = /Repository health checks$/iu;
const WORKING_TREE_STEP = /^Check working tree$/iu;

// An allowScripts entry is the only `package.json` line whose key holds a `#version`.
const ALLOW_SCRIPTS_DIFF =
  /diff --git a\/package\.json[\s\S]*?^\S+ [-+]\s+"[^"\n]+#[^"\n]+": (?:true|false),?\s*$/mu;

// First match wins, so the narrow step rules come before the broad job rules.
const DEFAULT_RULES: Rule[] = [
  { kind: 'cascade', job: /\bCI status gate\b|^all-jobs-pass$/iu },
  // Needs a token exchange that a branch or fork run may lack; no dependency change causes it.
  { kind: 'cascade', job: /^Publish prerelease\b/iu },
  // Stays red while an advisory the autofix cannot fix remains (a major jump); the repair loop cannot change that.
  {
    kind: 'cascade',
    job: HEALTH_JOB,
    step: /^Audit --/iu,
  },
  // `yarn --immutable` itself fails when a package has no allowScripts entry, so every job dies in setup.
  {
    kind: 'allow-scripts',
    step: SETUP_STEP,
    log: /dependencies without configuration/iu,
  },
  {
    kind: 'allow-scripts',
    job: HEALTH_JOB,
    step: WORKING_TREE_STEP,
    log: ALLOW_SCRIPTS_DIFF,
  },
  {
    kind: 'dedupe',
    job: HEALTH_JOB,
    step: WORKING_TREE_STEP,
    log: /diff --git a\/yarn\.lock /u,
  },
  { kind: 'dedupe', step: /Detect yarn lock deduplications/iu },
  { kind: 'allow-scripts', step: /allow-scripts/iu },
  {
    kind: 'lavamoat-policy',
    job: /Validate LavaMoat .*policy/iu,
    step: /Check working tree/iu,
  },
  { kind: 'depcheck', step: /depcheck/iu },
  {
    kind: 'lint-heap',
    job: LOG_CLASSIFIED_JOB,
    log: /JavaScript heap out of memory|Reached heap limit/iu,
  },
  { kind: 'lint', job: LOG_CLASSIFIED_JOB },
  { kind: 'e2e', job: /\be2e\b/iu },
  { kind: 'unit-test', job: /\b(test-unit|unit|integration|jest)\b/iu },
  { kind: 'build', job: /\bbuild\b/iu },
];

const FAILURE_KINDS = new Set<string>([
  'cascade',
  'allow-scripts',
  'dedupe',
  'lavamoat-policy',
  'depcheck',
  'lint',
  'lint-heap',
  'e2e',
  'unit-test',
  'build',
  'unknown',
]);

// A JSON array of `{ kind, job?, step?, log? }`, each pattern a regular expression source matched
// case-insensitively. It replaces the default rules for repositories whose jobs are named differently.
export function parseRules(json: string): Rule[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) {
    throw new Error('The repair rules must be a JSON array.');
  }
  return parsed.map((entry: Record<string, unknown>) => {
    const kind = String(entry.kind);
    if (!FAILURE_KINDS.has(kind)) {
      throw new Error(`Unknown failure kind in the repair rules: ${kind}`);
    }
    const rule: Rule = { kind: kind as FailureKind };
    for (const field of ['job', 'step', 'log'] as const) {
      const source = entry[field];
      if (typeof source === 'string') {
        rule[field] = new RegExp(source, 'iu');
      }
    }
    return rule;
  });
}

const RULES: Rule[] = process.env.AUDIT_REPAIR_RULES_FILE
  ? parseRules(readFileSync(process.env.AUDIT_REPAIR_RULES_FILE, 'utf8'))
  : DEFAULT_RULES;

// Whether some rule that reads the log could match this failed job, so the planner needs the log.
export const needsLog = (job: FailedJob): boolean =>
  RULES.some(
    (rule) =>
      rule.log !== undefined &&
      (!rule.job || rule.job.test(job.name)) &&
      (!rule.step || job.failedSteps.some((step) => rule.step?.test(step))),
  );

export function classifyJob(job: FailedJob): FailureKind {
  for (const rule of RULES) {
    const jobMatches = !rule.job || rule.job.test(job.name);
    const stepMatches =
      !rule.step || job.failedSteps.some((step) => rule.step?.test(step));
    const logMatches = !rule.log || rule.log.test(job.log ?? '');
    if (jobMatches && stepMatches && logMatches) {
      return rule.kind;
    }
  }
  return 'unknown';
}

export type RepairPlan = {
  action: 'none' | 'repair' | 'retry' | 'llm' | 'needs-human';
  /** Deterministic repairs to apply this round, in order. */
  steps: DeterministicRepair[];
  /** Failures left for a later round. */
  deferred: FailureKind[];
  reason: string;
  /** Stable text for the failure set, to detect a round that changed nothing. */
  signature: string;
  signatureHash: string;
};

export type DecideInput = {
  failures: FailedJob[];
  /** Repair commits already pushed to the branch. */
  repairsSoFar: number;
  cap: number;
  /** Signature of the failure set that the previous repair round saw. */
  previousSignature?: string | undefined;
  /** Attempt number of the failing CI run; a failed second attempt is not a flake. */
  runAttempt: number;
};

const unique = <Item,>(items: Item[]): Item[] => [...new Set(items)];

export type RepairHistory = { repairs: number; previousSignature: string };

// A commit this workflow made: an autofix commit (also one from before it had a trailer) or a repair round.
function isBotCommit(message: string): boolean {
  return (
    /(^|\n)(Audit-Autofix|Repair-Round): /u.test(message) ||
    /^bump: (fix audit advisories|repair audit fix)/u.test(message)
  );
}

// Repair rounds on the branch, oldest commit first. Only rounds after the last autofix commit
// or the last commit by a person count: a rolling autofix run or a human push starts a new
// batch and resets the cap.
export function repairHistory(messages: string[]): RepairHistory {
  let batchStart = 0;
  messages.forEach((message, index) => {
    if (/(^|\n)Audit-Autofix: /u.test(message) || !isBotCommit(message)) {
      batchStart = index + 1;
    }
  });
  const rounds = messages
    .slice(batchStart)
    .filter((message) => /(^|\n)Repair-Round: /u.test(message));
  const last = rounds.at(-1);
  const signature = last?.match(/(^|\n)Repair-Signature: ([^\n]*)/u)?.[2];
  return { repairs: rounds.length, previousSignature: signature ?? '' };
}

// Chooses what the repair job does for one failed CI run. Dedupe and
// allow-scripts change `yarn.lock` or `package.json`, which stales the
// LavaMoat policy diff CI produced for the old tree, so the policy repair
// waits for the next CI run when either is present.
export function decideRepair({
  failures,
  repairsSoFar,
  cap,
  previousSignature,
  runAttempt,
}: DecideInput): RepairPlan {
  // One entry per failed step, so a job failing two checks reports both.
  const classified = failures
    .flatMap((job) =>
      (job.failedSteps.length > 0 ? job.failedSteps : ['']).map((step) => ({
        ...job,
        failedSteps: [step],
      })),
    )
    .map((job) => ({ job, kind: classifyJob(job) }))
    .filter(({ kind }) => kind !== 'cascade');
  const kinds = unique(classified.map(({ kind }) => kind));
  const signature = classified
    .map(({ job, kind }) => `${kind}:${job.name}:${job.failedSteps[0]}`)
    .sort()
    .join('|');
  const plan = (
    action: RepairPlan['action'],
    reason: string,
    steps: DeterministicRepair[] = [],
    deferred: FailureKind[] = [],
  ): RepairPlan => ({
    action,
    steps,
    deferred,
    reason,
    signature,
    signatureHash: hashSignature(signature),
  });

  if (kinds.length === 0) {
    return plan('none', 'No failure other than the status gate.');
  }
  if (repairsSoFar >= cap) {
    return plan('needs-human', `Repair cap of ${cap} reached.`);
  }
  if (
    previousSignature !== undefined &&
    (previousSignature === signature ||
      previousSignature === hashSignature(signature))
  ) {
    return plan('needs-human', 'The last repair did not change what fails.');
  }

  const deterministic = DETERMINISTIC_ORDER.filter((kind) =>
    kinds.includes(kind),
  );
  if (deterministic.length > 0) {
    const waitForTree =
      deterministic.includes('allow-scripts') ||
      deterministic.includes('dedupe');
    const steps = waitForTree
      ? deterministic.filter((kind) => kind !== 'lavamoat-policy')
      : deterministic;
    const deferred = kinds.filter(
      (kind) => !(steps as FailureKind[]).includes(kind),
    );
    return plan('repair', `Apply ${steps.join(', ')}.`, steps, deferred);
  }

  if (kinds.includes('unknown')) {
    return plan('needs-human', 'A failure matches no known class.');
  }
  if (kinds.every((kind) => kind === 'e2e' || kind === 'unit-test')) {
    return runAttempt < 2
      ? plan('retry', 'Only test jobs failed; rerun once to rule out a flake.')
      : plan('llm', 'Test jobs failed again on the second attempt.');
  }
  return plan('llm', `Needs a code repair: ${kinds.join(', ')}.`);
}
