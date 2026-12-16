import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  argValue,
  git,
  jsonLines,
  readJsonFile,
  readTextIfExists,
  requiredArg,
} from '../shared/cli.mts';

describe('jsonLines', () => {
  it('parses one value per line and skips blank lines', () => {
    expect(jsonLines('{"a":1}\n\n"x"\n')).toStrictEqual([{ a: 1 }, 'x']);
    expect(jsonLines('')).toStrictEqual([]);
  });
});

describe('argValue and requiredArg', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads the value after a flag, and undefined when the flag is absent', () => {
    vi.spyOn(process, 'argv', 'get').mockReturnValue([
      'node',
      's',
      '--out',
      'f',
    ]);
    expect(argValue('--out')).toBe('f');
    expect(argValue('--other')).toBeUndefined();
    expect(requiredArg('--out')).toBe('f');
    expect(() => requiredArg('--other')).toThrow('Missing --other');
  });
});

describe('file and git helpers', () => {
  it('reads text and JSON files, and treats a missing file as empty text', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cli-test-'));
    try {
      writeFileSync(join(dir, 'a.json'), '{"a":1}');
      expect(readTextIfExists(join(dir, 'a.json'))).toBe('{"a":1}');
      expect(readTextIfExists(join(dir, 'missing'))).toBe('');
      expect(readJsonFile<{ a: number }>(join(dir, 'a.json'))).toStrictEqual({
        a: 1,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns the output of a git command', () => {
    expect(git('--version')).toMatch(/^git version/u);
  });
});
