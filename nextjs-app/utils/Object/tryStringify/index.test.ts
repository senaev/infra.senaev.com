import {
    describe,
    expect,
    it,
} from 'vitest';

import { tryStringify } from './';

describe('tryStringify', () => {
    it('should be equal JSON.stringify() for serializable object', () => {
        const testObj: Record<string, unknown> = {
            foo: 'bar',
            baz: 1,
            a: null,
            b: undefined,
            array: [
                'foo',
                'bar',
                'baz',
                1,
                2,
                3,
            ],
            foobar() {
                return 0;
            },
        };

        const attempt = tryStringify(testObj);

        delete testObj.foobar; // function is not stringifiable
        const serialized = JSON.stringify(testObj);

        expect(attempt).toEqual(serialized);
    });

    it('should return undefined for object with cyclic references', () => {
        const testObj: Record<string, unknown> = {
            foo: 'bar',
            baz: null,
        };

        testObj.baz = testObj;

        const tryStringifyResult = tryStringify(testObj);

        expect(tryStringifyResult).toEqual(undefined);
    });

    it('should return undefined for `undefined`', () => {
        const tryStringifyResult = tryStringify(undefined);

        expect(tryStringifyResult).toEqual(undefined);
    });
});
