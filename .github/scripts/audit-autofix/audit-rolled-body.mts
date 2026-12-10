// Writes <dir>/pr-body-rolled.md for a rolling autofix run: the whole new description when nobody
// edited the PR body since the last run, otherwise the current body plus this run's section.
//   node .github/scripts/audit-autofix/audit-rolled-body.mts --current <file> [--dir .tmp/audit-autofix]
// Runs in the trusted publish job, so it imports nothing that needs an install.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { argValue, requiredArg } from '../shared/cli.mts';
import { appendSection, sameBody } from './lib/audit-autofix.mts';

const dir = argValue('--dir') ?? '.tmp/audit-autofix';
const readText = (file: string): string =>
  existsSync(file) ? readFileSync(file, 'utf8') : '';

const current = readText(requiredArg('--current'));
const { whole } = existsSync(`${dir}/rolled.json`)
  ? (JSON.parse(readText(`${dir}/rolled.json`)) as { whole: boolean })
  : { whole: false };
const unedited = sameBody(current, readText(`${dir}/last-body.md`));
const useWhole = whole && unedited;
// After an append the body no longer equals `pr-body.md`, so later runs keep appending: that protects the edit.
const text = useWhole
  ? readText(`${dir}/pr-body.md`)
  : appendSection(current, readText(`${dir}/pr-section.md`));
writeFileSync(`${dir}/pr-body-rolled.md`, text);
console.log(
  useWhole
    ? 'Replacing the description with one covering every round.'
    : `::warning::Appending this run to the description (${whole ? 'it was edited' : 'earlier rounds could not be merged'}).`,
);
