import { describe, expect, it, vi } from 'vitest';

import { retryTransient } from '../shared/octokit.mts';

const sleep = async (): Promise<void> => undefined;

function failure(status: number | undefined, message = 'failed'): Error {
  return Object.assign(new Error(message), { status });
}

describe('octokit', () => {
  describe('retryTransient', () => {
    it.each([429, 500, 502, 503])(
      'retries a status %i error',
      async (status) => {
        const request = vi
          .fn<() => Promise<string>>()
          .mockRejectedValueOnce(failure(status))
          .mockResolvedValue('ok');

        const result = await retryTransient(request, sleep);

        expect(result).toBe('ok');
        expect(request).toHaveBeenCalledTimes(2);
      },
    );

    it('retries a 403 that is a rate limit', async () => {
      const request = vi
        .fn<() => Promise<string>>()
        .mockRejectedValueOnce(failure(403, 'API rate limit exceeded'))
        .mockResolvedValue('ok');

      const result = await retryTransient(request, sleep);

      expect(result).toBe('ok');
      expect(request).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['a 401', failure(401)],
      ['a 404', failure(404)],
      ['a 403 that is not a rate limit', failure(403, 'Forbidden')],
      ['an error with no status', failure(undefined)],
    ])('does not retry %s', async (_name, error) => {
      const request = vi.fn<() => Promise<string>>().mockRejectedValue(error);

      const result = retryTransient(request, sleep);

      await expect(result).rejects.toBe(error);
      expect(request).toHaveBeenCalledTimes(1);
    });

    it('gives up after three attempts', async () => {
      const request = vi
        .fn<() => Promise<string>>()
        .mockRejectedValue(failure(502));

      const result = retryTransient(request, sleep);

      await expect(result).rejects.toThrow('failed');
      expect(request).toHaveBeenCalledTimes(3);
    });
  });
});
