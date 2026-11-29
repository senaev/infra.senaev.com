import {
    describe, expect, it,
} from 'vitest';

import { normalizeAbsolutePath } from './fileAccess';

describe('normalizeAbsolutePath', () => {
    it('normalizes an absolute path and removes a trailing "/"', () => {
        const normalizeAbsolutePathResult = normalizeAbsolutePath('/', 'path');

        expect(normalizeAbsolutePathResult).toBe('/');
        const normalizeAbsolutePathResult4 = normalizeAbsolutePath('//a//b/', 'path');

        expect(normalizeAbsolutePathResult4).toBe('/a/b');
        const normalizeAbsolutePathResult2 = normalizeAbsolutePath('/a/../..', 'path');

        expect(normalizeAbsolutePathResult2).toBe('/');
        const normalizeAbsolutePathResult3 = normalizeAbsolutePath('/a/./b', 'path');

        expect(normalizeAbsolutePathResult3).toBe('/a/b');
    });

    it('rejects a relative path, an empty path and a NUL character', () => {
        for (const input of [
            'a/b',
            '',
            '/a\0/b',
        ]) {
            const expectedObject = expect.objectContaining({
                code: 'invalid_arguments',
                message: expect.stringContaining('"path"'),
            });

            expect(() => {
                return normalizeAbsolutePath(input, 'path');
            }).toThrow(expectedObject);
        }
    });
});
