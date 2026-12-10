// The part of the advisory format that the audit autofix reads.
//
// The repository's own audit scripts (`yarn-audit-diff.mts` and friends) write
// these files. This copy must stay compatible with them: it reads
// `ParsedAdvisory` JSON and builds the same identity key.
import { readFileSync } from 'node:fs';

/** Where the audit workflow writes the advisories found on the current tree. */
export const AUDIT_CURRENT_FILE = '.tmp/audit-current.json';

export type YarnSeverity = 'info' | 'low' | 'moderate' | 'high' | 'critical';

export type ParsedAdvisory = {
  id: number | null;
  moduleName: string;
  title: string;
  url: string;
  vulnerableVersions: string;
  patchedVersions: string;
  originalSeverity: YarnSeverity;
  effectiveSeverity: YarnSeverity;
  isDevOnly: boolean;
  affectsProduction: boolean;
  matchedIssueRule: 'redos-dos-downgrade' | 'none';
  treeVersions: string[];
  dependents: string[];
};

const YARN_SEVERITIES: ReadonlySet<YarnSeverity> = new Set([
  'info',
  'low',
  'moderate',
  'high',
  'critical',
] as const);

/**
 * A stable key for an advisory: the package plus the GHSA id, else the URL,
 * else the numeric id, else the title.
 *
 * @param advisory - The identifying fields of the advisory.
 * @returns The key.
 */
export function advisoryIdentityKey(
  advisory: Pick<ParsedAdvisory, 'id' | 'moduleName' | 'title' | 'url'>,
): string {
  const moduleName = advisory.moduleName.trim();
  const ghsaId = advisory.url.match(/github\.com\/advisories\/(GHSA-[\w-]+)/iu);
  if (ghsaId?.[1]) {
    return `${moduleName}|ghsa:${ghsaId[1].toUpperCase()}`;
  }

  const normalizedUrl = advisory.url.trim().replace(/\/+$/u, '').toLowerCase();
  if (normalizedUrl) {
    return `${moduleName}|url:${normalizedUrl}`;
  }

  if (advisory.id !== null) {
    return `${moduleName}|id:${advisory.id}`;
  }

  return `${moduleName}|title:${advisory.title.trim().toLowerCase()}`;
}

/**
 * Check that a parsed JSON value has the fields that advisory diffing relies
 * on. Only those fields are checked so that files written by older script
 * versions stay readable.
 *
 * @param value - A value parsed from an advisories JSON file.
 * @returns Whether the value can be safely used as a ParsedAdvisory.
 */
export function isParsedAdvisory(value: unknown): value is ParsedAdvisory {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const advisory = value as Record<string, unknown>;
  return (
    (advisory.id === null || typeof advisory.id === 'number') &&
    typeof advisory.moduleName === 'string' &&
    typeof advisory.title === 'string' &&
    typeof advisory.url === 'string' &&
    typeof advisory.affectsProduction === 'boolean' &&
    typeof advisory.effectiveSeverity === 'string' &&
    YARN_SEVERITIES.has(advisory.effectiveSeverity as YarnSeverity)
  );
}

/**
 * Read a JSON array of ParsedAdvisory from disk.
 *
 * @param filePath - Path to the advisories JSON file.
 * @returns The advisories, or null if the file cannot be read, is not valid
 * JSON, is not an array, or contains an entry that is not a valid advisory.
 */
export function readAdvisories(filePath: string): ParsedAdvisory[] | null {
  let parsed: unknown;
  try {
    const text = readFileSync(filePath, 'utf8').trim();
    if (!text) {
      return [];
    }
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || !parsed.every(isParsedAdvisory)) {
    return null;
  }
  return parsed;
}
