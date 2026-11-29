import {
    describe, expect, it,
} from 'vitest';

import { replaceWikiLinksWithHighlights } from './replaceWikiLinksWithHighlights';

describe('replaceWikiLinksWithHighlights', () => {
    it('highlights note names, aliases and subpaths without changing surrounding Markdown', () => {
        const replaceWikiLinksWithHighlightsResult = replaceWikiLinksWithHighlights('**See** [[Note]] and [[path/Note#Heading| Display text ]] or [[Note#^block]].');

        expect(replaceWikiLinksWithHighlightsResult)
            .toBe('**See** ==Note== and ==Display text== or ==Note#^block==.');
    });

    it('preserves inline, fenced and indented code containing wikilinks', () => {
        const code = [
            '`[[inline]]`',
            '```ts',
            'const note = "[[fenced]]";',
            '```',
            '',
            '~~~',
            '[[tilde]]',
            '~~~',
            '',
            '    [[indented]]',
        ].join('\n');

        const replaceWikiLinksWithHighlightsResult = replaceWikiLinksWithHighlights(`${code}\n\n[[Outside]]`);

        expect(replaceWikiLinksWithHighlightsResult).toBe(`${code}\n\n==Outside==`);
    });

    it('keeps embeds and external links unchanged', () => {
        const replaceWikiLinksWithHighlightsResult = replaceWikiLinksWithHighlights('![[photo.png]] [site](https://example.com) [[Note|Alias]]');

        expect(replaceWikiLinksWithHighlightsResult)
            .toBe('![[photo.png]] [site](https://example.com) ==Alias==');
    });

    it('escapes formatting in labels and preserves unicode and repeated links', () => {
        const replaceWikiLinksWithHighlightsResult = replaceWikiLinksWithHighlights('[[Note|a*b==c]] [[Фёдор]] [[Фёдор]]');

        expect(replaceWikiLinksWithHighlightsResult)
            .toBe('==a\\*b\\=\\=c== ==Фёдор== ==Фёдор==');
    });

    it('does not nest a highlight inside a highlight that the note already has', () => {
        const replaceWikiLinksWithHighlightsResult = replaceWikiLinksWithHighlights('==[[@fedya]]==\n- ==Go with [[Note|Pasha]] and [[Anna]]== then [[Later]]');

        expect(replaceWikiLinksWithHighlightsResult)
            .toBe('==@fedya==\n- ==Go with Pasha and Anna== then ==Later==');
    });

    it('ignores escaped highlight markers when checking for an open highlight', () => {
        const replaceWikiLinksWithHighlightsResult = replaceWikiLinksWithHighlights('a \\== b [[Note]]');

        expect(replaceWikiLinksWithHighlightsResult)
            .toBe('a \\== b ==Note==');
    });

    it('ignores highlight markers inside inline code when checking for an open highlight', () => {
        const replaceWikiLinksWithHighlightsResult = replaceWikiLinksWithHighlights('`a == b` [[Note]]');

        expect(replaceWikiLinksWithHighlightsResult)
            .toBe('`a == b` ==Note==');
    });

    it('keeps the highlight of a link after an unmatched highlight marker', () => {
        const replaceWikiLinksWithHighlightsResult = replaceWikiLinksWithHighlights('a == b; see [[Note]]');

        expect(replaceWikiLinksWithHighlightsResult)
            .toBe('a == b; see ==Note==');
    });

    it('keeps the line breaks of a multi-line Markdown link when checking for an open highlight', () => {
        const replaceWikiLinksWithHighlightsResult = replaceWikiLinksWithHighlights('==prefix [site\nname](https://example.com) [[Note]]');

        expect(replaceWikiLinksWithHighlightsResult)
            .toBe('==prefix [site\nname](https://example.com) ==Note==');
    });
});
