// Checks the lockfile versions a patch adds against npm's publish times and writes the result as
// PR description lines, so the age gate is verified by the trusted job instead of by the agent.
//   node .github/scripts/audit-autofix/audit-age-check.mts --out <file>
// Run it where `git diff HEAD -- yarn.lock` shows the patch. Never fatal: a failed lookup is
// listed as unknown. Imports nothing that needs an install.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { argValue, requiredArg } from '../shared/cli.mts';
import {
  addedVersions,
  ageEvidence,
  ageGateMinutes,
  judgeAges,
} from './lib/age-check.mts';
import type { AgeFinding, PackageVersion } from './lib/age-check.mts';
import { parsePreapproved } from './lib/age-gate.mts';
import { lockfileDiff } from './lib/repository.mts';

const REGISTRY = argValue('--registry') ?? 'https://registry.npmjs.org';
const CONCURRENCY = 6;

async function ageOf({ name, version }: PackageVersion): Promise<AgeFinding> {
  try {
    const response = await fetch(`${REGISTRY}/${name.replace('/', '%2F')}`, {
      signal: AbortSignal.timeout(30_000),
    });
    const { time } = (await response.json()) as {
      time?: Record<string, string>;
    };
    const published = time?.[version];
    return {
      name,
      version,
      ageMinutes: published
        ? Math.floor((Date.now() - Date.parse(published)) / 60_000)
        : undefined,
    };
  } catch {
    return { name, version, ageMinutes: undefined };
  }
}

const out = requiredArg('--out');
mkdirSync(dirname(out), { recursive: true });
const yarnrc = readFileSync('.yarnrc.yml', 'utf8');
const gate = ageGateMinutes(yarnrc);
const versions = addedVersions(lockfileDiff());

if (gate === undefined) {
  console.log('::warning::npmMinimalAgeGate is not set; nothing to check.');
  writeFileSync(out, '');
} else {
  const findings: AgeFinding[] = [];
  for (let at = 0; at < versions.length; at += CONCURRENCY) {
    findings.push(
      ...(await Promise.all(versions.slice(at, at + CONCURRENCY).map(ageOf))),
    );
  }
  const verdict = judgeAges(findings, gate, parsePreapproved(yarnrc));
  const lines = ageEvidence(gate, versions.length, verdict);
  console.log(lines.join('\n'));
  for (const { name, version } of verdict.young) {
    console.log(`::warning::${name}@${version} is younger than the age gate.`);
  }
  writeFileSync(out, `${lines.join('\n')}\n`);
}
