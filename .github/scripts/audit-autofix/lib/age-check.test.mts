import { describe, expect, it } from 'vitest';

import {
  addedVersions,
  ageEvidence,
  ageGateMinutes,
  isPreapproved,
  judgeAges,
} from './age-check.mts';

describe('ageGateMinutes', () => {
  it('reads minutes and units', () => {
    expect(ageGateMinutes('npmMinimalAgeGate: 4320 # 3 days')).toBe(4320);
    expect(ageGateMinutes('npmMinimalAgeGate: 3d')).toBe(4320);
    expect(ageGateMinutes('npmMinimalAgeGate: 2h')).toBe(120);
    expect(ageGateMinutes('enableScripts: false')).toBeUndefined();
  });
});

describe('isPreapproved', () => {
  it('matches exact names and * patterns', () => {
    const patterns = ['@metamask/*', 'lavamoat-core'];
    expect(isPreapproved('@metamask/utils', patterns)).toBe(true);
    expect(isPreapproved('lavamoat-core', patterns)).toBe(true);
    expect(isPreapproved('lavamoat-core-x', patterns)).toBe(false);
    expect(isPreapproved('tar', patterns)).toBe(false);
    expect(isPreapproved('@metamaskx/utils', patterns)).toBe(false);
  });
});

describe('addedVersions', () => {
  it('lists added registry and patched versions, not moved or repeated ones', () => {
    const diff = [
      '-  resolution: "tar@npm:7.5.7"',
      '+  resolution: "tar@npm:8.0.1"',
      '+  resolution: "tar@npm:8.0.1"',
      '-  resolution: "kept@npm:1.0.0"',
      '+  resolution: "kept@npm:1.0.0"',
      '+  resolution: "@scope/pkg@npm:2.0.0"',
      '+  resolution: "node-gyp@patch:node-gyp@npm%3A13.1.0#~/.yarn/patches/x.patch::version=13.1.0&hash=a"',
      '+  resolution: "metamask-crx@workspace:."',
    ].join('\n');
    expect(addedVersions(diff)).toStrictEqual([
      { name: 'tar', version: '8.0.1' },
      { name: '@scope/pkg', version: '2.0.0' },
      { name: 'node-gyp', version: '13.1.0' },
    ]);
  });
});

describe('judgeAges and ageEvidence', () => {
  const findings = [
    { name: 'tar', version: '8.0.1', ageMinutes: 100 },
    { name: 'old', version: '1.0.0', ageMinutes: 99999 },
    { name: '@metamask/utils', version: '1.0.0', ageMinutes: 5 },
    { name: 'lost', version: '1.0.0', ageMinutes: undefined },
  ];

  it('flags young and unknown versions but not pre-approved ones', () => {
    const verdict = judgeAges(findings, 4320, ['@metamask/*']);
    expect(verdict.young.map(({ name }) => name)).toStrictEqual(['tar']);
    expect(verdict.unknown.map(({ name }) => name)).toStrictEqual(['lost']);
  });

  it('words the evidence', () => {
    const text = ageEvidence(4320, 4, judgeAges(findings, 4320, [])).join('\n');
    expect(text).toContain('is 3 days');
    expect(text).toContain('tar@8.0.1 (1 h old)');
    expect(text).toContain('age could not be read for: lost@1.0.0');
    expect(
      ageEvidence(4320, 1, { young: [], unknown: [] }).join('\n'),
    ).toContain('no version younger than the gate');
  });
});
