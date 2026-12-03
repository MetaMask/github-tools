import { describe, expect, it } from 'vitest';

import { buildSlackPayload } from '../../dependabot-pr-reminder/slack-payload.mts';
import type {
  PullRequest,
  PullRequests,
} from '../../dependabot-pr-reminder/types.mts';
import { pr, sectionText } from './fixtures.mts';

const options = { maintainerTeam: 'platform', repository: 'MetaMask/example' };

const topology = {
  a: { githubHandle: 'MetaMask/a', slackHandle: { team: '@a-team' } },
  b: { githubHandle: 'MetaMask/b', slackHandle: { team: '@b-team' } },
  platform: {
    githubHandle: 'MetaMask/platform',
    slackHandle: { team: '@platform-team' },
  },
};

function grouped(parts: {
  byOwner?: Record<string, PullRequest[]>;
  shared?: PullRequest[];
  withNoOwners?: PullRequest[];
}): PullRequests {
  return {
    byOwner: new Map(Object.entries(parts.byOwner ?? {})),
    sharedByManyOwners: parts.shared ?? [],
    withNoOwners: parts.withNoOwners ?? [],
  };
}

function build(
  parts: Parameters<typeof grouped>[0],
  extra = {},
): ReturnType<typeof buildSlackPayload> {
  return buildSlackPayload(grouped(parts), topology, {
    ...options,
    ...extra,
  });
}

// The blocks after the header, counts, note and first divider.
function groups(parts: Parameters<typeof grouped>[0]): string[] {
  return build(parts)
    .blocks.slice(4, -2)
    .map((block) => sectionText(block) || '---');
}

