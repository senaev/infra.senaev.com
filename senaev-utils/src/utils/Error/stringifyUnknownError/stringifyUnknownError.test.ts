import {
    describe,
    expect,
    test,
} from 'vitest';

import { stringifyUnknownError } from './stringifyUnknownError';

describe('stringifyUnknownError', () => {
    test('returns the message of an Error', () => {
        const stringifyUnknownErrorResult = stringifyUnknownError(new Error('boom'));

        expect(stringifyUnknownErrorResult).toBe('boom');
    });

    test('returns the message of an Error subclass', () => {
        const stringifyUnknownErrorResult = stringifyUnknownError(new TypeError('bad type'));

        expect(stringifyUnknownErrorResult).toBe('bad type');
    });

    test('stringifies a thrown string', () => {
        const stringifyUnknownErrorResult = stringifyUnknownError('plain failure');

        expect(stringifyUnknownErrorResult).toBe('plain failure');
    });

    test('stringifies a thrown number rather than replacing it', () => {
        const stringifyUnknownErrorResult = stringifyUnknownError(42);

        expect(stringifyUnknownErrorResult).toBe('42');
    });

    test('stringifies null and undefined', () => {
        const stringifyUnknownErrorResult = stringifyUnknownError(null);

        expect(stringifyUnknownErrorResult).toBe('null');
        const stringifyUnknownErrorResult2 = stringifyUnknownError(undefined);

        expect(stringifyUnknownErrorResult2).toBe('undefined');
    });
});
