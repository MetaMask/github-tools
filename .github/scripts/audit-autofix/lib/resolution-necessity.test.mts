import { describe, expect, it } from 'vitest';

import type { LockEntry } from './lockfile-churn.mts';
import {
  addedResolutions,
  returnedAdvisories,
  findParentUpgrade,
  formatEvidence,
  describeResolutionKey,
  parentsOf,
  plainRange,
  withoutResolution,
} from './resolution-necessity.mts';

describe('addedResolutions', () => {
  it('lists new and repointed pins and skips patches', () => {
    expect(
      addedResolutions(
        { 'a@npm:^1.0.0': '^1.1.0', b: '2.0.0' },
        {
          'a@npm:^1.0.0': '^1.2.0',
          b: '2.0.0',
          'c@npm:^3.0.0': '^3.1.0',
          'd@npm:^1.0.0': 'patch:d@npm%3A1.0.0#x.patch',
          'p/child': '^2.0.0',
        },
      ),
    ).toStrictEqual([
      { key: 'a@npm:^1.0.0', value: '^1.2.0', packageName: 'a' },
      { key: 'c@npm:^3.0.0', value: '^3.1.0', packageName: 'c' },
      { key: 'p/child', value: '^2.0.0', packageName: 'child' },
    ]);
  });
});

describe('withoutResolution', () => {
  it('drops only the named key', () => {
    expect(withoutResolution({ a: '1', b: '2' }, 'a')).toStrictEqual({
      b: '2',
    });
  });
});

describe('returnedAdvisories', () => {
  const trial = [
    '{"value":"postcss","children":{"ID":1,"Issue":"x","URL":"https://github.com/advisories/GHSA-aaaa","Severity":"moderate"}}',
    '',
    '{"value":"ws","children":{"ID":2,"Issue":"y","URL":"https://github.com/advisories/GHSA-bbbb"}}',
  ].join('\n');

  const baseline =
    '{"value":"ws","children":{"ID":2,"Issue":"y","URL":"https://github.com/advisories/GHSA-bbbb"}}';

  it('lists advisories, in any package, that the baseline lacks', () => {
    expect(returnedAdvisories(trial, baseline)).toStrictEqual([
      'postcss GHSA-aaaa',
    ]);
    expect(returnedAdvisories(baseline, trial)).toStrictEqual([]);
    expect(returnedAdvisories('', baseline)).toStrictEqual([]);
  });
});

describe('parentsOf', () => {
  it('finds lockfile entries that depend on the package', () => {
    const entries: LockEntry[] = [
      {
        name: 'got',
        version: '9.6.0',
        descriptors: ['got@npm:^9.6.0'],
        dependencies: { 'p-cancelable': '^1.0.0' },
      },
      {
        name: 'x',
        version: '1.0.0',
        descriptors: ['@s/x@npm:^1.0.0'],
        dependencies: { got: '^9.0.0' },
      },
    ];

    expect(parentsOf(entries, 'got')).toStrictEqual([
      { name: '@s/x', version: '1.0.0', range: '^9.0.0' },
    ]);
  });
});

describe('findParentUpgrade', () => {
  const versions = [
    { version: '1.0.0', range: '^0.5.0' },
    { version: '1.1.0', range: '^0.5.0' },
    { version: '2.0.0-beta.1', range: '^0.6.0' },
    { version: '2.0.0', range: '^0.6.0' },
    { version: '2.1.0', range: undefined },
    { version: '3.0.0', range: '^0.6.1' },
  ];

  it('picks the lowest newer stable version that accepts the fixed one', () => {
    expect(
      findParentUpgrade({ versions, current: '1.0.0', fixedVersion: '0.6.2' }),
    ).toBe('2.0.0');
  });

  it('accepts a range that starts above the fixed version', () => {
    expect(
      findParentUpgrade({ versions, current: '1.0.0', fixedVersion: '0.6.0' }),
    ).toBe('2.0.0');
    expect(
      findParentUpgrade({
        versions: [{ version: '2.0.0', range: '^8.1.0' }],
        current: '1.0.0',
        fixedVersion: '7.0.0',
      }),
    ).toBe('2.0.0');
  });

  it('returns undefined when no parent version accepts it', () => {
    expect(
      findParentUpgrade({ versions, current: '1.0.0', fixedVersion: '0.9.0' }),
    ).toBeUndefined();
  });
});

