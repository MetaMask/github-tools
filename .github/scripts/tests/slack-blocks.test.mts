import { describe, expect, it } from 'vitest';

import { escapeSlack, section, truncateText } from '../shared/slack-blocks.mts';

describe('escapeSlack', () => {
  it('escapes &, < and >', () => {
    expect(escapeSlack('a <b> & c')).toBe('a &lt;b&gt; &amp; c');
  });
});

describe('truncateText', () => {
  it('leaves short text alone', () => {
    expect(truncateText('abc', 3)).toBe('abc');
  });

  it('cuts long text to the limit with an ellipsis', () => {
    expect(truncateText('abcdef', 4)).toBe('abc…');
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
