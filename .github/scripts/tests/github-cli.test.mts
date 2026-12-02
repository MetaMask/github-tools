import { describe, expect, it, vi } from 'vitest';

import { ghApi, ghGraphqlPages } from '../shared/github-cli.mts';

const sleep = async (): Promise<void> => undefined;

describe('github-cli', () => {
  describe('ghApi', () => {
    it('passes the token as GH_TOKEN without changing the environment', async () => {
      const run = vi.fn<() => Promise<string>>().mockResolvedValue('out');
      const environment = { GH_TOKEN: 'default', PATH: '/bin' };

      const output = await ghApi(['repos/a/b'], {
        token: 'other',
        environment,
        run,
        sleep,
      });

      expect(output).toBe('out');
      expect(run).toHaveBeenCalledWith(['repos/a/b'], {
        GH_TOKEN: 'other',
        PATH: '/bin',
      });
      expect(environment.GH_TOKEN).toBe('default');
    });

    it.each([
      'gh: HTTP 429 Too Many Requests',
      'gh: HTTP 502 Bad Gateway',
      'gh: API rate limit exceeded',
      'Get "https://api.github.com/user": dial tcp 140.82.112.5:443: connect: connection refused',
      'read tcp 10.0.0.2:5000->140.82.112.5:443: read: connection reset by peer',
      'Get "https://api.github.com/user": dial tcp: i/o timeout',
      'net/http: TLS handshake timeout',
      'error connecting to api.github.com\ncheck your internet connection',
      'Get "https://api.github.com/user": unexpected EOF',
    ])('retries %s when retry is on', async (message) => {
      const run = vi
        .fn<() => Promise<string>>()
        .mockRejectedValueOnce(new Error(message))
        .mockResolvedValue('ok');

      const output = await ghApi(['x'], {
        environment: {},
        retry: true,
        run,
        sleep,
      });

      expect(output).toBe('ok');
      expect(run).toHaveBeenCalledTimes(2);
    });

    it('reads the reason from stderr', async () => {
      const error = Object.assign(new Error('Command failed'), {
        stderr: 'gh: HTTP 503 Service Unavailable',
      });
      const run = vi
        .fn<() => Promise<string>>()
        .mockRejectedValueOnce(error)
        .mockResolvedValue('ok');

      const output = await ghApi(['x'], {
        environment: {},
        retry: true,
        run,
        sleep,
      });

      expect(output).toBe('ok');
    });

    it('makes one attempt unless retry is on, since a write may not be safe to repeat', async () => {
      const run = vi
        .fn<() => Promise<string>>()
        .mockRejectedValue(new Error('gh: HTTP 502 Bad Gateway'));

      const result = ghApi(['x'], { environment: {}, run, sleep });

      await expect(result).rejects.toThrow('502');
      expect(run).toHaveBeenCalledTimes(1);
    });

    it.each([
      'gh: Not Found (HTTP 404)',
      'gh: Bad credentials (HTTP 401)',
      'gh: Resource not accessible by integration (HTTP 403)',
    ])('does not retry %s', async (message) => {
      const run = vi
        .fn<() => Promise<string>>()
        .mockRejectedValue(new Error(message));

      const result = ghApi(['x'], {
        environment: {},
        retry: true,
        run,
        sleep,
      });

      await expect(result).rejects.toThrow(message);
      expect(run).toHaveBeenCalledTimes(1);
    });
  });

  describe('ghGraphqlPages', () => {
    it('pages the query and returns one response per page', async () => {
      const run = vi.fn<() => Promise<string>>().mockResolvedValue('[{},{}]');

      const pages = await ghGraphqlPages(
        'query { a }',
        { owner: 'o' },
        { environment: {}, run, sleep },
      );

      expect(pages).toHaveLength(2);
      expect(run).toHaveBeenCalledWith(
        [
          'graphql',
          '--paginate',
          '--slurp',
          '-f',
          'query=query { a }',
          '-f',
          'owner=o',
        ],
        expect.anything(),
      );
    });

    it('retries a transient failure, since a query is safe to repeat', async () => {
      const run = vi
        .fn<() => Promise<string>>()
        .mockRejectedValueOnce(new Error('gh: HTTP 502 Bad Gateway'))
        .mockResolvedValue('[]');

      await ghGraphqlPages('query { a }', {}, { environment: {}, run, sleep });

      expect(run).toHaveBeenCalledTimes(2);
    });
  });
});
