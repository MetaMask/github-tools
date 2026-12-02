import { describe, expect, it, vi } from 'vitest';

import {
  fetchTopology,
  getSlackHandle,
  normalizeTeamSlug,
} from '../shared/topology.mts';
import type { Topology } from '../shared/topology.mts';

const sleep = async (): Promise<void> => undefined;

const topology: Topology = {
  bad: null,
  core: {
    githubHandle: '@MetaMask/core-platform',
    slackHandle: { team: '@core-platform-team' },
  },
  ui: { githubHandle: '@MetaMask/ui', slackHandle: { team: '' } },
  none: { githubHandle: '@MetaMask/none' },
};

describe('topology', () => {
  describe('normalizeTeamSlug', () => {
    it('lowercases and drops the @ and the org', () => {
      const slug = normalizeTeamSlug('@MetaMask/Core-Platform');

      expect(slug).toBe('core-platform');
    });
  });

  describe('fetchTopology', () => {
    it('reads topology.json at the ref with one request', async () => {
      const run = vi
        .fn<() => Promise<string>>()
        .mockResolvedValue(JSON.stringify(topology));

      const result = await fetchTopology({
        ref: 'feat/a b',
        gh: { environment: {}, token: 't', run, sleep },
      });

      expect(result).toStrictEqual(topology);
      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledWith(
        [
          '-H',
          'Accept: application/vnd.github.raw',
          'repos/MetaMask/MetaMask-planning/contents/topology.json?ref=feat%2Fa%20b',
        ],
        { GH_TOKEN: 't' },
      );
    });

    it('rejects a response that is not a JSON object', async () => {
      const run = vi.fn<() => Promise<string>>().mockResolvedValue('[]');

      const result = fetchTopology({ gh: { environment: {}, run, sleep } });

      await expect(result).rejects.toThrow('not a JSON object');
    });
  });

  describe('getSlackHandle', () => {
    it('matches the team ignoring case, @ and the org', () => {
      const handle = getSlackHandle(topology, 'MetaMask/Core-Platform');

      expect(handle).toBe('@core-platform-team');
    });

    it.each(['ui', 'none', 'unknown'])('has no handle for %s', (slug) => {
      const handle = getSlackHandle(topology, slug);

      expect(handle).toBeUndefined();
    });

    it('skips a team whose github handle is not a string', () => {
      const malformed = {
        broken: { githubHandle: 5, slackHandle: { team: '@x' } },
        good: { githubHandle: '@MetaMask/c', slackHandle: { team: '@c-team' } },
      } as unknown as Topology;

      const handle = getSlackHandle(malformed, 'c');

      expect(handle).toBe('@c-team');
    });

    it('ignores a Slack handle that is not a string', () => {
      const malformed = {
        wrongTeam: { githubHandle: '@MetaMask/b', slackHandle: { team: 123 } },
      } as unknown as Topology;

      const handle = getSlackHandle(malformed, 'b');

      expect(handle).toBeUndefined();
    });
  });
});
