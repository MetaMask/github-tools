import semver from 'semver';

import type { LockEntry } from './lockfile-churn.mts';
import { parseResolutionKey } from './resolutions-lint.mts';

export type AddedResolution = {
  key: string;
  value: string;
  packageName: string;
};

export type Trial = {
  /** Advisories for the package that came back when the resolution was removed. */
  advisories: string[];
  /** Versions of the package in the lockfile after re-resolving without it. */
  resolvedVersions: string[];
};

export type ParentVersion = {
  version: string;
  /** Range this parent version declares for the package. */
  range: string | undefined;
};

// Resolutions the branch added or repointed. Patch entries are not
// pins, so they are left out.
export function addedResolutions(
  base: Record<string, string>,
  head: Record<string, string>,
): AddedResolution[] {
  return Object.entries(head)
    .filter(
      ([key, value]) => base[key] !== value && !value.startsWith('patch:'),
    )
    .map(([key, value]) => ({
      key,
      value,
      packageName: parseResolutionKey(key).packageName,
    }));
}

// Range with the `npm:` protocol (and an alias name, `npm:name@^1.0.0`) removed, so it
// can be compared with a semver range. Undefined for a range that is not semver, such as
// a git URL or `workspace:*`.
export function plainRange(range: string): string | undefined {
  const stripped = range.replace(/^npm:(?:@?[^@]+@)?/u, '');
  return semver.validRange(stripped) === null ? undefined : stripped;
}

// Who a resolution key applies to: `owner` is the package name of the direct parent in
// `parent@range/child@range` (none for a plain key or a `**` prefix), `range` is the
// child's own range. A key this cannot read gives neither, so no parent is skipped.
export function describeResolutionKey(key: string): {
  owner: string | undefined;
  range: string | undefined;
} {
  const ident = /^(@[^/@]+\/[^/@]+|[^/@]+)(?:@([^/]+))?$/u;
  const segments: string[] = [];
  let rest = key.replace(/^\*\*\//u, '');
  while (rest) {
    const match = /^(@[^/@]+\/[^/@]+|[^/@]+)(?:@[^/]+)?(?:\/|$)/u.exec(rest);
    if (!match) {
      return { owner: undefined, range: undefined };
    }
    segments.push(match[0].replace(/\/$/u, ''));
    rest = rest.slice(match[0].length);
  }
  const child = ident.exec(segments.at(-1) ?? '');
  const parent = segments.length > 1 ? ident.exec(segments.at(-2) ?? '') : null;
  return {
    owner: parent?.[1],
    range: child?.[2] === undefined ? undefined : plainRange(child[2]),
  };
}

export function withoutResolution(
  resolutions: Record<string, string>,
  key: string,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(resolutions).filter(([name]) => name !== key),
  );
}

// `package GHSA-id` for every advisory in `yarn npm audit --json` output (one object per line).
function advisoryLabels(ndjson: string): string[] {
  const labels: string[] = [];
  for (const line of ndjson.split(/\r?\n/u)) {
    if (!line.trim()) {
      continue;
    }
    const { value, children } = JSON.parse(line) as {
      value: string;
      children?: Record<string, string>;
    };
    const { URL: url, Issue: issue } = children ?? {};
    labels.push(`${value} ${url?.split('/').at(-1) ?? issue ?? 'unknown'}`);
  }
  return labels;
}

// Advisories in `trial` that `baseline` does not have. A resolution can fix an
// advisory in a different package than the one it pins, so every package counts.
export function returnedAdvisories(trial: string, baseline: string): string[] {
  const known = new Set(advisoryLabels(baseline));
  return advisoryLabels(trial).filter((label) => !known.has(label));
}

// Packages in the lockfile that depend on `packageName`, with the range they ask for.
export function parentsOf(
  entries: LockEntry[],
  packageName: string,
): { name: string; version: string; range: string }[] {
  const parents: { name: string; version: string; range: string }[] = [];
  for (const { descriptors, version, dependencies } of entries) {
    const range = dependencies[packageName];
    if (range !== undefined) {
      const descriptor = descriptors[0] ?? '';
      const name = /^(@?[^@]+)@/u.exec(descriptor)?.[1] ?? descriptor;
      parents.push({ name, version, range });
    }
  }
  return parents;
}

// Lowest parent version above `current` whose declared range accepts
// `fixedVersion`, so a plain upgrade of the parent would make the resolution
// unnecessary.
export function findParentUpgrade({
  versions,
  current,
  fixedVersion,
}: {
  versions: ParentVersion[];
  current: string;
  fixedVersion: string;
}): string | undefined {
  return versions
    .filter(({ version, range }) => {
      // A parent can declare a git URL, an alias or `workspace:`; only semver ranges can be compared.
      const declared = range === undefined ? undefined : plainRange(range);
      return (
        semver.valid(version) !== null &&
        semver.prerelease(version) === null &&
        semver.gt(version, current) &&
        declared !== undefined &&
        (semver.satisfies(fixedVersion, declared) ||
          // A range that starts at or above the pinned version also avoids the vulnerable one.
          semver.gte(semver.minVersion(declared) ?? '0.0.0', fixedVersion))
      );
    })
    .map(({ version }) => version)
    .sort(semver.compare)[0];
}

// One line of evidence for the PR body.
export function formatEvidence({
  resolution,
  trial,
  parentUpgrades,
}: {
  resolution: AddedResolution;
  trial: Trial;
  parentUpgrades: string[];
}): string {
  const head = `- \`${resolution.key}\` -> \`${resolution.value}\`:`;
  if (trial.advisories.length === 0) {
    return `${head} not needed, without it ${resolution.packageName} resolves to ${trial.resolvedVersions.join(', ') || 'nothing'} and no advisory returns.`;
  }
  const returned = `needed, without it ${trial.advisories.length} advisory(ies) return (${trial.advisories.join(', ')})`;
  return parentUpgrades.length === 0
    ? `${head} ${returned}; no parent upgrade found that avoids it.`
    : `${head} ${returned}; avoidable by upgrading ${parentUpgrades.join(', ')}.`;
}
