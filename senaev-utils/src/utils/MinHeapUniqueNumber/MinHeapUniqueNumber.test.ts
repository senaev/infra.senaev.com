import {
    describe, expect, it,
} from 'vitest';

import { MinHeapUniqueNumber } from './MinHeapUniqueNumber';

function expectPops(heap: MinHeapUniqueNumber, expectedValues: (number | undefined)[]): void {
    for (const expected of expectedValues) {
        const actual = heap.pop();

        expect(actual).toStrictEqual(expected);
    }
}

describe('MinHeapUniqueNumber', () => {
    it('simple case', () => {
        const heap = new MinHeapUniqueNumber();

        heap.push(1);
        heap.push(3);
        heap.push(2);

        expectPops(heap, [
            1,
            2,
            3,
        ]);
    });

    it('should ignore duplicates', () => {
        const heap = new MinHeapUniqueNumber();

        heap.push(1);
        heap.push(2);
        heap.push(1);
        heap.push(3);

        expectPops(heap, [
            1,
            2,
        ]);

        heap.push(1);

        expectPops(heap, [
            1,
            3,
            undefined,
        ]);
    });

    it('more values', () => {
        const heap = new MinHeapUniqueNumber();

        heap.push(1);
        heap.push(3);
        heap.push(1000);
        heap.push(1001);
        heap.push(999);
        heap.push(-200);
        heap.push(1000);
        heap.push(-201);
        heap.push(2);
        heap.push(100);
        heap.push(101);

        expectPops(heap, [
            -201,
            -200,
            1,
            2,
            3,
            100,
        ]);

        heap.push(-10);
        heap.push(110);
        heap.push(10);
        heap.push(100);
        heap.push(-100);
        heap.push(10000);
        heap.push(1000);

        expectPops(heap, [
            -100,
            -10,
            10,
            100,
            101,
            110,
            999,
            1000,
            1001,
            10000,
            undefined,
            undefined,
            undefined,
        ]);

        heap.push(100);
        expectPops(heap, [
            100,
            undefined,
            undefined,
            undefined,
        ]);
    });
});
