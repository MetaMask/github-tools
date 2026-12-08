/**
 * A Slack Block Kit block with a text object.
 *
 * @property type - The block type, such as `section`.
 * @property text - The text shown in the block.
 * @property text.type - The text format, such as `mrkdwn`.
 * @property text.text - The text itself.
 */
export type SlackBlock = {
  type: string;
  text: { type: string; text: string };
};

/** Slack rejects section text over 3000 characters, so stay under it. */
export const MAX_SECTION_LENGTH = 2800;

/**
 * Escapes text so it can be safely used in Slack. Slack treats `&`, `<` and `>`
 * as markup.
 *
 * @param text - The text to escape.
 * @returns The escaped text.
 */
export function escapeForSlack(text: string): string {
  return text
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;');
}

/**
 * Escapes the text and cuts it so the escaped text is at most `maxLength`. It
 * goes by code point and escapes each one whole, so a cut can't land inside an
 * entity like `&amp;` or an emoji.
 *
 * @param text - The text to escape and cut.
 * @param maxLength - The most characters the escaped text may have.
 * @returns The escaped text, ending in `…` when it was cut.
 */
export function escapeAndTruncate(text: string, maxLength: number): string {
  if (maxLength <= 0) {
    return '';
  }
  const escaped = escapeForSlack(text);
  if (escaped.length <= maxLength) {
    return escaped;
  }
  let result = '';
  for (const character of text) {
    const next = escapeForSlack(character);
    if (result.length + next.length > maxLength - 1) {
      break;
    }
    result += next;
  }
  return `${result}…`;
}

/**
 * Builds a Slack section block.
 *
 * @param text - The text to put in the section.
 * @returns The section block.
 */
export function buildSection(text: string): SlackBlock {
  return { type: 'section', text: { type: 'mrkdwn', text } };
}
