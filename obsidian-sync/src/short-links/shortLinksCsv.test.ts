import {
    describe, expect, it,
} from 'vitest';

import {
    appendShortLinkRow, isAllowedShortLinkTarget, parseShortLinksCsv,
} from './shortLinksCsv';

describe('isAllowedShortLinkTarget', () => {
    it.each([
        'https://senaev.com/cv',
        'http://example.com',
    ])('allows %s', (url) => {
        const isAllowedShortLinkTargetResult = isAllowedShortLinkTarget(url);

        expect(isAllowedShortLinkTargetResult).toBe(true);
    });

    it.each([
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'file:///etc/passwd',
        'ftp://example.com',
        'senaev.com',
        '',
    ])('refuses %s', (url) => {
        const isAllowedShortLinkTargetResult = isAllowedShortLinkTarget(url);

        expect(isAllowedShortLinkTargetResult).toBe(false);
    });
});

describe('parseShortLinksCsv', () => {
    it('reads the id and url columns by name, keeps other columns, and skips bad rows', () => {
        const joinResult = [
            '\uFEFFcomment,url,id',
            'CV,https://senaev.com/cv,1bxsl9',
            '"a, b",javascript:alert(1),bad001',
            ',https://example.com,',
            '',
            'quoted,"https://example.com/?a=1,2",q1',
            '',
        ].join('\r\n');
        const table = parseShortLinksCsv(joinResult);

        expect(table.headers).toEqual([
            'comment',
            'url',
            'id',
        ]);
        expect(table.links).toEqual(new Map([
            [
                '1bxsl9',
                'https://senaev.com/cv',
            ],
            [
                'q1',
                'https://example.com/?a=1,2',
            ],
        ]));
    });

    it('reads an empty file as an empty table', () => {
        expect(parseShortLinksCsv('').links.size).toBe(0);
    });

    it('refuses a table without the id and url columns', () => {
        expect(() => {
            return parseShortLinksCsv('name,link\na,https://example.com\n');
        }).toThrow('"id" and "url" columns');
    });
});

describe('appendShortLinkRow', () => {
    it('writes the header row into an empty file', () => {
        const appendShortLinkRowResult = appendShortLinkRow('', [
            'id',
            'url',
        ], 'abc123', 'https://example.com');

        expect(appendShortLinkRowResult).toBe('id,url\nabc123,https://example.com\n');
    });

    it('puts the values in the columns of the file, keeps its line ending, and adds a missing one', () => {
        const content = 'url,note, Id\r\nhttps://a.com,x,a1';
        const { headers } = parseShortLinksCsv(content);

        const appendShortLinkRowResult = appendShortLinkRow(content, headers, 'b2', 'https://b.com/?q=1,2');

        expect(appendShortLinkRowResult).toBe('url,note, Id\r\nhttps://a.com,x,a1\r\n"https://b.com/?q=1,2",,b2\r\n');
    });
});
