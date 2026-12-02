import { describe, expect, it } from 'vitest';

import { classifyPullRequests } from '../../dependabot-pr-reminder/classify.mts';
import { pr } from './fixtures.mts';

const options = { sharedTeamThreshold: 3 };

describe('classify', () => {
  describe('classifyPullRequests', () => {
    it('lists a PR under each requested team', () => {
      const pullRequest = pr({ requestedTeams: ['a', 'b'] });

      const { byTeam } = classifyPullRequests([pullRequest], options);

      expect(byTeam).toStrictEqual({ a: [pullRequest], b: [pullRequest] });
    });

    it('puts a PR with no team in the fallback', () => {
      const pullRequest = pr();

      const { fallback } = classifyPullRequests([pullRequest], options);

      expect(fallback.noTeam).toStrictEqual([pullRequest]);
    });

    it('keeps a PR with exactly the threshold under its teams', () => {
      const pullRequest = pr({ requestedTeams: ['a', 'b', 'c'] });

      const { byTeam, fallback } = classifyPullRequests([pullRequest], options);

      expect(Object.keys(byTeam)).toStrictEqual(['a', 'b', 'c']);
      expect(fallback.sharedByManyTeams).toStrictEqual([]);
    });

    it('puts a PR with more teams than the threshold in the fallback', () => {
      const pullRequest = pr({ requestedTeams: ['a', 'b', 'c', 'd'] });

      const { byTeam, fallback } = classifyPullRequests([pullRequest], options);

      expect(byTeam).toStrictEqual({});
      expect(fallback.sharedByManyTeams).toStrictEqual([pullRequest]);
    });

    it('only counts the owner teams, ignoring case and repeats', () => {
      const pullRequest = pr({
        requestedTeams: ['a', 'A', 'b', 'x', 'y', 'z'],
      });

      const { byTeam, fallback } = classifyPullRequests([pullRequest], {
        ...options,
        ownerTeams: ['@MetaMask/a', 'b'],
      });

      expect(Object.keys(byTeam)).toStrictEqual(['a', 'b']);
      expect(fallback.sharedByManyTeams).toStrictEqual([]);
    });

    it('puts a PR in the fallback when no owner team is left', () => {
      const pullRequest = pr({ requestedTeams: ['ui'] });

      const { byTeam, fallback } = classifyPullRequests([pullRequest], {
        ...options,
        ownerTeams: ['extension-platform'],
      });

      expect(byTeam).toStrictEqual({});
      expect(fallback.noTeam).toStrictEqual([pullRequest]);
    });
  });
});
