import {
    describe, expect, it,
} from 'vitest';

import { getWeekdayCode, WEEKDAYS } from './Weekday';

describe('getWeekdayCode', () => {
    it('returns the codes of a recurrence rule', () => {
        const codes = WEEKDAYS.map(getWeekdayCode);

        expect(codes).toEqual([
            'SU',
            'MO',
            'TU',
            'WE',
            'TH',
            'FR',
            'SA',
        ]);
    });
});
