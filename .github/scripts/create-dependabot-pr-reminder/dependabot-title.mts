import { escapeForSlack } from '../shared/slack-blocks.mts';

/**
 * Matches `chore(deps-dev): bump foo from 1.0.0 to 2.0.0` and
 * `chore(deps): bump the foo group across 1 directory with 7 updates`. The
 * scope is captured to tell `deps-dev` from `deps`.
 */
const PREFIX = String.raw`(?:[a-z]+(?:\(([^)]*)\))?!?:\s*)?`;
const PACKAGE = new RegExp(
  `^${PREFIX}bump\\s+(\\S+)\\s+from\\s+(\\S+)\\s+to\\s+(\\S+?)(?:\\s+in\\s.*)?$`,
  'iu',
);
const GROUP = new RegExp(
  `^${PREFIX}bump\\s+the\\s+(\\S+)\\s+group(?:\\s+(?:across\\s+\\d+\\s+director(?:y|ies)|in\\s+\\S+))?\\s+with\\s+(\\d+)\\s+updates?$`,
  'iu',
);

const code = (value: string): string =>
  `\`${escapeForSlack(value).replaceAll('`', "'")}\``;

/**
 * Shortens a Dependabot title to `foo 1.0.0 → 2.0.0`.
 *
 * @param title - The pull request title.
 * @returns The short description, or `undefined` if the title isn't a Dependabot one.
 */
export function describeUpdate(title: string): string | undefined {
  const [, scope, name, from, to] = PACKAGE.exec(title.trim()) ?? [];
  if (name && from && to) {
    return `${code(name)} ${escapeForSlack(from)} → ${escapeForSlack(to)}${scope?.includes('dev') ? ' (dev)' : ''}`;
  }

  const [, , group, count] = GROUP.exec(title.trim()) ?? [];
  if (group && count) {
    return `${code(group)} group, ${count} ${count === '1' ? 'update' : 'updates'}`;
  }

  return undefined;
}
