// Makes a PR description from the agent job safe to publish, in place: every line that would close
// an issue is dropped unless it closes an open audit bot issue of this repository, and the lines
// the trusted job worked out itself are appended.
//   node .github/scripts/audit-autofix/audit-body-guard.mts --body <file> [--append <file>]
// Needs GH_TOKEN. Imports nothing that needs an install.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { argValue, requiredArg } from '../shared/cli.mts';
import {
  PUBLISHED_HEADING,
  fitBody,
  stripClosingKeywords,
} from './lib/audit-autofix.mts';
import { openAuditIssueNumbers } from './lib/audit-issues.mts';
import { issuesRepo } from './lib/repository.mts';

const bodyFile = requiredArg('--body');
const repo = issuesRepo();
const botIssues = openAuditIssueNumbers(repo);

const original = readFileSync(bodyFile, 'utf8');
let text = stripClosingKeywords(original, (issue) => botIssues.has(issue));
if (text !== original) {
  console.log(
    '::warning::Dropped description lines that would close an issue other than an open audit bot issue.',
  );
}

const appendFile = argValue('--append');
const trusted =
  appendFile && existsSync(appendFile)
    ? readFileSync(appendFile, 'utf8').trim()
    : '';
if (trusted) {
  text = `${text.trimEnd()}\n\n${PUBLISHED_HEADING}\n\n${trusted}\n`;
}
writeFileSync(bodyFile, fitBody(text));
