import {
    describe, expect, it,
} from 'vitest';

import {
    escapeTelegramMarkdown, telegramBold, telegramCode, telegramCodeBlock,
    telegramExpandableBlockquote, telegramLink, telegramWrappingCode,
} from './formatTelegramMarkdown';

describe('formatTelegramMarkdown', () => {
    it('escapes user text, including GFM block and inline delimiters', () => {
        const escapeTelegramMarkdownResult = escapeTelegramMarkdown('A *[test](x) | # <b> $10 \\');

        expect(escapeTelegramMarkdownResult).toBe('A \\*\\[test\\]\\(x\\) \\| \\# \\<b\\> \\$10 \\\\');
        const telegramBoldResult = telegramBold('a * b');

        expect(telegramBoldResult).toBe('**a \\* b**');
    });

    it('keeps whitespace outside bold formatting and avoids empty emphasis', () => {
        const telegramBoldResult4 = telegramBold(' leading and trailing ');

        expect(telegramBoldResult4).toBe(' **leading and trailing** ');
        const telegramBoldResult3 = telegramBold('  *hello*\t');

        expect(telegramBoldResult3).toBe('  **\\*hello\\***\t');
        const telegramBoldResult2 = telegramBold('   ');

        expect(telegramBoldResult2).toBe('   ');
        const telegramBoldResult = telegramBold('');

        expect(telegramBoldResult).toBe('');
    });

    it('preserves backticks and punctuation within code spans and fences', () => {
        const telegramCodeResult6 = telegramCode('npm run build');

        expect(telegramCodeResult6).toBe('`npm run build`');
        const telegramCodeResult = telegramCode('');

        expect(telegramCodeResult).toBe('');
        const telegramCodeResult2 = telegramCode('   ');

        expect(telegramCodeResult2).toBe('   ');
        const telegramCodeResult3 = telegramCode(' a ');

        expect(telegramCodeResult3).toBe('`  a  `');
        const telegramCodeResult4 = telegramCode('a`b');

        expect(telegramCodeResult4).toBe('`` a`b ``');
        const telegramCodeResult5 = telegramCode('a\nb');

        expect(telegramCodeResult5).toBe('```\na\nb\n```');
        const telegramCodeBlockResult = telegramCodeBlock('a```b');

        expect(telegramCodeBlockResult).toBe('````\na```b\n````');
    });

    it('shows multi-line code as one code span per line with hard line breaks', () => {
        const wrappingCode = telegramWrappingCode('echo a; ls\n  cat `x`\n\nexit');

        expect(wrappingCode).toBe('`echo a; ls`  \n``   cat `x` ``  \n  \n`exit`');
    });

    it('keeps whitespace-only lines as code in wrapping code', () => {
        const wrappingCode = telegramWrappingCode('cat <<EOF\n   \nEOF');

        expect(wrappingCode).toBe('`cat <<EOF`  \n`   `  \n`EOF`');
    });

    it('escapes link labels and parentheses in URL, and rejects unsafe schemes', () => {
        const telegramLinkResult2 = telegramLink({
            text: '[open]',
            url: 'https://example.com/a(b)?x=1&y=2',
        });

        expect(telegramLinkResult2)
            .toBe('[\\[open\\]](https://example.com/a%28b%29?x=1&y=2)');
        const telegramLinkResult3 = telegramLink({
            text: 'already escaped',
            url: 'https://example.com/a%20b/%2F/%2520',
        });

        expect(telegramLinkResult3).toBe('[already escaped](https://example.com/a%20b/%2F/%2520)');
        const telegramLinkResult4 = telegramLink({
            text: 'unescaped percent',
            url: 'https://example.com/100% finished',
        });

        expect(telegramLinkResult4).toBe('[unescaped percent](https://example.com/100%25%20finished)');
        const telegramLinkResult = telegramLink({
            text: 'open',
            url: 'javascript:alert(1)',
        });

        expect(telegramLinkResult).toBe('open');
    });

    it('renders collapsible details in rich Markdown without parsing untrusted input', () => {
        const telegramExpandableBlockquoteResult = telegramExpandableBlockquote([
            'first * line',
            '<img>',
        ]);

        expect(telegramExpandableBlockquoteResult).toBe('<details><summary>Details</summary>\n\nfirst \\* line  \n\\<img\\>\n</details>');
    });
});
