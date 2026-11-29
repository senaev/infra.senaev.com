import {
    describe,
    expect,
    it,
} from 'vitest';

import { binarySearchClosest } from './binarySearchClosest';

describe('binarySearchClosest', () => {
    it('should return the correct index when the element is found', () => {
        const arr = [
            1,
            2,
            3,
            4,
            5,
        ];
        const compareFunction = (a: number) => {
            return a - 3;
        };
        const result = binarySearchClosest(arr, compareFunction);

        expect(result).toBe(2);
    });

    it('should return the closest index when the element is not found', () => {
        const result = binarySearchClosest([
            1,
            2,
            4,
            5,
            6,
        ], (a: number) => {
            return a - 3;
        });

        expect(result).toBe(1);
    });

    it('should throw error for an empty array', () => {
        expect(() => {
            return binarySearchClosest([], (a: number) => {
                return a - 3;
            });
        }).toThrowError();
    });

    it('should handle arrays with one element', () => {
        const arr = [3];
        const compareFunction = (a: number) => {
            return a - 3;
        };
        const result = binarySearchClosest(arr, compareFunction);

        expect(result).toBe(0);
    });

    it('should handle arrays with two elements', () => {
        const arr = [
            1,
            3,
        ];
        const compareFunction = (a: number) => {
            return a - 2;
        };
        const result = binarySearchClosest(arr, compareFunction);

        expect(result).toBe(0);
    });

    it('should return closest value', () => {
        const arr = [
            1,
            3,
        ];

        const binarySearchClosestResult = binarySearchClosest(arr, (a: number) => {
            return a - 2.0001;
        });

        expect(binarySearchClosestResult).toBe(1);
        const binarySearchClosestResult2 = binarySearchClosest(arr, (a: number) => {
            return a - 1.99999;
        });

        expect(binarySearchClosestResult2).toBe(0);
    });

    it('should return closest value in array with odd count of elements', () => {
        const arr = [
            0,
            1,
            3,
        ];

        const binarySearchClosestResult = binarySearchClosest(arr, (a: number) => {
            return a - 2.0001;
        });

        expect(binarySearchClosestResult).toBe(2);
        const binarySearchClosestResult2 = binarySearchClosest(arr, (a: number) => {
            return a - 1.99999;
        });

        expect(binarySearchClosestResult2).toBe(1);
    });

    it('should use compare function', () => {
        const arr = [
            0,
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
        ];

        const binarySearchClosestResult2 = binarySearchClosest(arr, (a) => {
            return a / 3.001 - 3;
        });

        expect(binarySearchClosestResult2).toBe(9);
        const binarySearchClosestResult = binarySearchClosest(arr, (a) => {
            return a / 2.5 - 2;
        });

        expect(binarySearchClosestResult).toBe(5);
    });
});
