import { describe, expect, it } from 'vitest';

import { classifyPullRequests } from './classify-pull-requests.mts';
import { pr } from './fixtures.mts';

const DEFAULT_SHARED_TEAM_THRESHOLD = 3;

describe('classify-pull-requests', () => {
  describe('classifyPullRequests', () => {
    it('lists a PR under each requested team', () => {
      const pullRequest = pr({ requestedTeams: ['a', 'b'] });

      const { byOwner } = classifyPullRequests([pullRequest], {
        sharedTeamThreshold: DEFAULT_SHARED_TEAM_THRESHOLD,
      });

      expect(byOwner).toStrictEqual(
        new Map([
          ['a', [pullRequest]],
          ['b', [pullRequest]],
        ]),
      );
    });

    it('puts a PR with no team with the maintainer team', () => {
      const pullRequest = pr();

      const { withNoOwners } = classifyPullRequests([pullRequest], {
        sharedTeamThreshold: DEFAULT_SHARED_TEAM_THRESHOLD,
      });

      expect(withNoOwners).toStrictEqual([pullRequest]);
    });

    it('keeps a PR with exactly the threshold under its teams', () => {
      const pullRequest = pr({ requestedTeams: ['a', 'b', 'c'] });

      const { byOwner, sharedByManyOwners } = classifyPullRequests(
        [pullRequest],
        { sharedTeamThreshold: DEFAULT_SHARED_TEAM_THRESHOLD },
      );

      expect([...byOwner.keys()]).toStrictEqual(['a', 'b', 'c']);
      expect(sharedByManyOwners).toStrictEqual([]);
    });

    it('puts a PR with more teams than the threshold with the maintainer team', () => {
      const pullRequest = pr({ requestedTeams: ['a', 'b', 'c', 'd'] });

      const { byOwner, sharedByManyOwners } = classifyPullRequests(
        [pullRequest],
        { sharedTeamThreshold: DEFAULT_SHARED_TEAM_THRESHOLD },
      );

      expect(byOwner.size).toBe(0);
      expect(sharedByManyOwners).toStrictEqual([pullRequest]);
    });

    it('only counts the owner teams, ignoring case and repeats', () => {
      const pullRequest = pr({
        requestedTeams: ['a', 'A', 'b', 'x', 'y', 'z'],
      });

      const { byOwner, sharedByManyOwners } = classifyPullRequests(
        [pullRequest],
        {
          sharedTeamThreshold: DEFAULT_SHARED_TEAM_THRESHOLD,
          ownerTeams: ['@MetaMask/a', 'b'],
        },
      );

      expect([...byOwner.keys()]).toStrictEqual(['a', 'b']);
      expect(sharedByManyOwners).toStrictEqual([]);
    });

    it('puts a PR with the maintainer team when no owner team is left', () => {
      const pullRequest = pr({ requestedTeams: ['ui'] });

      const { byOwner, withNoOwners } = classifyPullRequests([pullRequest], {
        sharedTeamThreshold: DEFAULT_SHARED_TEAM_THRESHOLD,
        ownerTeams: ['extension-platform'],
      });

      expect(byOwner.size).toBe(0);
      expect(withNoOwners).toStrictEqual([pullRequest]);
    });

    it('lists a team named like an object property', () => {
      const pullRequest = pr({ requestedTeams: ['constructor'] });

      const { byOwner } = classifyPullRequests([pullRequest], {
        sharedTeamThreshold: DEFAULT_SHARED_TEAM_THRESHOLD,
      });

      expect(byOwner.get('constructor')).toStrictEqual([pullRequest]);
    });
  });
});
