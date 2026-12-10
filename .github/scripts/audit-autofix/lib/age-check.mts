// What the trusted job can prove about `npmMinimalAgeGate` without trusting the agent: the lockfile
// versions a patch adds, and how old npm says each of them is. Imports nothing that needs an install.
import { resolutionLines } from './patch-guard.mts';

export type PackageVersion = { name: string; version: string };

const UNIT_MINUTES: Record<string, number> = { m: 1, h: 60, d: 1440, w: 10080 };

// `npmMinimalAgeGate` in minutes: a bare number, or a number with m, h, d or w.
export function ageGateMinutes(yarnrc: string): number | undefined {
  const match = /^npmMinimalAgeGate:\s*(\d+)\s*([mhdw])?/mu.exec(yarnrc);
  return match
    ? Number(match[1]) * (UNIT_MINUTES[match[2] ?? 'm'] ?? 1)
    : undefined;
}

// Whether `name` matches an `npmPreapprovedPackages` entry (`*` matches any characters).
export function isPreapproved(name: string, patterns: string[]): boolean {
  return patterns.some((pattern) => {
    const source = pattern
      .replace(/[.+?^${}()|[\]\\]/gu, '\\$&')
      .replace(/\*/gu, '.*');
    return new RegExp(`^${source}$`, 'u').test(name);
  });
}

function resolutionVersion(resolution: string): PackageVersion | undefined {
  const plain = /^(@?[^@]+)@npm:([^"\s]+)$/u.exec(resolution);
  if (plain?.[1] && plain[2]) {
    return { name: plain[1], version: plain[2] };
  }
  const patched = /^(@?[^@]+)@patch:.*?@npm%3A([^#]+)#/u.exec(resolution);
  return patched?.[1] && patched[2]
    ? { name: patched[1], version: patched[2] }
    : undefined;
}

function resolutionsOf(lockDiff: string, sign: '+' | '-'): PackageVersion[] {
  return resolutionLines(lockDiff, sign)
    .map(resolutionVersion)
    .filter((entry): entry is PackageVersion => entry !== undefined);
}

// Registry versions a `yarn.lock` diff (`git diff -U0`) adds, unique, without the ones it only moves.
export function addedVersions(lockDiff: string): PackageVersion[] {
  const key = ({ name, version }: PackageVersion): string =>
    `${name}@${version}`;
  const removed = new Set(resolutionsOf(lockDiff, '-').map(key));
  const seen = new Set<string>();
  return resolutionsOf(lockDiff, '+').filter((entry) => {
    const id = key(entry);
    if (removed.has(id) || seen.has(id)) {
      return false;
    }
    seen.add(id);
    return true;
  });
}

export type AgeFinding = PackageVersion & {
  /** Minutes since npm published the version; undefined when it could not be read. */
  ageMinutes: number | undefined;
};

// The versions younger than the gate, and those whose age could not be read.
export function judgeAges(
  findings: AgeFinding[],
  gateMinutes: number,
  preapproved: string[],
): { young: AgeFinding[]; unknown: AgeFinding[] } {
  const open = findings.filter(({ name }) => !isPreapproved(name, preapproved));
  return {
    young: open.filter(
      ({ ageMinutes }) => ageMinutes !== undefined && ageMinutes < gateMinutes,
    ),
    unknown: open.filter(({ ageMinutes }) => ageMinutes === undefined),
  };
}

const describeAge = (minutes: number): string =>
  minutes >= 1440
    ? `${Math.floor(minutes / 1440)} days`
    : `${Math.floor(minutes / 60)} h`;

// The trusted evidence lines for the PR description.
export function ageEvidence(
  gateMinutes: number,
  checked: number,
  { young, unknown }: ReturnType<typeof judgeAges>,
): string[] {
  const label = (finding: AgeFinding): string =>
    `${finding.name}@${finding.version}${finding.ageMinutes === undefined ? '' : ` (${describeAge(finding.ageMinutes)} old)`}`;
  return [
    `- Checked by the publish job against npm publish times (\`npmMinimalAgeGate\` is ${describeAge(gateMinutes)}; ${checked} versions added by this run's lockfile change):`,
    young.length === 0
      ? '  - no version younger than the gate, apart from the pre-approved packages.'
      : `  - younger than the gate: ${young.map(label).join(', ')}.`,
    ...(unknown.length > 0
      ? [`  - age could not be read for: ${unknown.map(label).join(', ')}.`]
      : []),
  ];
}
