import {
    describe,
    expect,
    it,
} from 'vitest';

import { isConvertableToInteger } from './';

describe('isConvertableToNumber', () => {
    it('should works', () => {
        const isConvertableToIntegerResult = isConvertableToInteger('0');

        expect(isConvertableToIntegerResult).toBeTruthy();
        const isConvertableToIntegerResult2 = isConvertableToInteger('1234567890');

        expect(isConvertableToIntegerResult2).toBeTruthy();
    });

    it('should be falsy on out of precision', () => {
        const isConvertableToIntegerResult = isConvertableToInteger('12345678901234567');

        expect(isConvertableToIntegerResult).toBeFalsy();
    });

    it('should be falsy on several 0 on start', () => {
        const isConvertableToIntegerResult = isConvertableToInteger('000');

        expect(isConvertableToIntegerResult).toBeFalsy();
        const isConvertableToIntegerResult2 = isConvertableToInteger('000123');

        expect(isConvertableToIntegerResult2).toBeFalsy();
    });

    it('should be falsy when letter in string', () => {
        const isConvertableToIntegerResult = isConvertableToInteger('abc');

        expect(isConvertableToIntegerResult).toBeFalsy();
        const isConvertableToIntegerResult2 = isConvertableToInteger('1abc');

        expect(isConvertableToIntegerResult2).toBeFalsy();
        const isConvertableToIntegerResult3 = isConvertableToInteger('abc1');

        expect(isConvertableToIntegerResult3).toBeFalsy();
    });

    it('should be falsy on non decimal form', () => {
        const isConvertableToIntegerResult = isConvertableToInteger('0x01');

        expect(isConvertableToIntegerResult).toBeFalsy();
        const isConvertableToIntegerResult2 = isConvertableToInteger('0o563');

        expect(isConvertableToIntegerResult2).toBeFalsy();
    });

    it('should be falsy on exponential form', () => {
        const isConvertableToIntegerResult = isConvertableToInteger('1e+32');

        expect(isConvertableToIntegerResult).toBeFalsy();
    });
});
