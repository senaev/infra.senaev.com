import {
    describe, expect, it,
} from 'vitest';

import {
    addShortLink, createShortLinksDatabase, isAllowedShortLinkTarget, readShortLinks,
} from './shortLinksDatabase';

describe('isAllowedShortLinkTarget', () => {
    it.each([
        'https://senaev.com/cv',
        'http://example.com',
    ])('allows %s', (url) => {
        const isAllowed = isAllowedShortLinkTarget(url);

        expect(isAllowed).toBe(true);
    });

    it.each([
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'file:///etc/passwd',
        'ftp://example.com',
        'senaev.com',
        '',
    ])('refuses %s', (url) => {
        const isAllowed = isAllowedShortLinkTarget(url);

        expect(isAllowed).toBe(false);
    });
});

describe('short links database', () => {
    it('reads the added links, and skips a target that is not allowed', () => {
        const empty = createShortLinksDatabase();
        const withLink = addShortLink(empty, {
            id: 'a1',
            url: 'https://example.com/?a=1,2',
        });
        const withBadLink = addShortLink(withLink, {
            id: 'bad001',
            url: 'javascript:alert(1)',
        });
        const links = readShortLinks(withBadLink);

        expect(links).toEqual(new Map([
            [
                'a1',
                'https://example.com/?a=1,2',
            ],
        ]));
    });

    it('refuses an id that is taken', () => {
        const link = {
            id: 'a1',
            url: 'https://example.com',
        };
        const empty = createShortLinksDatabase();
        const image = addShortLink(empty, link);

        expect(() => addShortLink(image, link)).toThrow('UNIQUE constraint failed: short_links.id');
    });
});
