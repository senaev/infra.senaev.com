import {
    describe,
    expect,
    it,
} from 'vitest';

import { hasOwnProperty } from './';

describe('hasOwnProperty', () => {
    it('should return true if checks own property', () => {
        const hasOwnPropertyResult = hasOwnProperty({ a: 1 }, 'a');

        expect(hasOwnPropertyResult).toEqual(true);
    });

    it('should return false if checks proto\'s property', () => {
        const hasOwnPropertyResult = hasOwnProperty({ a: 1 }, 'toString');

        expect(hasOwnPropertyResult).toEqual(false);
    });

    it('should return true if checks own property in object without proto', () => {
        const obj = Object.create(null) as {
            a?: number;
        };

        obj.a = 1;

        const hasOwnPropertyResult = hasOwnProperty(obj, 'a');

        expect(hasOwnPropertyResult).toEqual(true);
    });

    it('should return true if checks own property in object with redeclared hasOwnProperty method', () => {
        const obj = {
            a: 1,
            hasOwnProperty() {
                return false;
            },
        };

        const hasOwnPropertyResult = hasOwnProperty(obj, 'a');

        expect(hasOwnPropertyResult).toEqual(true);
    });
});
