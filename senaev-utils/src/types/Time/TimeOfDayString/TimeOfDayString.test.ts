import {
    describe, expect, it,
} from 'vitest';

import { isTimeOfDayString } from './TimeOfDayString';

describe('isTimeOfDayString', () => {
    it.each([
        '00:00',
        '09:05',
        '19:59',
        '23:59',
    ])('accepts %s', (value) => {
        const isTimeOfDay = isTimeOfDayString(value);

        expect(isTimeOfDay).toBe(true);
    });

    it.each([
        '24:00',
        '12:60',
        '9:05',
        '09:05:00',
        '09:05\n',
        '',
        905,
        null,
    ])('rejects %j', (value) => {
        const isTimeOfDay = isTimeOfDayString(value);

        expect(isTimeOfDay).toBe(false);
    });
});
