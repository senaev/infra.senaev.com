import {
    expect, it,
} from 'vitest';

import { getParentPath } from './getParentPath';

it.each([
    {
        path: 'a/b/note.md',
        parent: 'a/b',
    },
    {
        path: 'note.md',
        parent: '',
    },
    {
        path: '',
        parent: '',
    },
])('returns "$parent" for "$path"', ({ path, parent }) => {
    const result = getParentPath(path);

    expect(result).toBe(parent);
});
