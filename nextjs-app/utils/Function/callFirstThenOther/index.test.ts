import {
    beforeEach,
    describe,
    expect,
    it,
    vi, type Mock,
} from 'vitest';

import { callFirstThenOther } from '.';

describe('callFirstThenOther', () => {
    let first: Mock;
    let other: Mock;

    beforeEach(() => {
        first = vi.fn(() => {
            return 1;
        });
        other = vi.fn(() => {
            return 2;
        });
    });

    it('should call first once and other for all other calls', () => {
        const wrapper = callFirstThenOther(first, other);

        const wrapperResult2 = wrapper('foo', 'bar');

        expect(wrapperResult2).toEqual(1);
        expect(first.mock.calls.length).toEqual(1);
        expect(other.mock.calls.length).toEqual(0);
        expect(first.mock.calls[0]).toEqual([
            'foo',
            'bar',
        ]);

        const wrapperResult3 = wrapper('bla', 'foo');

        expect(wrapperResult3).toEqual(2);
        expect(first.mock.calls.length).toEqual(1);
        expect(other.mock.calls.length).toEqual(1);
        expect(other.mock.calls[0]).toEqual([
            'bla',
            'foo',
        ]);

        const wrapperResult = wrapper('foobar');

        expect(wrapperResult).toEqual(2);
        expect(first.mock.calls.length).toEqual(1);
        expect(other.mock.calls.length).toEqual(2);
        expect(other.mock.calls[1]).toEqual(['foobar']);
    });
});
