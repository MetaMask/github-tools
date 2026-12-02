import { describe, expect, it } from 'vitest';

import { describeUpdate } from '../../dependabot-pr-reminder/dependabot-title.mts';

describe('dependabot-title', () => {
  describe('describeUpdate', () => {
    it.each([
      [
        'chore(deps): bump @noble/curves from 1.9.7 to 2.4.0',
        '`@noble/curves` 1.9.7 → 2.4.0',
      ],
      [
        'chore(deps-dev): bump jsdom from 27.4.0 to 31.0.1',
        '`jsdom` 27.4.0 → 31.0.1 (dev)',
      ],
      ['Bump foo from 1.0.0 to 1.1.0 in /packages/a', '`foo` 1.0.0 → 1.1.0'],
      [
        'chore(deps): bump tar from 7.5.24 to 8.0.5 in /packages/foundryup in the npm_and_yarn group across 1 directory',
        '`tar` 7.5.24 → 8.0.5',
      ],
      [
        'chore(deps): bump the external-non-major group across 1 directory with 7 updates',
        '`external-non-major` group, 7 updates',
      ],
      ['Bump the tools group in /app with 1 update', '`tools` group, 1 update'],
      ['bump a&b from 1<2 to 3>4', '`a&amp;b` 1&lt;2 → 3&gt;4'],
    ])('reads %s', (title, expected) => {
      const description = describeUpdate(title);

      expect(description).toBe(expected);
    });

    it.each(['Bump a and b', 'Something else entirely'])(
      'does not read %s',
      (title) => {
        const description = describeUpdate(title);

        expect(description).toBeUndefined();
      },
    );
  });
});
