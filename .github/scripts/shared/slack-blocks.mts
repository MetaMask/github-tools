export type SlackBlock = {
  type: string;
  text: { type: string; text: string };
};

// Slack rejects section text over 3000 characters and messages over 50 blocks.
export const MAX_SECTION_LENGTH = 2800;
export const MAX_BLOCKS = 50;

export function escapeSlack(text: string): string {
  return text
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;');
}

// Cut text before escaping or putting it in a link, so a cut can't land inside
// an entity like `&amp;` or a `<url|label>` link.
export function truncateText(text: string, maxLength: number): string {
  return text.length > maxLength
    ? `${text.slice(0, Math.max(maxLength - 1, 0))}…`
    : text;
}

export function section(text: string): SlackBlock {
  return { type: 'section', text: { type: 'mrkdwn', text } };
}
