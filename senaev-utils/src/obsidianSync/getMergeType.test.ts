import {
    describe, expect, it,
} from 'vitest';

import { getMergeType } from './getMergeType';

describe('getMergeType', () => {
    it.each([
        {
            name: 'a note',
            path: 'a/note.md',
            expected: 'merge_texts',
        },
        {
            name: 'B7a: a plain text',
            path: 'table.CSV',
            expected: 'merge_texts',
        },
        {
            name: 'settings',
            path: '.obsidian/app.json',
            expected: 'merge_settings',
        },
        {
            name: 'a json file that is not a settings file',
            path: 'data/app.json',
            expected: null,
        },
        {
            name: 'any other file',
            path: 'image.png',
            expected: null,
        },
    ])('$name', ({ path, expected }) => {
        const mergeType = getMergeType(path);

        expect(mergeType).toBe(expected);
    });
});
