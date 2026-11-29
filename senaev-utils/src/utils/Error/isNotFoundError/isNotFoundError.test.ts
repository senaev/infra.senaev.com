import {
    describe,
    expect,
    test,
} from 'vitest';

import { isNotFoundError } from './isNotFoundError';

function errorWithCode(code: string): Error {
    return Object.assign(new Error(code), { code });
}

describe('isNotFoundError', () => {
    test('accepts an Error carrying ENOENT', () => {
        const errorWithCodeResult = errorWithCode('ENOENT');
        const isNotFoundErrorResult = isNotFoundError(errorWithCodeResult);

        expect(isNotFoundErrorResult).toBe(true);
    });

    test('rejects another filesystem error code', () => {
        const errorWithCodeResult = errorWithCode('EACCES');
        const isNotFoundErrorResult = isNotFoundError(errorWithCodeResult);

        expect(isNotFoundErrorResult).toBe(false);
    });

    test('rejects an Error with no code', () => {
        const isNotFoundErrorResult = isNotFoundError(new Error('boom'));

        expect(isNotFoundErrorResult).toBe(false);
    });

    test('rejects a non-Error that merely carries the code', () => {
        const isNotFoundErrorResult = isNotFoundError({ code: 'ENOENT' });

        expect(isNotFoundErrorResult).toBe(false);
    });

    test('rejects null and undefined', () => {
        const isNotFoundErrorResult = isNotFoundError(null);

        expect(isNotFoundErrorResult).toBe(false);
        const isNotFoundErrorResult2 = isNotFoundError(undefined);

        expect(isNotFoundErrorResult2).toBe(false);
    });
});
