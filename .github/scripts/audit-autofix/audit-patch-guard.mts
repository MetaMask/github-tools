// Fails when the changes in the working tree (staged or not, against HEAD) are not an acceptable
// audit patch: paths outside the allowed set, a symlink, a package.json or yarn.lock that adds a
// non-registry source, a new package allowed to run scripts, or a patch file that is not a Git diff.
//   node .github/scripts/audit-autofix/audit-patch-guard.mts
// Runs in the trusted jobs that hold a push token, so it imports nothing that needs an install.
import { existsSync, lstatSync, readFileSync } from 'node:fs';

import { git } from '../shared/cli.mts';
import { classifyPaths, parsePorcelain } from './lib/audit-autofix.mts';
import {
  checkLockfileDiff,
  checkPackageJson,
  patchFileError,
} from './lib/patch-guard.mts';
import type { PackageJson } from './lib/patch-guard.mts';
import { lockfileDiff } from './lib/repository.mts';

const { allowed, forbidden } = classifyPaths(
  parsePorcelain(git('status', '--porcelain=v1', '-uall')),
);
const errors: string[] = forbidden.map(
  (path) => `${path} is outside the paths an audit fix may change`,
);

for (const path of allowed) {
  if (existsSync(path) && !lstatSync(path).isFile()) {
    errors.push(`${path} is not a regular file`);
  }
}

const patches = allowed.filter((path) => path.startsWith('.yarn/patches/'));
for (const path of patches) {
  if (existsSync(path)) {
    const why = patchFileError(readFileSync(path, 'utf8'));
    if (why) {
      errors.push(`${path} ${why}`);
    }
  }
}

const patchExists = (file: string): boolean =>
  existsSync(`.yarn/patches/${file}`);
if (allowed.includes('package.json')) {
  errors.push(
    ...checkPackageJson(
      JSON.parse(git('show', 'HEAD:package.json')) as PackageJson,
      JSON.parse(readFileSync('package.json', 'utf8')) as PackageJson,
      patchExists,
    ),
  );
}
if (allowed.includes('yarn.lock')) {
  errors.push(...checkLockfileDiff(lockfileDiff(), patchExists));
}

if (patches.length > 0) {
  console.log(
    `::notice::Patch files changed (their content is for a human to review): ${patches.join(', ')}`,
  );
}
for (const error of errors) {
  console.log(`::error::${error}`);
}
if (errors.length > 0) {
  process.exitCode = 1;
} else {
  console.log(`The patch is acceptable (${allowed.length} files).`);
}
