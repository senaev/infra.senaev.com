import {
    describe,
    expect,
    it,
} from 'vitest';

import { invertObject } from '.';

describe('invertObject', () => {
    it('simple case', () => {
        const invertObjectResult2 = invertObject({
            abc: 'def',
            ghi: 'jkl',
        });

        expect(invertObjectResult2).toEqual({
            def: 'abc',
            jkl: 'ghi',
        });
        const invertObjectResult = invertObject({});

        expect(invertObjectResult).toEqual({});
    });

    it('duplicate keys', () => {
        const invertObjectResult = invertObject({
            abc: 'def',
            ghi: 'jkl',
            qwe: 'jkl',
        });

        expect(invertObjectResult).toEqual({
            def: 'abc',
            jkl: 'qwe',
        });
    });
});