describe('formatEvidence', () => {
  const resolution = { key: 'p@npm:^1.0.0', value: '^2.0.0', packageName: 'p' };

  it('says when the resolution is not needed', () => {
    expect(
      formatEvidence({
        resolution,
        trial: { advisories: [], resolvedVersions: ['2.1.0'] },
        parentUpgrades: [],
      }),
    ).toContain('not needed, without it p resolves to 2.1.0');
  });

  it('names the parent upgrade for a needed resolution', () => {
    expect(
      formatEvidence({
        resolution,
        trial: { advisories: ['GHSA-a'], resolvedVersions: ['1.0.0'] },
        parentUpgrades: ['q 1.0.0 -> 2.0.0'],
      }),
    ).toBe(
      '- `p@npm:^1.0.0` -> `^2.0.0`: needed, without it 1 advisory(ies) return (GHSA-a); avoidable by upgrading q 1.0.0 -> 2.0.0.',
    );
  });
});

describe('plainRange', () => {
  it('drops the npm protocol and an alias name', () => {
    expect(plainRange('^1.2.0')).toBe('^1.2.0');
    expect(plainRange('npm:^1.2.0')).toBe('^1.2.0');
    expect(plainRange('npm:@scope/other@^1.2.0')).toBe('^1.2.0');
    expect(plainRange('npm:other@1.2.3')).toBe('1.2.3');
  });

  it('returns undefined for a range that is not semver', () => {
    expect(plainRange('workspace:*')).toBeUndefined();
    expect(plainRange('git+https://github.com/a/b.git#main')).toBeUndefined();
    expect(plainRange('patch:a@npm%3A1.0.0#x.patch')).toBeUndefined();
  });
});

describe('describeResolutionKey', () => {
  it('reads a plain key', () => {
    expect(describeResolutionKey('glob')).toStrictEqual({
      owner: undefined,
      range: undefined,
    });
    expect(describeResolutionKey('glob@npm:^10.3.7')).toStrictEqual({
      owner: undefined,
      range: '^10.3.7',
    });
  });

  it('takes the package name, not the range, of the owner', () => {
    expect(describeResolutionKey('test-exclude@npm:8.0.0/glob')).toStrictEqual({
      owner: 'test-exclude',
      range: undefined,
    });
    expect(
      describeResolutionKey('@scope/parent@npm:^1.0.0/child@npm:^2.0.0'),
    ).toStrictEqual({ owner: '@scope/parent', range: '^2.0.0' });
    expect(describeResolutionKey('a/b/c')).toStrictEqual({
      owner: 'b',
      range: undefined,
    });
  });

  it('puts no limit on the owner for a ** prefix', () => {
    expect(describeResolutionKey('**/glob')).toStrictEqual({
      owner: undefined,
      range: undefined,
    });
    expect(describeResolutionKey('**/@scope/child@npm:^1.0.0')).toStrictEqual({
      owner: undefined,
      range: '^1.0.0',
    });
  });

  it('gives neither for a key it cannot read', () => {
    expect(describeResolutionKey('a//b')).toStrictEqual({
      owner: undefined,
      range: undefined,
    });
  });
});

describe('findParentUpgrade with ranges that are not semver', () => {
  it('skips them instead of throwing, and reads npm: ranges', () => {
    expect(
      findParentUpgrade({
        versions: [
          { version: '2.0.0', range: 'git+https://github.com/a/b.git' },
          { version: '2.1.0', range: 'workspace:*' },
          { version: '2.2.0', range: 'npm:other@^0.6.0' },
        ],
        current: '1.0.0',
        fixedVersion: '0.6.2',
      }),
    ).toBe('2.2.0');
  });
});
