import { describe, expect, it } from 'vitest';

import {
  MAX_SECTION_LENGTH,
  escapeAndTruncate,
  escapeSlack,
  section,
} from '../shared/slack-blocks.mts';

describe('escapeSlack', () => {
  it('escapes &, < and >', () => {
    expect(escapeSlack('a <b> & c')).toBe('a &lt;b&gt; &amp; c');
  });
});

describe('escapeAndTruncate', () => {
  it('escapes text that fits', () => {
    expect(escapeAndTruncate('a & b', 10)).toBe('a &amp; b');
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

  it.each([0, -3])(
    'returns nothing when there is no room, for a limit of %i',
    (maxLength) => {
      expect(escapeAndTruncate('x', maxLength)).toBe('');
      expect(escapeAndTruncate('&', maxLength)).toBe('');
    },
  );

  it('fits the ellipsis alone in a limit of 1', () => {
    expect(escapeAndTruncate('xyz', 1)).toBe('…');
  });

  it('never cuts an emoji in half', () => {
    expect(escapeAndTruncate('a😀bc', 3)).toBe('a…');
    expect(escapeAndTruncate('a😀bc', 4)).toBe('a😀…');
  });
});

describe('section', () => {
  it('builds a mrkdwn section', () => {
    expect(section('hi')).toStrictEqual({
      type: 'section',
      text: { type: 'mrkdwn', text: 'hi' },
    });
  });
});
