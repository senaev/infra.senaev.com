import {
    describe, expect, test,
} from 'vitest';

import { assertObject, isObject } from './Object';

describe('isObject', () => {
    test('accepts objects and functions', () => {
        const isObjectResult = isObject({ foo: 'bar' });

        expect(isObjectResult).toBe(true);
        const isObjectResult2 = isObject(() => {
            return undefined;
        });

        expect(isObjectResult2).toBe(true);
    });

    test('rejects arrays', () => {
        const isObjectResult = isObject([]);

        expect(isObjectResult).toBe(false);
        const isObjectResult2 = isObject([1]);

        expect(isObjectResult2).toBe(false);
    });

    test('rejects null and primitives', () => {
        const isObjectResult = isObject(null);

        expect(isObjectResult).toBe(false);
        const isObjectResult3 = isObject(undefined);

        expect(isObjectResult3).toBe(false);
        const isObjectResult2 = isObject('foobar');

        expect(isObjectResult2).toBe(false);
    });
});

// `isObjectOrArray` itself is covered by ./isObjectOrArray.test.ts.
describe('assertObject', () => {
    const testCases = [
        {
            input: {},
            output: true,
        },
        {
            input: { foo: 'bar' },
            output: true,
        },
        {
            input: () => {
                /**/
            },
            output: true,
        },
        {
            input: undefined,
            output: false,
        },
        {
            input: null,
            output: false,
        },
        {
            input: 1234,
            output: false,
        },
        {
            input: 'foobar',
            output: false,
        },
    ];

    testCases.forEach(({ input, output }) => {
        test(`assertObject(${JSON.stringify(input)}) ${output ? 'passes' : 'throws'}`, () => {
            if (output) {
                expect(() => {
                    return assertObject(input);
                }).to.not.throw();
            } else {
                expect(() => {
                    return assertObject(input);
                }).to.throw();
            }
        });
    });
});
