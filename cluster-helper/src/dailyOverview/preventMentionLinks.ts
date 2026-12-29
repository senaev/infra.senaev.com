/** Telegram links every `@username`; a word joiner after the `@` keeps it plain text. */
const WORD_JOINER = '⁠';

/** Not the `@` of an email address or inside a URL: they must stay as they are. */
const MENTION_START = /(?<![\p{L}\p{N}/.=_-])@/gu;

export function preventMentionLinks(text: string): string {
    return text.replaceAll(MENTION_START, `@${WORD_JOINER}`);
}
