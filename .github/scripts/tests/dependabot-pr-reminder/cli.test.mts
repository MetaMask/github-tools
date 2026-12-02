import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);

const SCRIPT = fileURLToPath(
  new URL('../../dependabot-pr-reminder/cli.mts', import.meta.url),
);

describe('cli', () => {
  it('stops with a message when the required settings are missing', async () => {
    const run = execFileAsync(process.execPath, [SCRIPT], {
      env: { PATH: process.env.PATH },
    });

    await expect(run).rejects.toMatchObject({
      stderr: expect.stringContaining('are required'),
    });
  });
});
