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
 * A line of only a zero-width space. Telegram drops an empty line and a non-breaking space,
 * but shows this one as an empty line (checked in Telegram on 2026-12-18).
 */
export const TELEGRAM_EMPTY_LINE = '​';

/**
 * One paragraph whose lines are separated by exactly one visible empty line: hard breaks
 * (two trailing spaces) around a zero-width-space line. Separate paragraphs with a
 * zero-width-space paragraph between them show about two empty lines instead.
 */
export function telegramSpacedLines(lines: string[]): string {
    return lines.join(`  \n${TELEGRAM_EMPTY_LINE}  \n`);
}

/** A rich message holds up to 32768 characters; keep a margin, as the public proxy does. */
export const TELEGRAM_RICH_MESSAGE_MAX_LENGTH = 32_000;

/** Telegram Markdown joins lines that end with a plain newline; two spaces make a line break. */
export const TELEGRAM_LINE_BREAK = '  \n';

/**
 * Rich Markdown has no pure-Markdown collapsible syntax; its supported details block does.
 * `summary` is the line that is always visible.
 */
export function telegramExpandableBlockquote(summary: string, lines: string[]): string {
    const escapedLines = lines.map(escapeTelegramMarkdown);

    return `<details><summary>${escapeTelegramMarkdown(summary)}</summary>\n\n${escapedLines.join(TELEGRAM_LINE_BREAK)}\n</details>`;
}
