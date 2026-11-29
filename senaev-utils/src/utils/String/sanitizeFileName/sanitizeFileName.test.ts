import {
    describe,
    expect,
    test,
} from 'vitest';

import { sanitizeFileName } from './sanitizeFileName';

describe('sanitizeFileName', () => {
    test('keeps letters, digits, dot, underscore and hyphen', () => {
        const sanitizeFileNameResult = sanitizeFileName('Ubuntu_24.04-LTS.torrent');

        expect(sanitizeFileNameResult).toBe('Ubuntu_24.04-LTS.torrent');
    });

    test('replaces spaces and punctuation', () => {
        const sanitizeFileNameResult = sanitizeFileName('my file (1).torrent');

        expect(sanitizeFileNameResult).toBe('my_file__1_.torrent');
    });

    test('replaces path separators, so the result stays a single segment', () => {
        const sanitizeFileNameResult = sanitizeFileName('../../etc/passwd');

        expect(sanitizeFileNameResult).toBe('.._.._etc_passwd');
    });

    test('replaces non-ascii characters', () => {
        const sanitizeFileNameResult = sanitizeFileName('Тест.torrent');

        expect(sanitizeFileNameResult).toBe('____.torrent');
    });

    test('leaves an empty string unchanged', () => {
        const sanitizeFileNameResult = sanitizeFileName('');

        expect(sanitizeFileNameResult).toBe('');
    });
});
