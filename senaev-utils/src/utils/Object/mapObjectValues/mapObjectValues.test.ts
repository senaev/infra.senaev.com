import {
    describe,
    expect,
    test,
} from 'vitest';

import { mapObjectValues } from './mapObjectValues';

describe('mapObjectValues', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const testCases: [Record<string, any>, Record<string, any>][] = [
        [
            {},
            {},
        ],
        [
            { foo: 1 },
            { foo: 'foo-1' },
        ],
        [
            {
                foo: 1,
                bar: 2,
            },
            {
                foo: 'foo-1',
                bar: 'bar-2',
            },
        ],
    ];

    testCases.forEach(([
        obj,
        ret,
    ]) => {
        test(`${JSON.stringify(obj)} -> ${ret}`, () => {
            const mapObjectValuesResult = mapObjectValues(obj, (value, key) => {
                return `${key}-${value}`;
            });

            expect(mapObjectValuesResult).to.eql(ret);
        });
    });

    test('should map A to B', () => {
        type A = {
            foo: 'bar';
        };

        type B = {
            foo: 'baz';
        };

        const expectB = (_b: B) => {
            return undefined;
        };

        const a: A = { foo: 'bar' };
        const maybeB: B = mapObjectValues(a, () => {
            return 'baz' as const;
        });

        expectB(maybeB);

        const b: B = {
            foo: 'baz',
        };

        expect(maybeB).to.eql(b);
    });

    test('should map with different types', () => {
        type A = {
            foo: (foo: 'foo') => number;
            bar?: (bar: 'bar') => string;
        };

        type B = {
            foo: (_foo: 'not foo') => number;
            bar?: string;
            baz: undefined;
        };

        const a: A = {
            foo: () => {
                return 123;
            },
            bar: () => {
                return 'yeeet';
            },
        };

        const b: B = {
            foo: (_foo) => {
                return 999;
            },
            bar: 'bar',
            baz: undefined,
        };

        const expectB = (_b: B) => {
            return undefined;
        };

        const maybeB: B = mapObjectValues(a, (_value, prop) => {
            return b[prop];
        });

        expectB(maybeB);
    });
});
