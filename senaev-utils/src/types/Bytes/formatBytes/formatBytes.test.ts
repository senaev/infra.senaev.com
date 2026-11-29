import {
    describe,
    expect,
    test,
} from 'vitest';

import type { Bytes } from '../Bytes';

import { formatBytes } from './formatBytes';

describe('formatBytes', () => {
    const testCases: Array<{
        bytes: Bytes;
        expected: string;
    }> = [
        {
            bytes: 0 as Bytes,
            expected: '0 B',
        },
        {
            bytes: 1 as Bytes,
            expected: '1 B',
        },
        {
            bytes: 1023 as Bytes,
            expected: '1023 B',
        },
        {
            bytes: 1024 as Bytes,
            expected: '1.0 KB',
        },
        {
            bytes: 1536 as Bytes,
            expected: '1.5 KB',
        },
        {
            bytes: 1048576 as Bytes,
            expected: '1.0 MB',
        },
        {
            bytes: 1572864 as Bytes,
            expected: '1.5 MB',
        },
        {
            bytes: 1073741824 as Bytes,
            expected: '1.0 GB',
        },
        {
            bytes: 1099511627776 as Bytes,
            expected: '1.0 TB',
        },
        {
            bytes: 10485760 as Bytes,
            expected: '10 MB',
        },
        {
            bytes: 1125899906842624 as Bytes,
            expected: '1024 TB',
        },
    ];

    testCases.forEach(({ bytes, expected }) => {
        test(`formatBytes(${bytes}) -> ${expected}`, () => {
            const formattedBytes = formatBytes(bytes);

            expect(formattedBytes).toBe(expected);
        });
    });

    test('should keep one fractional digit for non-byte units below ten', () => {
        const formattedBytes = formatBytes(1280 as Bytes);

        expect(formattedBytes).toBe('1.3 KB');
    });

    test('should round to the nearest whole number for non-byte units from ten and above', () => {
        const formattedBytes = formatBytes(10702848 as Bytes);

        expect(formattedBytes).toBe('10 MB');
    });

    describe('fractionDigits', () => {
        test('renders a fixed number of digits regardless of unit or magnitude', () => {
            const formattedBytes = formatBytes(0 as Bytes, { fractionDigits: 2 });

            expect(formattedBytes).toBe('0.00 B');
            const formattedBytes2 = formatBytes(1280 as Bytes, { fractionDigits: 2 });

            expect(formattedBytes2).toBe('1.25 KB');
            const formattedBytes3 = formatBytes(10702848 as Bytes, { fractionDigits: 2 });

            expect(formattedBytes3).toBe('10.21 MB');
        });

        test('accepts zero digits', () => {
            const formattedBytes = formatBytes(1536 as Bytes, { fractionDigits: 0 });

            expect(formattedBytes).toBe('2 KB');
        });
    });

    describe('values outside the unit table', () => {
        test('clamps the unit instead of running past the last one', () => {
            // 1 PB has no unit of its own, so it stays in TB.
            const formattedBytes = formatBytes((1024 ** 5) as Bytes);

            expect(formattedBytes).toBe('1024 TB');
        });

        test('renders a negative value in bytes rather than producing NaN', () => {
            const formattedBytes = formatBytes(-5 as Bytes);

            expect(formattedBytes).toBe('-5 B');
        });
    });
});
