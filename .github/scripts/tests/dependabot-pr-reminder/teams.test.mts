import { describe, expect, it } from 'vitest';

import {
  parseOwnerTeams,
  parseSharedTeamThreshold,
} from '../../dependabot-pr-reminder/teams.mts';

describe('teams', () => {
  describe('parseOwnerTeams', () => {
    it.each([undefined, '', '  \n ', ' , ,'])(
      'returns undefined for %j',
      (value) => {
        const teams = parseOwnerTeams(value);

        expect(teams).toBeUndefined();
      },
    );

    it('splits, trims, and drops empty entries', () => {
      const teams = parseOwnerTeams(' a, b ,,c ');

      expect(teams).toStrictEqual(['a', 'b', 'c']);
    });
  });

  describe('parseSharedTeamThreshold', () => {
    it.each([undefined, ' '])('returns undefined for %j', (value) => {
      const threshold = parseSharedTeamThreshold(value);

      expect(threshold).toBeUndefined();
    });

    it('parses a positive whole number', () => {
      const threshold = parseSharedTeamThreshold(' 4 ');

      expect(threshold).toBe(4);
    });

    it.each(['0', '-1', '2.5', 'many'])('rejects %s', (value) => {
      const parse = (): number | undefined => parseSharedTeamThreshold(value);

      expect(parse).toThrow('SHARED_TEAM_THRESHOLD');
    });
  });
});
