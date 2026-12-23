import {
    describe, expect, it,
} from 'vitest';

import { CommandError } from './CommandError';
import { isCommandErrorWithCode } from './isCommandErrorWithCode';

describe('isCommandErrorWithCode', () => {
    it.each([
        {
            title: 'a command error with the code',
            error: new CommandError('not_found', 'x'),
            expected: true,
        },
        {
            title: 'a command error with another code',
            error: new CommandError('conflict', 'x'),
            expected: false,
        },
        {
            title: 'another error with the same code',
            error: Object.assign(new Error('x'), { code: 'not_found' }),
            expected: false,
        },
    ])('gives $expected for $title', ({ error, expected }) => {
        const result = isCommandErrorWithCode(error, 'not_found');

        expect(result).toBe(expected);
    });
});
