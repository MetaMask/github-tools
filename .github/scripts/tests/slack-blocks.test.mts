import { describe, expect, it } from 'vitest';

import {
  MAX_SECTION_LENGTH,
  escapeAndTruncate,
  escapeSlack,
  section,
} from '../shared/slack-blocks.mts';

describe('escapeSlack', () => {
  it('escapes &, < and >', () => {
    const escaped = escapeSlack('a <b> & c');

    expect(escaped).toBe('a &lt;b&gt; &amp; c');
  });
});

describe('escapeAndTruncate', () => {
  it('escapes text that fits', () => {
    const result = escapeAndTruncate('a & b', 10);

    expect(result).toBe('a &amp; b');
  });

  it('cuts by the escaped length, not the original length', () => {
    const result = escapeAndTruncate('&'.repeat(601), MAX_SECTION_LENGTH);

    expect(result.length).toBeLessThanOrEqual(MAX_SECTION_LENGTH);
    expect(result.endsWith('…')).toBe(true);
  });

  it('never cuts an escape sequence in half', () => {
    const result = escapeAndTruncate('&&&&', 8);

    expect(result).toBe('&amp;…');
  });

  it.each([
    [3, 'a…'],
    [4, 'a😀…'],
  ])(
    'never cuts an emoji in half, for a limit of %i',
    (maxLength, expected) => {
      const result = escapeAndTruncate('a😀bc', maxLength);

      expect(result).toBe(expected);
    },
  );

  it.each([
    ['x', 0],
    ['&', 0],
    ['x', -3],
  ])(
    'returns nothing when there is no room, for %j and a limit of %i',
    (text, maxLength) => {
      const result = escapeAndTruncate(text, maxLength);

      expect(result).toBe('');
    },
  );

  it('fits the ellipsis alone in a limit of 1', () => {
    const result = escapeAndTruncate('xyz', 1);

    expect(result).toBe('…');
  });
});

describe('section', () => {
  it('builds a mrkdwn section', () => {
    const block = section('hi');

    expect(block).toStrictEqual({
      type: 'section',
      text: { type: 'mrkdwn', text: 'hi' },
    });
  });
});
