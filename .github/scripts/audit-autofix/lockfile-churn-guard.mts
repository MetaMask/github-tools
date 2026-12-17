// Fails when a fix changed packages it did not target and that ship in the extension.
//
// Production packages that a targeted package depends on may move; they are listed
// (with major jumps and extra versions marked) for the PR body via --out.
//
// Usage: node .github/scripts/audit-autofix/lockfile-churn-guard.mts --before <yarn.lock> --after <yarn.lock> --targets a,b [--package-json <file>] [--out <file>]
import { readFileSync, writeFileSync } from 'node:fs';

import { argValue, requiredArg } from '../shared/cli.mts';
import {
  computeChurn,
  movedWithTargets,
  parseLockfile,
  riskyChanges,
  manifestDependencies,
} from './lib/lockfile-churn.mts';
import type { PackageChange, RootManifest } from './lib/lockfile-churn.mts';

const describe = ({
  name,
  before,
  after,
  targeted,
  production,
  majorJump,
  extraVersion,
}: PackageChange): string =>
  `- ${name}: ${before.join(', ') || '(none)'} -> ${after.join(', ') || '(none)'}` +
  `${targeted ? ' [targeted]' : ''}${production ? ' [production]' : ''}` +
  `${majorJump ? ' [major jump]' : ''}${extraVersion ? ' [extra version]' : ''}`;

function main(): void {
  const packageJson = JSON.parse(
    readFileSync(argValue('--package-json') ?? 'package.json', 'utf8'),
  ) as RootManifest;

  const changes = computeChurn({
    before: parseLockfile(readFileSync(requiredArg('--before'), 'utf8')),
    after: parseLockfile(readFileSync(requiredArg('--after'), 'utf8')),
    targets: new Set(requiredArg('--targets').split(',').filter(Boolean)),
    rootDependencies: manifestDependencies(packageJson),
  });
  const risky = riskyChanges(changes);
  const moved = movedWithTargets(changes);

  console.log(
    `${changes.length} packages changed, ${risky.length} untargeted in production.`,
  );
  console.log(changes.map(describe).join('\n'));

  const outFile = argValue('--out');
  if (outFile) {
    writeFileSync(outFile, moved.map(describe).join('\n'));
  }

  if (risky.length > 0) {
    console.error(
      `\nUntargeted production changes:\n${risky.map(describe).join('\n')}`,
    );
    process.exitCode = 1;
  }
}

main();
