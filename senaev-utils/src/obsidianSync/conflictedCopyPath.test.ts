import {
    describe, expect, it,
} from 'vitest';

import { conflictedCopyPath } from './conflictedCopyPath';

describe('conflictedCopyPath', () => {
    it.each([
        {
            path: 'a.b/note.md',
            expected: 'a.b/note (Conflicted copy).md',
        },
        {
            path: 'a.b/name',
            expected: 'a.b/name (Conflicted copy)',
        },
        {
            path: 'a/.hidden',
            expected: 'a/.hidden (Conflicted copy)',
        },
    ])('adds the mark before the extension of $path', ({ path, expected }) => {
        const copyPath = conflictedCopyPath(path, () => false);

        expect(copyPath).toBe(expected);
    });

    it('skips the names that are taken', () => {
        const taken = [
            'note (Conflicted copy).md',
            'note (Conflicted copy 2).md',
        ];
        const copyPath = conflictedCopyPath('note.md', (path) => taken.includes(path));

        expect(copyPath).toBe('note (Conflicted copy 3).md');
    });
});
