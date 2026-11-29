import {
    describe, expect, it,
} from 'vitest';

import { tryCatch } from '.';

describe('tryCatch', () => {
    it('should execute valid function', () => {
        let x = 1;

        tryCatch(() => {
            return x++;
        });
        expect(x).toEqual(2);
    });

    it('should execute onError callback', () => {
        let error;

        const result = tryCatch(
            (): never => {
                throw new Error('fn throws an error');
            },
            (e): void => {
                error = e;
            }
        );

        expect(result === undefined).toEqual(true);

        expect(error !== undefined).toEqual(true);
    });

    it('should infer valid return type', () => {
        const fn = (): number => {
            return 10;
        };

        expect(tryCatch(fn)! > 0).toEqual(true);
    });
});
