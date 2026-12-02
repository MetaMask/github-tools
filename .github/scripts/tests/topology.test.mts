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

describe('normalizeTeamSlug', () => {
  it('lowercases and drops the @ and the org', () => {
    expect(normalizeTeamSlug('@MetaMask/Core-Platform')).toBe('core-platform');
  });
});

describe('fetchTopology', () => {
  it('reads topology.json at the ref with one request', async () => {
    const run = vi
      .fn<() => Promise<string>>()
      .mockResolvedValue(JSON.stringify(topology));

    expect(
      await fetchTopology({
        ref: 'feat/a b',
        gh: { environment: {}, token: 't', run, sleep },
      }),
    ).toStrictEqual(topology);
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

    await expect(
      fetchTopology({ gh: { environment: {}, run, sleep } }),
    ).rejects.toThrow('not a JSON object');
  });
});

describe('getSlackHandle', () => {
  it('skips entries with fields that are not strings', () => {
    const malformed = {
      broken: { githubHandle: 5, slackHandle: { team: '@x' } },
      wrongTeam: { githubHandle: '@MetaMask/b', slackHandle: { team: 123 } },
      good: { githubHandle: '@MetaMask/c', slackHandle: { team: '@c-team' } },
    } as unknown as Topology;

    expect(getSlackHandle(malformed, 'c')).toBe('@c-team');
    expect(getSlackHandle(malformed, 'b')).toBeUndefined();
  });

  it('matches the team ignoring case, @ and the org', () => {
    expect(getSlackHandle(topology, 'MetaMask/Core-Platform')).toBe(
      '@core-platform-team',
    );
  });

  it.each(['ui', 'none', 'unknown'])('has no handle for %s', (slug) => {
    expect(getSlackHandle(topology, slug)).toBeUndefined();
  });
});
