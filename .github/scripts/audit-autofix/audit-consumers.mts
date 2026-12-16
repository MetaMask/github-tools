// Writes `.tmp/audit-autofix/consumers.md`: for every vulnerable package in the audit, each parent
// that lets it resolve to an affected version, with the cheapest fix on that parent's own release
// line, the unaffected release lines of the vulnerable package, and the age-gate state of each fix.
// The agent works from this table instead of querying the registry by hand.
//
// Usage: node .github/scripts/audit-autofix/audit-consumers.mts [--audit file] [--out file]
import { readFileSync, writeFileSync } from 'node:fs';
import semver from 'semver';

import { argValue } from '../shared/cli.mts';
import { ageGateMinutes } from './lib/age-check.mts';
import type { ParsedAdvisory } from './lib/audit-advisories.mts';
import {
  findBlockers,
  findConsumers,
  isVulnerable,
  newestSafeInRange,
  parentFixes,
  renderConsumerReport,
  safeLines,
  sameLine,
} from './lib/audit-consumers.mts';
import type {
  ConsumerRow,
  ConsumerSection,
  PackageInfo,
} from './lib/audit-consumers.mts';
import { parseLockfile } from './lib/lockfile-churn.mts';

const WORKSPACE_VERSION = '0.0.0-use.local';
const CONCURRENCY = 4;

const auditFile = argValue('--audit') ?? '.tmp/audit-autofix/audit-before.json';
const outFile = argValue('--out') ?? '.tmp/audit-autofix/consumers.md';

// Understands `3d`, `12h` and a bare number of minutes; no gate means none of the fixes is gated.
const gateMinutes = ageGateMinutes(readFileSync('.yarnrc.yml', 'utf8')) ?? 0;
const clock = { now: Date.now(), gateHours: gateMinutes / 60 };

const advisories = JSON.parse(
  readFileSync(auditFile, 'utf8'),
) as ParsedAdvisory[];
const entries = parseLockfile(readFileSync('yarn.lock', 'utf8'));

const vulnerableByPackage = new Map<string, string[]>();
for (const advisory of advisories) {
  const ranges = vulnerableByPackage.get(advisory.moduleName) ?? [];
  ranges.push(advisory.vulnerableVersions);
  vulnerableByPackage.set(advisory.moduleName, ranges);
}
const watched = [...vulnerableByPackage.keys()];

const cache = new Map<string, Promise<PackageInfo | undefined>>();

// Only the ranges for the watched packages are kept, so large packuments stay small in memory.
async function loadPackage(name: string): Promise<PackageInfo | undefined> {
  try {
    const response = await fetch(
      `https://registry.npmjs.org/${name.replace('/', '%2F')}`,
      { signal: AbortSignal.timeout(120_000) },
    );
    if (!response.ok) {
      return undefined;
    }
    const registryDoc = (await response.json()) as {
      time?: Record<string, string>;
      versions?: Record<
        string,
        {
          dependencies?: Record<string, string>;
          optionalDependencies?: Record<string, string>;
        }
      >;
    };
    const versions = Object.entries(registryDoc.versions ?? {})
      .filter(
        ([version]) =>
          semver.valid(version) && semver.prerelease(version) === null,
      )
      .map(([version, manifest]) => {
        const all = {
          ...manifest.dependencies,
          ...manifest.optionalDependencies,
        };
        return {
          version,
          publishedAt: Date.parse(registryDoc.time?.[version] ?? ''),
          ranges: Object.fromEntries(
            watched.flatMap((watchedName): [string, string][] => {
              const range = all[watchedName];
              return range === undefined ? [] : [[watchedName, range]];
            }),
          ),
        };
      })
      .filter(({ publishedAt }) => !Number.isNaN(publishedAt))
      .sort((a, b) => semver.compare(a.version, b.version));
    return { versions };
  } catch {
    return undefined;
  }
}

async function packageInfo(name: string): Promise<PackageInfo | undefined> {
  let info = cache.get(name);
  if (!info) {
    info = loadPackage(name);
    cache.set(name, info);
  }
  return await info;
}

async function mapLimited<Item, Result>(
  items: Item[],
  work: (item: Item) => Promise<Result>,
): Promise<Result[]> {
  const results = new Array<Result>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < items.length) {
        const index = next;
        next += 1;
        results[index] = await work(items[index] as Item);
      }
    }),
  );
  return results;
}

const sections: ConsumerSection[] = [];
for (const pkg of watched) {
  const vulnerable = vulnerableByPackage.get(pkg) as string[];
  const pkgInfo = await packageInfo(pkg);
  const consumers = findConsumers(entries, pkg, vulnerable);

  const rows = await mapLimited(consumers, async (consumer) => {
    const row: ConsumerRow = { consumer, fixes: {}, blockers: [] };
    if (!pkgInfo || consumer.parentVersion === WORKSPACE_VERSION) {
      // A workspace parent is this repo's own package.json: bump or pin it there.
      row.unavailable = !pkgInfo;
      return row;
    }
    const parentInfo = await packageInfo(consumer.parent);
    if (!parentInfo) {
      row.unavailable = true;
      return row;
    }
    row.inRange = newestSafeInRange(consumer.range, pkgInfo, vulnerable, clock);
    row.fixes = parentFixes(
      parentInfo,
      consumer,
      pkg,
      pkgInfo,
      vulnerable,
      clock,
    );
    const target = row.fixes.sameLine ?? row.fixes.anyLine;
    if (target) {
      row.blockers = findBlockers(entries, consumer.parent, target.version);
    }
    return row;
  });

  // The lines installed today plus the three newest: the others only add noise.
  const installed = entries
    .filter((entry) => entry.name === pkg)
    .map((entry) => entry.version)
    .filter((version) => semver.valid(version));
  const lines = pkgInfo ? safeLines(pkgInfo, vulnerable, clock) : [];
  const installedSafe = [...new Set(installed)]
    .filter((version) => !isVulnerable(version, vulnerable))
    .sort(semver.compare);
  sections.push({
    pkg,
    vulnerable,
    installedSafe,
    safeLines: lines.filter(
      (fix, index) =>
        index >= lines.length - 3 ||
        installed.some((version) => sameLine(version, fix.version)),
    ),
    rows,
  });
}

writeFileSync(outFile, renderConsumerReport(sections, clock.gateHours));
console.log(
  `Wrote ${outFile}: ${sections.length} packages, ${sections.reduce((total, { rows }) => total + rows.length, 0)} consumers.`,
);
