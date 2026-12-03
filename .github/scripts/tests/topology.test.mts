import { describe, expect, it, vi } from 'vitest';

import type { Octokit } from '../shared/octokit.mts';
import {
  fetchTopology,
  getSlackHandle,
  normalizeTeamSlug,
} from '../shared/topology.mts';
import type { Topology } from '../shared/topology.mts';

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
    function octokitReturning(data: string): {
      octokit: Octokit;
      getContent: ReturnType<typeof vi.fn>;
    } {
      const getContent = vi.fn().mockResolvedValue({ data });
      const octokit = { rest: { repos: { getContent } } } as unknown as Octokit;
      return { octokit, getContent };
    }

    it('reads topology.json with one request', async () => {
      const { octokit, getContent } = octokitReturning(
        JSON.stringify(topology),
      );

      const result = await fetchTopology(octokit);

      expect(result).toStrictEqual(topology);
      expect(getContent).toHaveBeenCalledTimes(1);
      expect(getContent).toHaveBeenCalledWith({
        owner: 'MetaMask',
        repo: 'MetaMask-planning',
        path: 'topology.json',
        mediaType: { format: 'raw' },
      });
    });

    it('rejects a response that is not raw text', async () => {
      const getContent = vi.fn().mockResolvedValue({ data: [] });
      const octokit = { rest: { repos: { getContent } } } as unknown as Octokit;

      const result = fetchTopology(octokit);

      await expect(result).rejects.toThrow('not returned as raw text');
    });

    it('rejects a response that is not a JSON object', async () => {
      const { octokit } = octokitReturning('[]');

      const result = fetchTopology(octokit);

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
