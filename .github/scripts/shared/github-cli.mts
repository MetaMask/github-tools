import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { retry } from './retry.mts';

const execFileAsync = promisify(execFile);

export type GhOptions = {
  /** Used as `GH_TOKEN` instead of the one in `environment`. */
  token?: string | undefined;
  environment: NodeJS.ProcessEnv;
  /** Retry transient failures. Only for requests that are safe to repeat. */
  retry?: boolean;
  /** Replaced in tests. */
  run?: (args: string[], environment: NodeJS.ProcessEnv) => Promise<string>;
  /** Replaced in tests. */
  sleep?: (milliseconds: number) => Promise<void>;
};

// Only retry what can succeed later. A 401, 403 or 404 can't, and retrying
// would only use up the rate limit. These are the messages `gh` prints.
const TRANSIENT_ERROR =
  /\bHTTP (?:429|500|502|503|504)\b|rate limit|connection (?:refused|reset by peer)|i\/o timeout|TLS handshake timeout|error connecting to|unexpected EOF/iu;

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
  {
    token,
    environment,
    retry: shouldRetry = false,
    run = runGhApi,
    sleep,
  }: GhOptions,
): Promise<string> {
  const env = token ? { ...environment, GH_TOKEN: token } : environment;
  return await retry(async () => await run(args, env), {
    maxAttempts: shouldRetry ? 3 : 1,
    delayMilliseconds: 2_000,
    shouldRetry: isTransient,
    sleep,
  });
}

// Runs a read only query that takes `$endCursor`, and returns one response per
// page. It is retried, since repeating a query is safe.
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
    { ...options, retry: true },
  );
  return JSON.parse(output) as Response[];
}
