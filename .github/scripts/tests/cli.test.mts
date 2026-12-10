import { describe, expect, it } from 'vitest';

import { jsonLines } from '../shared/cli.mts';

describe('jsonLines', () => {
  it('parses one value per line and skips blank lines', () => {
    expect(jsonLines('{"a":1}\n\n"x"\n')).toStrictEqual([{ a: 1 }, 'x']);
    expect(jsonLines('')).toStrictEqual([]);
  });
});
