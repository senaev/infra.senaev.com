import {
    expect, it,
} from 'vitest';

import { parseJson } from './parseJson';

it('returns the value of a JSON text', () => {
    const value = parseJson('{"a":[1,null]}');

    expect(value).toEqual({
        a: [
            1,
            null,
        ],
    });
});

it('returns undefined for a text that is not JSON', () => {
    const value = parseJson('{"a":');

    expect(value).toBeUndefined();
});
