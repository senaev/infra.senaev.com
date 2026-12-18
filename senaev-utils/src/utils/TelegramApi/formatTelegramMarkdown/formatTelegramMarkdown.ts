/** Escape untrusted text for Telegram Rich Markdown (GFM), not legacy MarkdownV2. */
export function escapeTelegramMarkdown(text: string): string {
    return text.replace(/[\\`*_{}[\]()#+\-.!|><=~$]/gu, '\\$&');
}

/** Keep surrounding whitespace outside emphasis: CommonMark will not parse ** padded **. */
export function telegramBold(text: string): string {
    const match = /^(\s*)([\s\S]*?)(\s*)$/u.exec(text);
    const content = match?.[2];

    if (!match || !content) {
        return escapeTelegramMarkdown(text);
    }

    return `${match[1]}**${escapeTelegramMarkdown(content)}**${match[3]}`;
}

/** A CommonMark code span uses a delimiter longer than any run of backticks in the content. */
export function telegramCode(text: string): string {
    if (text.trim() === '') {
        return escapeTelegramMarkdown(text);
    }

    if (text.includes('\n')) {
        return telegramCodeBlock(text);
    }

    const matchAllResult = text.matchAll(/`+/gu);
    const sourceBuffer = Array.from(matchAllResult, ([run]) => run.length);
    const longest = Math.max(0, ...sourceBuffer);
    const fence = '`'.repeat(longest + 1);
    const padding = text.includes('`') || text.startsWith(' ') || text.endsWith(' ') ? ' ' : '';

    return `${fence}${padding}${text}${padding}${fence}`;
}

export function telegramCodeBlock(text: string): string {
    const matchAllResult = text.matchAll(/`+/gu);
    const sourceBuffer = Array.from(matchAllResult, ([run]) => run.length);
    const longest = Math.max(2, ...sourceBuffer);
    const fence = '`'.repeat(longest + 1);

    return `${fence}\n${text}\n${fence}`;
}

export function telegramLink({ text, url }: { text: string; url: string }): string {
    // No executable or untrusted schemes in a clickable Telegram URL.
    if (!/^(?:https?:\/\/|tg:\/\/|mailto:|tel:)/iu.test(url)) {
        return escapeTelegramMarkdown(text);
    }

    // encodeURI escapes '%' even in existing percent escapes. Restore valid %XX triplets.
    const encodedUrl = encodeURI(url)
        .replace(/%25([0-9a-f]{2})/giu, '%$1')
        .replaceAll('(', '%28')
        .replaceAll(')', '%29');

    return `[${escapeTelegramMarkdown(text)}](${encodedUrl})`;
}

/**
 * Telegram shows Rich Markdown paragraphs with no gap between them. A paragraph of only a
 * zero-width space renders as one empty line; a non-breaking space renders as nothing and
 * `<br>` as two lines (checked in Telegram on 2026-12-18).
 */
export const TELEGRAM_EMPTY_LINE = '​';

/** Paragraphs with a visible empty line between each two of them. */
export function telegramSpacedParagraphs(paragraphs: string[]): string {
    return paragraphs.join(`\n\n${TELEGRAM_EMPTY_LINE}\n\n`);
}

/** Rich Markdown has no pure-Markdown collapsible syntax; its supported details block does. */
export function telegramExpandableBlockquote(lines: string[]): string {
    return `<details><summary>Details</summary>\n\n${lines.map(escapeTelegramMarkdown).join('  \n')}\n</details>`;
}
