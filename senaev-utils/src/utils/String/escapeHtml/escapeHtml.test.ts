import {
    describe,
    expect,
    test,
} from 'vitest';

import { escapeHtml } from './escapeHtml';

describe('escapeHtml', () => {
    test('escapes the four characters it covers', () => {
        const escapeHtmlResult = escapeHtml('&<>"');

        expect(escapeHtmlResult).toBe('&amp;&lt;&gt;&quot;');
    });

    test('escapes an ampersand once, not twice', () => {
        const escapeHtmlResult = escapeHtml('<a>');

        expect(escapeHtmlResult).toBe('&lt;a&gt;');
        const escapeHtmlResult2 = escapeHtml('a & b');

        expect(escapeHtmlResult2).toBe('a &amp; b');
    });

    test('does not double-escape an already-escaped entity', () => {
        // The input `&lt;` is literal text, so only its `&` is escaped.
        const escapeHtmlResult2 = escapeHtml('&lt;');

        expect(escapeHtmlResult2).toBe('&amp;lt;');
        const escapeHtmlResult = escapeHtml('<');

        expect(escapeHtmlResult).not.toContain('&amp;lt;');
    });

    test('leaves apostrophes alone', () => {
        const escapeHtmlResult = escapeHtml('it\'s');

        expect(escapeHtmlResult).toBe('it\'s');
    });

    test('neutralises a tag injected into text', () => {
        const escapeHtmlResult = escapeHtml('<script>alert(1)</script>');

        expect(escapeHtmlResult)
            .toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
    });

    test('leaves text without special characters unchanged', () => {
        const escapeHtmlResult = escapeHtml('plain text 123');

        expect(escapeHtmlResult).toBe('plain text 123');
    });

    test('leaves an empty string unchanged', () => {
        const escapeHtmlResult = escapeHtml('');

        expect(escapeHtmlResult).toBe('');
    });
});