describe('slack-payload', () => {
  describe('buildSlackPayload', () => {
    it('puts the header, counts and note above the groups and the legend below', () => {
      const { blocks } = build({
        byOwner: { a: [pr({ ciState: 'failing' })] },
      });

      const types = blocks.map(({ type }) => type);

      expect(types).toStrictEqual([
        'header',
        'context',
        'section',
        'divider',
        'section',
        'divider',
        'context',
      ]);
    });

    it('counts the open PRs by CI state', () => {
      const { blocks } = build({
        byOwner: {
          a: [
            pr({ number: 1, ciState: 'passing' }),
            pr({ number: 2, ciState: 'failing' }),
            pr({ number: 3, ciState: 'failing' }),
          ],
        },
      });

      const counts = JSON.stringify(blocks[1]);

      expect(counts).toContain(
        '<https://github.com/MetaMask/example|MetaMask/example> · *3* open · :white_check_mark: 1 passing · :x: 2 failing',
      );
    });

    it('links the guide under the note when there is one', () => {
      const { blocks } = build(
        { byOwner: { a: [pr()] } },
        { guideUrl: 'https://example.com/guide' },
      );

      expect(sectionText(blocks[2])).toMatch(
        /\n<https:\/\/example\.com\/guide\|Read the full guide>$/u,
      );
    });

    it('groups PRs by CI state, with the shared ones last', () => {
      const headings = groups({
        byOwner: {
          a: [
            pr({ number: 1, ciState: 'passing' }),
            pr({ number: 2, ciState: 'failing' }),
            pr({ number: 3, ciState: 'pending' }),
          ],
        },
        shared: [pr({ number: 4, requestedTeams: ['x'] })],
      }).map((text) => text.split('\n')[0]);

      expect(headings).toStrictEqual([
        '*:white_check_mark: CI passing*',
        '---',
        '*:x: Needs a fix*',
        '---',
        '*:hourglass_flowing_sand: In progress*',
        '---',
        '*:busts_in_silhouette: Shared by many teams*',
      ]);
    });

    it('shows the package, versions and teams of each PR', () => {
      const [text] = groups({
        byOwner: {
          a: [pr({ number: 7, ciState: 'failing' })],
          b: [pr({ number: 7, ciState: 'failing' })],
          plain: [pr({ number: 7, ciState: 'failing' })],
        },
      });

      expect(text).toBe(
        '*:x: Needs a fix*\n<https://github.com/MetaMask/example/pull/1|#7> `foo` 1.0.0 → 1.0.1\n@a-team @b-team plain',
      );
    });

    it('lists each PR once, even when many teams share it', () => {
      const { blocks } = build({
        byOwner: {
          a: [pr({ number: 1 }), pr({ number: 2 })],
          b: [pr({ number: 2 })],
        },
      });

      const all = JSON.stringify(blocks);
      expect(all.match(/\|#1>/gu)).toHaveLength(1);
      expect(all.match(/\|#2>/gu)).toHaveLength(1);
    });

    it('shows a PR with no team under the maintainer team', () => {
      const [text] = groups({
        withNoOwners: [pr({ number: 5, ciState: 'passing' })],
      });

      expect(text).toBe(
        '*:white_check_mark: CI passing*\n<https://github.com/MetaMask/example/pull/1|#5> `foo` 1.0.0 → 1.0.1\n@platform-team',
      );
    });

    it('shows shared PRs with their icon and team count, coordinated by the maintainer team', () => {
      const [text] = groups({
        shared: [
          pr({
            number: 9,
            ciState: 'failing',
            requestedTeams: ['a', 'b', 'c', 'd', 'e', 'f'],
          }),
        ],
      });

      expect(text?.split('\n').slice(0, 2)).toStrictEqual([
        '*:busts_in_silhouette: Shared by many teams*',
        'Coordinated by @platform-team',
      ]);
      expect(text).toMatch(
        /:x: <[^>]*\|#9> `foo` 1\.0\.0 → 1\.0\.1 · 6 teams$/u,
      );
    });

    it('shows an icon on each PR in the in progress group', () => {
      const [text] = groups({
        byOwner: {
          a: [
            pr({ number: 1, ciState: 'pending' }),
            pr({ number: 2, ciState: 'unknown' }),
          ],
        },
      });

      expect(text).toMatch(/:hourglass_flowing_sand: <[^>]*\|#1>/u);
      expect(text).toMatch(/:white_circle: <[^>]*\|#2>/u);
    });

    it('mentions the teams that have a handle in the text', () => {
      const { text } = build({
        byOwner: { a: [pr()], b: [pr()], plain: [pr()] },
      });

      expect(text).toBe(
        'Open Dependabot pull requests in MetaMask/example @a-team @b-team',
      );
    });

    it('escapes and shortens the title of a PR it cannot read', () => {
      const [text] = groups({
        byOwner: { a: [pr({ title: `Odd <title> & ${'x'.repeat(500)}` })] },
      });

      expect(text).toContain('Odd &lt;title&gt; &amp; ');
      expect(text).toContain('…');
      expect(text?.length).toBeLessThan(500);
    });

    it('continues a long group in a new section with the heading repeated', () => {
      const pullRequests = Array.from({ length: 60 }, (_, index) =>
        pr({
          number: index + 1,
          title: `chore(deps): bump some-long-package-name-${index} from 1.0.0 to 1.0.1`,
          ciState: 'failing',
        }),
      );

      const sections = groups({ byOwner: { a: pullRequests } });

      expect(sections.length).toBeGreaterThan(1);
      for (const text of sections) {
        expect(text.length).toBeLessThanOrEqual(3000);
        expect(text.startsWith('*:x: Needs a fix*\n')).toBe(true);
      }
      expect(sections.join()).toContain('|#60>');
    });

    it('tags a team that owns every PR once at the top, not under each PR', () => {
      const { blocks } = build({
        byOwner: {
          a: [
            pr({ number: 1, ciState: 'failing' }),
            pr({ number: 2, ciState: 'failing' }),
          ],
        },
      });

      const note = sectionText(blocks[2]);
      const group = sectionText(blocks[4]);

      expect(note.startsWith('@a-team ')).toBe(true);
      expect(group).not.toContain('@a-team');
      expect(group).toMatch(/#1>[^\n]*\n\n[^\n]*#2>/u);
    });

    it('tags several teams once at the top when every PR has the same teams', () => {
      const { blocks, text } = build({
        byOwner: {
          a: [pr({ number: 1 }), pr({ number: 2 })],
          b: [pr({ number: 1 }), pr({ number: 2 })],
        },
      });

      const note = sectionText(blocks[2]);
      const group = sectionText(blocks[4]);

      expect(note.startsWith('@a-team @b-team ')).toBe(true);
      expect(group).not.toContain('-team');
      expect(text).toContain('@a-team @b-team');
    });

    it('keeps the teams under each PR when the PRs have different teams', () => {
      const { blocks } = build({
        byOwner: { a: [pr({ number: 1 })], b: [pr({ number: 2 })] },
      });

      const note = sectionText(blocks[2]);
      const group = sectionText(blocks[4]);

      expect(note).not.toContain('@');
      expect(group).toContain('@a-team');
      expect(group).toContain('@b-team');
    });

    it('uses the note it is given instead of the built in one', () => {
      const { blocks } = build(
        { byOwner: { a: [pr()] } },
        { note: 'Custom note.' },
      );

      const note = sectionText(blocks[2]);

      expect(note).toBe('Custom note.');
    });

    it('keeps the built in note when the given note is blank', () => {
      const { blocks } = build({ byOwner: { a: [pr()] } }, { note: '  ' });

      const note = sectionText(blocks[2]);

      expect(note).toContain('*Is your team tagged?*');
    });

    it('tags a shared owner before a custom note and links the guide after it', () => {
      const { blocks } = build(
        { byOwner: { a: [pr({ number: 1 }), pr({ number: 2 })] } },
        { note: 'Custom note.', guideUrl: 'https://example.com/guide' },
      );

      const note = sectionText(blocks[2]);

      expect(note).toBe(
        '@a-team Custom note.\n<https://example.com/guide|Read the full guide>',
      );
    });

    it('accepts a note that fits in one section', () => {
      const act = (): unknown =>
        buildSlackPayload(grouped({ byOwner: { a: [pr()] } }), topology, {
          ...options,
          note: 'x'.repeat(2800),
        });

      expect(act).not.toThrow();
    });

    it.each([
      ['a note over the limit', { note: 'x'.repeat(2801) }],
      [
        'a note that is too long once the guide link is added',
        { note: 'x'.repeat(2790), guideUrl: 'https://example.com/guide' },
      ],
    ])('rejects %s', (_name, extra) => {
      const act = (): unknown =>
        buildSlackPayload(grouped({ byOwner: { a: [pr()] } }), topology, {
          ...options,
          ...extra,
        });

      expect(act).toThrow('The reminder note is too long');
    });
  });
});
