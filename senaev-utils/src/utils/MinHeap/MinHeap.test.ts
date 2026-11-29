import {
    describe, expect, it,
} from 'vitest';

import { MinHeap } from './MinHeap';

function addToHeap(heap: MinHeap<number>, values: number[]) {
    for (const value of values) {
        heap.push([
            value,
            value,
        ]);
    }
}

describe('MinHeap', () => {
    it('add correctly', () => {
        const heap = new MinHeap();

        heap.push([
            1,
            'a',
        ]);
        heap.push([
            3,
            'c',
        ]);
        heap.push([
            2,
            'b',
        ]);

        const popped4 = heap.pop();

        expect(popped4).toStrictEqual([
            1,
            'a',
        ]);
        const popped2 = heap.pop();

        expect(popped2).toStrictEqual([
            2,
            'b',
        ]);
        const popped3 = heap.pop();

        expect(popped3).toStrictEqual([
            3,
            'c',
        ]);
        const popped = heap.pop();

        expect(popped).toStrictEqual(undefined);
    });

    it('solve complex case', () => {
        const heap = new MinHeap<number>();

        const array = [
            1,
            3,
            2,
            500,
            -500,
            0,
            -1000,
            1000,
            -10000,
            10000,
            10002,
            100021,
            -100000,
            100000,
            -1000000,
        ];

        addToHeap(heap, array);

        const expected = array.sort((a, b) => {
            return a - b;
        });

        for (const value of expected) {
            const popped = heap.pop();

            expect(popped).toStrictEqual([
                value,
                value,
            ]);
        }

        const popped = heap.pop();

        expect(popped).toStrictEqual(undefined);
    });

    it('dynamic add and remove', () => {
        const heap = new MinHeap<number>();

        addToHeap(heap, [
            500,
            1,
            3,
            2,
            -500,
        ]);

        const popped5 = heap.pop();

        expect(popped5).toStrictEqual([
            -500,
            -500,
        ]);
        const popped = heap.pop();

        expect(popped).toStrictEqual([
            1,
            1,
        ]);

        addToHeap(heap, [
            -1,
            1,
            -200,
        ]);
        const popped4 = heap.pop();

        expect(popped4).toStrictEqual([
            -200,
            -200,
        ]);
        const popped3 = heap.pop();

        expect(popped3).toStrictEqual([
            -1,
            -1,
        ]);
        const popped2 = heap.pop();

        expect(popped2).toStrictEqual([
            1,
            1,
        ]);
    });
});
