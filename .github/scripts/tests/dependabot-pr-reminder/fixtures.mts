import type { buildSlackPayload } from '../../dependabot-pr-reminder/slack-payload.mts';
import type { PullRequest } from '../../dependabot-pr-reminder/types.mts';

export function pr(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    number: 1,
    title: 'Bump foo from 1.0.0 to 1.0.1',
    url: 'https://github.com/MetaMask/example/pull/1',
    requestedTeams: [],
    ciState: 'unknown',
    ...overrides,
  };
}

type Block = ReturnType<typeof buildSlackPayload>['blocks'][number];

export function sectionText(block: Block | undefined): string {
  return block && 'text' in block ? block.text.text : '';
}
