import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { retry } from './retry.mts';

const execFileAsync = promisify(execFile);

export type GhOptions = {
  /** Used as `GH_TOKEN` instead of the one in `environment`. */
  token?: string | undefined;
  environment: NodeJS.ProcessEnv;
  /** Replaced in tests. */
  run?: (args: string[], environment: NodeJS.ProcessEnv) => Promise<string>;
  /** Replaced in tests. */
  sleep?: (milliseconds: number) => Promise<void>;
};

// Only retry what can succeed later. A 401, 403 or 404 can't, and retrying
// would only use up the rate limit.
const TRANSIENT_ERROR =
  /\bHTTP (?:429|500|502|503|504)\b|rate limit|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENETUNREACH|ETIMEDOUT|socket hang up/iu;

function isTransient(error: unknown): boolean {
  const { stderr } = error as { stderr?: unknown };
  return TRANSIENT_ERROR.test(
    `${String(error)}\n${typeof stderr === 'string' ? stderr : ''}`,
  );
}

async function runGhApi(
  args: string[],
  environment: NodeJS.ProcessEnv,
): Promise<string> {
  const { stdout } = await execFileAsync('gh', ['api', ...args], {
    env: environment,
    maxBuffer: 100 * 1024 * 1024,
  });
  return stdout;
}

export async function ghApi(
  args: string[],
  { token, environment, run = runGhApi, sleep }: GhOptions,
): Promise<string> {
  const env = token ? { ...environment, GH_TOKEN: token } : environment;
  return await retry(async () => await run(args, env), {
    maxAttempts: 3,
    delayMilliseconds: 2_000,
    shouldRetry: isTransient,
    sleep,
  });
}

// Runs a query that takes `$endCursor`, and returns one response per page.
export async function ghGraphqlPages<Response>(
  query: string,
  variables: Record<string, string>,
  options: GhOptions,
): Promise<Response[]> {
  const output = await ghApi(
    [
      'graphql',
      '--paginate',
      '--slurp',
      '-f',
      `query=${query}`,
      ...Object.entries(variables).flatMap(([key, value]) => [
        '-f',
        `${key}=${value}`,
      ]),
    ],
    options,
  );
  return JSON.parse(output) as Response[];
}
