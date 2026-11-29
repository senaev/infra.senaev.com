import {
    describe, expect, it, vi,
} from 'vitest';

import { type ExtractedLink, extractLinks } from './extractLinks';
import * as markdown from './parseMarkdown';

function only(content: string): ExtractedLink {
    const links = extractLinks(content);

    expect(links).toHaveLength(1);

    return links[0] as ExtractedLink;
}

describe('extractLinks', () => {
    it('skips Markdown parsing for large plain text without link candidates', () => {
        const parse = vi.spyOn(markdown, 'parseMarkdown');

        try {
            const repeatResult = 'x'.repeat(5 * 1024 * 1024 + 1);
            const links = extractLinks(repeatResult);

            expect(links).toEqual([]);
            expect(parse).not.toHaveBeenCalled();
        } finally {
            parse.mockRestore();
        }
    });

    it.each([
        'https://example.com',
        'www.example.com',
        'WWW.example.com',
        'person@example.com',
        '<https://example.com>',
    ])('preserves GFM autolinks without Markdown brackets: %s', (content) => {
        const links = extractLinks(content);

        expect(links).toHaveLength(1);
    });

    it('reads a plain wikilink', () => {
        const onlyResult = only('See [[My Note]] here');

        expect(onlyResult).toEqual({
            kind: 'wikilink',
            embed: false,
            raw: '[[My Note]]',
            offset: 4,
            line: 1,
            target: 'My Note',
            subpath: null,
            displayText: null,
            externalUrl: null,
        });
    });

    it('splits the display alias off a wikilink', () => {
        const onlyResult = only('[[@luli|Luli]]');

        expect(onlyResult).toMatchObject({
            target: '@luli',
            displayText: 'Luli',
        });
    });

    it('reads an escaped pipe in a table as the alias separator', () => {
        const onlyResult = only('| [[Note\\|Alias]] |');

        expect(onlyResult).toMatchObject({
            target: 'Note',
            displayText: 'Alias',
        });
    });

    it('reads heading references, including nested headings', () => {
        const onlyResult = only('[[Note#Plans]]');

        expect(onlyResult).toMatchObject({
            target: 'Note',
            subpath: {
                type: 'heading',
                value: 'Plans',
            },
        });
        expect(only('[[Note#Week 3#Notes]]').subpath).toEqual({
            type: 'heading',
            value: 'Week 3 > Notes',
        });
    });

    it('reads block references', () => {
        const onlyResult = only('[[Note#^abc123|quote]]');

        expect(onlyResult).toMatchObject({
            target: 'Note',
            subpath: {
                type: 'block',
                value: 'abc123',
            },
            displayText: 'quote',
        });
    });

    it('reads a link to a heading in the same note with an empty target', () => {
        const onlyResult = only('[[#Plans]]');

        expect(onlyResult).toMatchObject({
            target: '',
            subpath: {
                type: 'heading',
                value: 'Plans',
            },
        });
    });

    it('marks embeds, for wikilinks and Markdown images', () => {
        const onlyResult = only('![[daily_note_stream]]');

        expect(onlyResult).toMatchObject({
            kind: 'wikilink',
            embed: true,
            target: 'daily_note_stream',
        });
        const onlyResult2 = only('![photo](_Resources/photo%201.png)');

        expect(onlyResult2).toMatchObject({
            kind: 'markdown',
            embed: true,
            target: '_Resources/photo 1.png',
        });
    });

    it('decodes Markdown link paths and splits the heading off', () => {
        const onlyResult = only('[plans](../Some%20Note.md#Next%20year)');

        expect(onlyResult).toMatchObject({
            kind: 'markdown',
            embed: false,
            target: '../Some Note.md',
            subpath: {
                type: 'heading',
                value: 'Next year',
            },
            externalUrl: null,
        });
    });

    it('marks external links and keeps their URL untouched', () => {
        const onlyResult = only('[site](https://senaev.com/a#b)');

        expect(onlyResult).toMatchObject({
            kind: 'markdown',
            target: 'https://senaev.com/a#b',
            subpath: null,
            externalUrl: 'https://senaev.com/a#b',
        });
    });

    it('reads reference-style link definitions', () => {
        const mappedItems = extractLinks('[text][ref]\n\n[ref]: other.md').map((link) => {
            return link.target;
        });

        expect(mappedItems).toEqual(['other.md']);
    });

    it('ignores links in code blocks and inline code', () => {
        const content = [
            '`[[Inline]]`',
            '',
            '```',
            '[[Fenced]]',
            '[x](fenced.md)',
            '```',
            '',
            '[[Real]]',
        ].join('\n');

        const mappedItems = extractLinks(content).map((link) => {
            return link.target;
        });

        expect(mappedItems).toEqual(['Real']);
    });

    it('counts links in frontmatter properties, as Obsidian does', () => {
        const content = '---\nauthor: "[[@senaev]]"\n---\n# Title\n';

        const onlyResult = only(content);

        expect(onlyResult).toMatchObject({
            target: '@senaev',
            line: 2,
        });
    });

    it('reports line numbers and keeps the order of the note', () => {
        const content = '# A\n\n[b](b.md) and [[c]]\n\n[[d]]\n';

        const mappedItems = extractLinks(content).map((link) => {
            return [
                link.target,
                link.line,
            ];
        });

        expect(mappedItems).toEqual([
            [
                'b.md',
                3,
            ],
            [
                'c',
                3,
            ],
            [
                'd',
                5,
            ],
        ]);
    });
});
