import {
    describe, expect, it,
} from 'vitest';

import { isUuid } from './Uuid';

describe('isUuid', () => {
    it.each([
        '98c99010-0d60-436d-b52a-4b126a0b7fd3',
        '019B2F6E-5C4D-7A10-9E3B-2F1C0D8A6B42',
    ])('accepts %s', (value) => {
        const result = isUuid(value);

        expect(result).toBe(true);
    });

    it.each([
        '',
        '--resume',
        'my-thread-name',
        '98c99010-0d60-436d-b52a-4b126a0b7fd3 ',
        '98c990100d60436db52a4b126a0b7fd3',
        42,
        undefined,
    ])('rejects %s', (value) => {
        const result = isUuid(value);

        expect(result).toBe(false);
    });
});
