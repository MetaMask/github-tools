import { describe, expect, it } from 'vitest';

import { classifyPullRequests } from '../../dependabot-pr-reminder/classify-pull-requests.mts';
import { pr } from './fixtures.mts';

const options = { sharedTeamThreshold: 3 };

describe('classify-pull-requests', () => {
  describe('classifyPullRequests', () => {
    it('lists a PR under each requested team', () => {
      const pullRequest = pr({ requestedTeams: ['a', 'b'] });

      const { byTeam } = classifyPullRequests([pullRequest], options);

      expect(byTeam).toStrictEqual(
        new Map([
          ['a', [pullRequest]],
          ['b', [pullRequest]],
        ]),
      );
    });

    it('puts a PR with no team with the maintainer team', () => {
      const pullRequest = pr();

      const { maintainer } = classifyPullRequests([pullRequest], options);

      expect(maintainer.noTeam).toStrictEqual([pullRequest]);
    });

    it('keeps a PR with exactly the threshold under its teams', () => {
      const pullRequest = pr({ requestedTeams: ['a', 'b', 'c'] });

      const { byTeam, maintainer } = classifyPullRequests(
        [pullRequest],
        options,
      );

      expect([...byTeam.keys()]).toStrictEqual(['a', 'b', 'c']);
      expect(maintainer.sharedByManyTeams).toStrictEqual([]);
    });

    it('puts a PR with more teams than the threshold with the maintainer team', () => {
      const pullRequest = pr({ requestedTeams: ['a', 'b', 'c', 'd'] });

      const { byTeam, maintainer } = classifyPullRequests(
        [pullRequest],
        options,
      );

      expect(byTeam.size).toBe(0);
      expect(maintainer.sharedByManyTeams).toStrictEqual([pullRequest]);
    });

    it('only counts the owner teams, ignoring case and repeats', () => {
      const pullRequest = pr({
        requestedTeams: ['a', 'A', 'b', 'x', 'y', 'z'],
      });

      const { byTeam, maintainer } = classifyPullRequests([pullRequest], {
        ...options,
        ownerTeams: ['@MetaMask/a', 'b'],
      });

      expect([...byTeam.keys()]).toStrictEqual(['a', 'b']);
      expect(maintainer.sharedByManyTeams).toStrictEqual([]);
    });

    it('puts a PR with the maintainer team when no owner team is left', () => {
      const pullRequest = pr({ requestedTeams: ['ui'] });

      const { byTeam, maintainer } = classifyPullRequests([pullRequest], {
        ...options,
        ownerTeams: ['extension-platform'],
      });

      expect(byTeam.size).toBe(0);
      expect(maintainer.noTeam).toStrictEqual([pullRequest]);
    });

    it('lists a team named like an object property', () => {
      const pullRequest = pr({ requestedTeams: ['constructor'] });

      const { byTeam } = classifyPullRequests([pullRequest], options);

      expect(byTeam.get('constructor')).toStrictEqual([pullRequest]);
    });
  });
});
