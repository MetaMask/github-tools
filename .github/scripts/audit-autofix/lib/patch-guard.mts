// Content checks for an audit patch, run in the jobs that hold a push token. The agent job checks
// paths only; these decide whether what the files say is acceptable. Imports nothing that needs an
// install, because the publish job has no node_modules.

type Dependencies = Record<string, string> | undefined;

export type PackageJson = {
  dependencies?: Dependencies;
  devDependencies?: Dependencies;
  optionalDependencies?: Dependencies;
  resolutions?: Dependencies;
  lavamoat?:
    | ({ allowScripts?: Record<string, unknown> } & Record<string, unknown>)
    | undefined;
} & Record<string, unknown>;

export const DEPENDENCY_SECTIONS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'resolutions',
] as const;

type PatchExists = (file: string) => boolean;

// A registry range, version or dist-tag; it cannot name a URL, a path or a Git ref.
const RANGE = '[\\w.^~<>=*|\\s+-]+';
const PLAIN_RANGE = new RegExp(`^${RANGE}$`, 'u');
const NPM_SPECIFIER = new RegExp(
  `^npm:(?:((?:@[\\w.-]+/)?[\\w.-]+)@)?${RANGE}$`,
  'u',
);
const NPM_SOURCE = new RegExp(`^npm:${RANGE}$`, 'u');
// `patch:<package>@<source>#<patches>[::<params>]`, as written in a package.json and in the lockfile.
const PATCH_SPECIFIER =
  /^patch:(?:@[\w.-]+\/)?[\w.-]+@([^#]*)#([^:]*)(?:::(.*))?$/u;
// The only parameters Yarn adds to a patch resolution.
const PATCH_PARAMS =
  /^(?:version|hash|locator)=[\w.%-]+(?:&(?:version|hash|locator)=[\w.%-]+)*$/u;
const PATCH_ENTRY =
  /^(?:optional!)?(?:builtin<compat\/[\w-]+>|(?:\.\/|~\/)?\.yarn\/patches\/([^#:%&/\s]+\.patch))$/u;

// Why a `patch:` specifier is unacceptable, or undefined.
function patchSpecifierError(
  value: string,
  patchExists: PatchExists,
): string | undefined {
  if (/:\/\/|%3A%2F%2F|%253A%252F%252F|\.\./iu.test(value)) {
    return 'names a URL or a parent directory';
  }
  const parts = PATCH_SPECIFIER.exec(value);
  if (!parts) {
    return 'is not a patch: specifier of a package';
  }
  const [, source = '', entries = '', params] = parts;
  let decodedSource: string;
  try {
    decodedSource = decodeURIComponent(source);
  } catch {
    return 'has a source that cannot be decoded';
  }
  // A patch may only wrap a registry version or another patch, never a Git, file or URL source.
  if (decodedSource.startsWith('patch:')) {
    const inner = patchSpecifierError(decodedSource, patchExists);
    if (inner) {
      return inner;
    }
  } else if (!NPM_SOURCE.test(decodedSource)) {
    return 'patches a source other than a registry version';
  }
  if (params !== undefined && !PATCH_PARAMS.test(params)) {
    return 'has parameters other than version, hash and locator';
  }
  const files: string[] = [];
  for (const entry of entries.split('&')) {
    const match = PATCH_ENTRY.exec(entry);
    if (!match) {
      return 'does not point at a file under .yarn/patches';
    }
    if (match[1]) {
      files.push(match[1]);
    }
  }
  const missing = files.find((file) => !patchExists(file));
  return missing ? `points at ${missing}, which is not in the tree` : undefined;
}

// Package names the existing values alias to (`npm:npm-empty-package@1`), which a new value may reuse.
function knownAliasTargets(before: PackageJson): Set<string> {
  const targets = DEPENDENCY_SECTIONS.flatMap((section) =>
    Object.values(before[section] ?? {}),
  )
    .map((value) => NPM_SPECIFIER.exec(value)?.[1])
    .filter((name): name is string => name !== undefined);
  return new Set(targets);
}

// The package a dependency or resolution key is about: `lodash`, `**/lodash`, `a/b@npm:^1`, `@scope/pkg`.
function keyPackage(key: string): string {
  return /((?:@[\w.-]+\/)?[\w.-]+)(?:@[^/]*)?$/u.exec(key)?.[1] ?? key;
}

// Why a dependency or resolution value is unacceptable, or undefined. An alias (`npm:other@1`) may
// only name the package the key is about or one the package.json already aliases to, so it cannot
// swap in a look-alike. `workspace:` stays because it can only name a folder already in the tree.
export function specifierError(
  key: string,
  value: string,
  patchExists: PatchExists,
  aliasTargets: ReadonlySet<string> = new Set(),
): string | undefined {
  if (PLAIN_RANGE.test(value) || value.startsWith('workspace:')) {
    return undefined;
  }
  const alias = NPM_SPECIFIER.exec(value);
  if (alias) {
    // `readable-stream-2` may alias `readable-stream`, but `lodas` may not alias `lodash`.
    const keyName = keyPackage(key);
    return alias[1] &&
      alias[1] !== keyName &&
      !keyName.startsWith(`${alias[1]}-`) &&
      !aliasTargets.has(alias[1])
      ? `aliases ${alias[1]}, which is neither the package of the key nor an alias target already in package.json`
      : undefined;
  }
  if (value.startsWith('patch:')) {
    return patchSpecifierError(value, patchExists);
  }
  return 'uses a protocol other than a registry range, npm: or patch:';
}

function sectionErrors(
  section: string,
  before: Dependencies | undefined,
  after: Dependencies | undefined,
  patchExists: PatchExists,
  aliasTargets: ReadonlySet<string>,
): string[] {
  const errors: string[] = [];
  for (const [key, value] of Object.entries(after ?? {})) {
    if (before?.[key] === value) {
      continue;
    }
    if (section !== 'resolutions' && before?.[key] === undefined) {
      errors.push(`${section}: "${key}" is a new dependency`);
      continue;
    }
    const why = specifierError(key, value, patchExists, aliasTargets);
    if (why) {
      errors.push(`${section}: "${key}": "${value}" ${why}`);
    }
  }
  return errors;
}

// The last package of a `lavamoat.allowScripts` path (`a>b#1.0.0` is `b`).
const leaf = (path: string): string =>
  path.split('>').at(-1)?.split('#')[0] ?? path;

// A new `true` entry may only be an allowed package that moved to another path.
function allowScriptsErrors(
  before: Record<string, unknown> = {},
  after: Record<string, unknown> = {},
): string[] {
  const allowedLeaves = new Set(
    Object.entries(before)
      .filter(([, value]) => value === true)
      .map(([path]) => leaf(path)),
  );
  return Object.entries(after).flatMap(([path, value]) => {
    if (typeof value !== 'boolean') {
      return [`lavamoat.allowScripts: "${path}" is not true or false`];
    }
    return value && before[path] !== true && !allowedLeaves.has(leaf(path))
      ? [`lavamoat.allowScripts: "${path}" is newly allowed to run scripts`]
      : [];
  });
}

// Checks the changed `package.json` against the one it came from: only the dependency sections
// and `lavamoat.allowScripts` may differ, new values must be registry specifiers or patches that
// exist, and no package may be newly allowed to run install scripts.
export function checkPackageJson(
  before: PackageJson,
  after: PackageJson,
  patchExists: PatchExists,
): string[] {
  const strip = (pkg: PackageJson): string => {
    const { lavamoat, ...withSections } = pkg;
    const rest = Object.fromEntries(
      Object.entries(withSections).filter(
        ([key]) => !(DEPENDENCY_SECTIONS as readonly string[]).includes(key),
      ),
    );
    const otherLavamoat = Object.entries(lavamoat ?? {}).filter(
      ([name]) => name !== 'allowScripts',
    );
    // Sorted so a key order change alone is not a difference.
    return JSON.stringify({ rest, otherLavamoat }, (_key, value: unknown) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value).sort(([left], [right]) =>
              left.localeCompare(right),
            ),
          )
        : value,
    );
  };
  const errors: string[] = [];
  if (strip(before) !== strip(after)) {
    errors.push(
      `package.json changed outside ${DEPENDENCY_SECTIONS.join(', ')} and lavamoat.allowScripts`,
    );
  }
  const aliasTargets = knownAliasTargets(before);
  for (const section of DEPENDENCY_SECTIONS) {
    errors.push(
      ...sectionErrors(
        section,
        before[section],
        after[section],
        patchExists,
        aliasTargets,
      ),
    );
  }
  errors.push(
    ...allowScriptsErrors(
      before.lavamoat?.allowScripts,
      after.lavamoat?.allowScripts,
    ),
  );
  return errors;
}

// The `resolution:` values on the added (`+`) or removed (`-`) lines of a `yarn.lock` diff (`git diff -U0`), unquoted.
export function resolutionLines(lockDiff: string, sign: '+' | '-'): string[] {
  return lockDiff
    .split(/\r?\n/u)
    .filter((line) => line.startsWith(sign) && !line.startsWith(sign.repeat(3)))
    .map((line) => /^.\s+resolution:\s+(.*)$/u.exec(line)?.[1])
    .filter((value): value is string => value !== undefined)
    .map((value) => value.trim().replace(/^"(.*)"$/u, '$1'));
}

// Why a lockfile resolution is unacceptable: only registry, patched registry and workspace packages may appear.
export function resolutionError(
  resolution: string,
  patchExists: PatchExists,
): string | undefined {
  const protocol = /^@?[^@]+@([a-z]+):/u.exec(resolution)?.[1];
  if (protocol === 'workspace') {
    return undefined;
  }
  // A `::__archiveUrl=` parameter would make a registry package come from any URL.
  if (protocol === 'npm') {
    return resolution.includes('::')
      ? 'has parameters, so its source may not be the registry'
      : undefined;
  }
  if (protocol === 'patch') {
    return patchSpecifierError(
      resolution.slice(resolution.indexOf('@patch:') + 1),
      patchExists,
    );
  }
  return `uses ${protocol ?? 'an unknown'} instead of npm, patch or workspace`;
}

export function checkLockfileDiff(
  lockDiff: string,
  patchExists: PatchExists,
): string[] {
  return resolutionLines(lockDiff, '+').flatMap((resolution) => {
    const why = resolutionError(resolution, patchExists);
    return why ? [`yarn.lock: resolution "${resolution}" ${why}`] : [];
  });
}

// A patch file is a Git diff of the package's own files (a few have a comment before the first header).
export function patchFileError(text: string): string | undefined {
  return /^diff --git /mu.test(text)
    ? undefined
    : 'contains no Git diff header';
}
