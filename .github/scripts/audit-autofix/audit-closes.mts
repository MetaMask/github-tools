// Prints the `Closes:` lines for the open audit bot issues whose advisories are all gone.
//
// Usage: yarn tsx .github/scripts/audit-autofix/audit-closes.mts [--advisories <file>] [--issues <file>]
//   --advisories  ParsedAdvisory[] JSON from the audit run on the branch (default: AUDIT_CURRENT_FILE)
//   --issues      JSON array of { number, body } instead of fetching open issues from GitHub
import { readFileSync } from 'node:fs';

import { argValue, readJsonFile } from '../shared/cli.mts';
import { AUDIT_CURRENT_FILE, readAdvisories } from './lib/audit-advisories.mts';
import { computeCloses, formatClosesMarkdown } from './lib/audit-closes.mts';
import type { IssueInput } from './lib/audit-closes.mts';
import { fetchAuditIssues } from './lib/audit-issues.mts';
import { issuesRepo } from './lib/repository.mts';

function fetchOpenAuditIssues(): IssueInput[] {
  return fetchAuditIssues<IssueInput>(
    issuesRepo(),
    '{number, body: (.body // "")}',
  );
}

function main(): void {
  const advisoriesFile = argValue('--advisories') ?? AUDIT_CURRENT_FILE;
  const advisories = readAdvisories(advisoriesFile);
  // readAdvisories treats an empty file as "no advisories"; here that would close every issue.
  if (
    advisories === null ||
    readFileSync(advisoriesFile, 'utf8').trim() === ''
  ) {
    throw new Error(`Cannot read advisories from ${advisoriesFile}`);
  }

  const issuesFile = argValue('--issues');
  const issues = issuesFile
    ? readJsonFile<IssueInput[]>(issuesFile)
    : fetchOpenAuditIssues();

  console.log(formatClosesMarkdown(computeCloses(issues, advisories)));
}

main();
