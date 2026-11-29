import {
    describe, expect, it,
} from 'vitest';

import { MinMaxHeap } from './MinMaxHeap';

describe('MinMaxHeap', () => {
    it('add correctly', () => {
        const heap = new MinMaxHeap((a: number, b: number) => {
            return a - b;
        });

        const first3 = heap.getFirst();

        expect(first3).toStrictEqual(undefined);
        const size = heap.getSize();

        expect(size).toStrictEqual(0);

        heap.push([
            8,
            '-8',
        ]);
        const size2 = heap.getSize();

        expect(size2).toStrictEqual(1);
        heap.push([
            1,
            1,
        ]);
        heap.push([
            4,
            4,
        ]);
        heap.push([
            -1,
            -1,
        ]);
        heap.push([
            6,
            6,
        ]);
        heap.push([
            3,
            3,
        ]);
        heap.push([
            3000,
            3000,
        ]);
        heap.push([
            5,
            5,
        ]);

        const size4 = heap.getSize();

        expect(size4).toStrictEqual(8);

        const popped9 = heap.pop();

        expect(popped9).toStrictEqual([
            -1,
            -1,
        ]);
        const popped2 = heap.pop();

        expect(popped2).toStrictEqual([
            1,
            1,
        ]);
        const popped3 = heap.pop();

        expect(popped3).toStrictEqual([
            3,
            3,
        ]);

        const size5 = heap.getSize();

        expect(size5).toStrictEqual(5);
        const popped4 = heap.pop();

        expect(popped4).toStrictEqual([
            4,
            4,
        ]);
        const popped5 = heap.pop();

        expect(popped5).toStrictEqual([
            5,
            5,
        ]);

        heap.push([
            4,
            4,
        ]);
        heap.push([
            44,
            44,
        ]);

        const popped7 = heap.pop();

        expect(popped7).toStrictEqual([
            4,
            4,
        ]);

        const first4 = heap.getFirst();

        expect(first4).toStrictEqual([
            6,
            6,
        ]);
        const popped6 = heap.pop();

        expect(popped6).toStrictEqual([
            6,
            6,
        ]);
        const first5 = heap.getFirst();

        expect(first5).toStrictEqual([
            8,
            '-8',
        ]);
        const popped10 = heap.pop();

        expect(popped10).toStrictEqual([
            8,
            '-8',
        ]);

        const first6 = heap.getFirst();

        expect(first6).toStrictEqual([
            44,
            44,
        ]);
        const popped8 = heap.pop();

        expect(popped8).toStrictEqual([
            44,
            44,
        ]);
        const popped11 = heap.pop();

        expect(popped11).toStrictEqual([
            3000,
            3000,
        ]);
        const first = heap.getFirst();

        expect(first).toStrictEqual(undefined);
        const popped = heap.pop();

        expect(popped).toStrictEqual(undefined);
        const first2 = heap.getFirst();

        expect(first2).toStrictEqual(undefined);
        const size3 = heap.getSize();

        expect(size3).toStrictEqual(0);
    });

    it('add correctly', () => {
        const heap = new MinMaxHeap((a: number, b: number) => {
            return b - a;
        });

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
            3,
            'c',
        ]);
        const popped2 = heap.pop();

        expect(popped2).toStrictEqual([
            2,
            'b',
        ]);
        const popped3 = heap.pop();

        expect(popped3).toStrictEqual([
            1,
            'a',
        ]);
        const popped = heap.pop();

        expect(popped).toStrictEqual(undefined);
    });
});
