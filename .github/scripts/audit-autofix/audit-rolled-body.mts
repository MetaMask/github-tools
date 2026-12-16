// Writes <dir>/pr-body-rolled.md for a rolling autofix run: the whole new description when nobody
// edited the PR body since the last run, otherwise the current body plus this run's section.
//   node .github/scripts/audit-autofix/audit-rolled-body.mts --current <file> [--dir .tmp/audit-autofix]
// Runs in the trusted publish job, so it imports nothing that needs an install.
import { existsSync, writeFileSync } from 'node:fs';

import { argValue, readTextIfExists, requiredArg } from '../shared/cli.mts';
import {
  appendSection,
  sameBody,
  withoutPublishedSection,
} from './lib/audit-autofix.mts';

const dir = argValue('--dir') ?? '.tmp/audit-autofix';

const current = readTextIfExists(requiredArg('--current'));
const { whole } = existsSync(`${dir}/rolled.json`)
  ? (JSON.parse(readTextIfExists(`${dir}/rolled.json`)) as { whole: boolean })
  : { whole: false };
// The publish job appended its own section after each run; those are not edits, and a new append replaces them.
const bare = withoutPublishedSection(current);
const unedited = sameBody(bare, readTextIfExists(`${dir}/last-body.md`));
const useWhole = whole && unedited;
// After an append the body no longer equals `pr-body.md`, so later runs keep appending: that protects the edit.
const text = useWhole
  ? readTextIfExists(`${dir}/pr-body.md`)
  : appendSection(bare, readTextIfExists(`${dir}/pr-section.md`));
writeFileSync(`${dir}/pr-body-rolled.md`, text);
console.log(
  useWhole
    ? 'Replacing the description with one covering every round.'
    : `::warning::Appending this run to the description (${whole ? 'it was edited' : 'earlier rounds could not be merged'}).`,
);
