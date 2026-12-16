// Replies in the Slack thread of the audit's post about the issues the autofix PR covers.
//   node .github/scripts/audit-autofix/audit-slack-reply.mts --kind opened|done|stopped --branch audit-autofix
//     [--outcome <name>] [--status-url <url>]
// Needs GH_TOKEN, GITHUB_REPOSITORY and SLACK_BOT_TOKEN. Never fatal: Slack is only a notification.
import { argValue, jsonLines } from '../shared/cli.mts';
import { ghApi, headRefFilter } from '../shared/gh-api.mts';
import { BY_AUDIT_BOT, mentionedIssues } from './lib/audit-autofix.mts';
import { openAuditIssueNumbers } from './lib/audit-issues.mts';
import {
  buildReply,
  groupMention,
  newestThread,
  postSlackMessage,
} from './lib/audit-slack.mts';
import type { ReplyInput } from './lib/audit-slack.mts';
import { currentRepo } from './lib/repository.mts';

async function main(): Promise<void> {
  const token = process.env.SLACK_BOT_TOKEN;
  const repo = currentRepo();
  const branch = argValue('--branch') ?? 'audit-autofix';
  if (!token) {
    console.log('SLACK_BOT_TOKEN is not set; no Slack reply sent.');
    return;
  }

  const [pr] = jsonLines<{ number: number; url: string; body: string }>(
    ghApi(`repos/${repo}/pulls?state=open&per_page=100`, {
      paginate: true,
      jq: headRefFilter(branch, '{number, url: .html_url, body} | tojson'),
    }),
  );
  if (!pr) {
    console.log(`No open PR for ${branch}; no Slack reply sent.`);
    return;
  }

  // The PR body is the agent's text, so only the audit bot's own issues and comments count.
  const botIssues = openAuditIssueNumbers(repo);
  const issues = [...mentionedIssues(pr.body ?? '')]
    .filter((number) => botIssues.has(number))
    .map((number) => ({
      number,
      comments: jsonLines<string>(
        ((): string => {
          try {
            return ghApi(`repos/${repo}/issues/${number}/comments`, {
              paginate: true,
              jq: `.[] | ${BY_AUDIT_BOT} | .body | tojson`,
            });
          } catch {
            return '';
          }
        })(),
      ),
    }));
  const thread = newestThread(issues);
  if (!thread) {
    console.log('No issue in the PR has a Slack thread; no Slack reply sent.');
    return;
  }

  const kind = (argValue('--kind') ?? 'opened') as ReplyInput['kind'];
  const group = process.env.AUDIT_SLACK_GROUP ?? '';
  const mention =
    kind === 'stopped' && group.length > 0
      ? await groupMention(token, group, repo)
      : undefined;
  const text = buildReply({
    kind,
    prNumber: pr.number,
    prUrl: pr.url,
    outcome: argValue('--outcome'),
    statusUrl: argValue('--status-url'),
    mention,
  });
  const result = await postSlackMessage(token, {
    channel: thread.channel,
    threadTs: thread.ts,
    text,
  });
  console.log(
    result.ok
      ? `Replied in the Slack thread of issue #${thread.issue}.`
      : `::warning::Slack reply failed: ${result.error ?? 'unknown error'}`,
  );
}

main().catch((error: unknown) => {
  console.log(
    `::warning::Slack reply failed: ${error instanceof Error ? error.message : String(error)}`,
  );
});
