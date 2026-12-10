// For every resolution the branch added: removes it, re-resolves, re-audits, and when the
// advisory returns looks for a parent upgrade that would make the resolution unnecessary.
// Prints one line of evidence per resolution (for the PR body). Package.json and yarn.lock
// are restored after every trial. Each trial costs one lockfile update plus one audit.
//
// Usage: yarn tsx .github/scripts/audit-autofix/resolution-necessity.mts --base <package.json> [--head package.json] [--out <file>]
import { readFileSync, writeFileSync } from 'node:fs';
import semver from 'semver';

import { argValue } from '../shared/cli.mts';
import { parseLockfile } from './lib/lockfile-churn.mts';
import {
  addedResolutions,
  describeResolutionKey,
  returnedAdvisories,
  findParentUpgrade,
  formatEvidence,
  parentsOf,
  plainRange,
  withoutResolution,
} from './lib/resolution-necessity.mts';
import type {
  AddedResolution,
  ParentVersion,
  Trial,
} from './lib/resolution-necessity.mts';
import { updateLockfile, writePackageJson, yarn } from './lib/yarn-cli.mts';

const NEWEST_PARENT_VERSIONS = 10;
function npmInfo<Value>(spec: string, field: string): Value | undefined {
  const output = yarn(['npm', 'info', spec, '--json', '--fields', field], true);
  try {
    return (JSON.parse(output) as Record<string, Value>)[field];
  } catch {
    return undefined;
  }
}

function runTrial(
  resolution: AddedResolution,
  headPackage: Record<string, unknown> & {
    resolutions: Record<string, string>;
  },
  baselineAudit: string,
): { trial: Trial; lockText: string } {
  const trialPackage = {
    ...headPackage,
    resolutions: withoutResolution(headPackage.resolutions, resolution.key),
  };
  writePackageJson(trialPackage);
  updateLockfile();
  const audit = yarn(['npm', 'audit', '--recursive', '--json'], true);
  const lockText = readFileSync('yarn.lock', 'utf8');

  return {
    trial: {
      advisories: returnedAdvisories(audit, baselineAudit),
      resolvedVersions: parseLockfile(lockText)
        .filter(({ name }) => name === resolution.packageName)
        .map(({ version }) => version),
    },
    lockText,
  };
}

function parentUpgrades(
  resolution: AddedResolution,
  trialLock: string,
  fixedVersion: string | undefined,
): string[] {
  if (!fixedVersion) {
    return [];
  }
  const { owner, range: wantedRange } = describeResolutionKey(resolution.key);

  const upgrades: string[] = [];
  for (const parent of parentsOf(
    parseLockfile(trialLock),
    resolution.packageName,
  )) {
    if (
      (owner && parent.name !== owner) ||
      (wantedRange && plainRange(parent.range) !== wantedRange)
    ) {
      continue;
    }
    const all = npmInfo<string[]>(parent.name, 'versions') ?? [];
    const candidates = all
      .filter(
        (version) =>
          semver.valid(version) && semver.gt(version, parent.version),
      )
      .slice(-NEWEST_PARENT_VERSIONS);
    const versions: ParentVersion[] = candidates.map((version) => ({
      version,
      range: npmInfo<Record<string, string>>(
        `${parent.name}@${version}`,
        'dependencies',
      )?.[resolution.packageName],
    }));
    const target = findParentUpgrade({
      versions,
      current: parent.version,
      fixedVersion,
    });
    if (target) {
      upgrades.push(`${parent.name} ${parent.version} -> ${target}`);
    }
  }
  return upgrades;
}

type PackageWithResolutions = Record<string, unknown> & {
  resolutions: Record<string, string>;
};

function main(): void {
  const readPackage = (file: string): PackageWithResolutions =>
    JSON.parse(readFileSync(file, 'utf8')) as PackageWithResolutions;
  const base = readPackage(argValue('--base') ?? '');
  const headFile = argValue('--head') ?? 'package.json';
  const head = readPackage(headFile);

  const originalPackage = readFileSync('package.json', 'utf8');
  const originalLock = readFileSync('yarn.lock', 'utf8');
  const headVersions = parseLockfile(originalLock);

  const baselineAudit = yarn(['npm', 'audit', '--recursive', '--json'], true);
  const lines: string[] = [];
  try {
    for (const resolution of addedResolutions(
      base.resolutions,
      head.resolutions,
    )) {
      const { trial, lockText } = runTrial(resolution, head, baselineAudit);
      const fixedVersion = semver.maxSatisfying(
        headVersions
          .filter(({ name }) => name === resolution.packageName)
          .map(({ version }) => version),
        plainRange(resolution.value) ?? resolution.value,
      );
      const upgrades =
        trial.advisories.length > 0
          ? parentUpgrades(resolution, lockText, fixedVersion ?? undefined)
          : [];
      const line = formatEvidence({
        resolution,
        trial,
        parentUpgrades: upgrades,
      });
      console.log(line);
      lines.push(line);

      writeFileSync('package.json', originalPackage);
      writeFileSync('yarn.lock', originalLock);
    }
  } finally {
    writeFileSync('package.json', originalPackage);
    writeFileSync('yarn.lock', originalLock);
  }

  const out = argValue('--out');
  if (out) {
    writeFileSync(out, `${lines.join('\n')}\n`);
  }
}

main();
