import {
    describe, expect, it,
} from 'vitest';

import { parseJsonObject } from './parseJsonObject';

describe('parseJsonObject', () => {
    it('returns the object', () => {
        const value = parseJsonObject('{"a":1}');

        expect(value).toEqual({ a: 1 });
    });

    it.each([
        '',
        '{"a":',
        '["a"]',
        'null',
        '1',
    ])('returns null for %j', (text) => {
        const value = parseJsonObject(text);

        expect(value).toBeNull();
    });
});
