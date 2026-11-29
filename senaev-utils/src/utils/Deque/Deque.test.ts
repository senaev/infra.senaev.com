import {
    describe, expect, it,
} from 'vitest';

import { noop } from '../Function/noop';

import { Deque } from './Deque';

describe('Denque is iterable', () => {
    it('should not iterate empty deque', () => {
        const a = new Deque();

        let i = 0;

        for (const item of a) {
            noop(item);
            i++;
        }

        expect(i).toBe(0);
    });

    it('should be normally iterable', () => {
        const a = new Deque([
            0,
            1,
            2,
            3,
            4,
        ]);

        let i = 0;

        for (const item of a) {
            expect(item).toBe(i);
            i++;
        }

        expect(i).toBe(5);
    });
});

describe('Denque.prototype.constructor', () => {
    it('should take no argument', () => {
        const a = new Deque();

        expect(a._capacityMask).toBe(3);
        expect(a._list.length).toBe(4);
        expect(a.length).toBe(0);
    });

    it('should take array argument', () => {
        const a = new Deque([
            1,
            2,
            3,
            4,
        ]);
        const b = new Deque([]);

        expect(a.length).toBeGreaterThanOrEqual(4);
        const items2 = a.toArray();

        expect(items2).toEqual([
            1,
            2,
            3,
            4,
        ]);
        expect(b.length).toBe(0);
        const items = b.toArray();

        expect(items).toEqual([]);
    });

    it('should handle a high volume with no out of memory exception', () => {
        const denque = new Deque();
        let l = 250000;

        while (--l) {
            denque.push(l);
            denque.unshift(l);
        }

        l = 125000;
        while (--l) {
            const a = denque.shift();

            denque.pop();
            denque.shift();
            denque.push(a);
            denque.shift();
            denque.shift();
        }

        // console.log(denque._list.length);
        // console.log(denque.length);
        // console.log(denque._head);
        // console.log(denque._tail);

        denque.clear();
        l = 100000;

        while (--l) {
            denque.push(l);
        }

        l = 100000;
        while (--l) {
            denque.shift();
            denque.shift();
            denque.shift();
            if (l === 25000) {
                denque.clear();
            }

            denque.pop();
            denque.pop();
            denque.pop();
        }

        // console.log(denque._list.length);
        // console.log(denque.length);
        // console.log(denque._head);
        // console.log(denque._tail);
    });
});

describe('Denque.prototype.toArray', () => {
    it('should return an array', () => {
        const a = new Deque([
            1,
            2,
            3,
            4,
        ]);

        const items = a.toArray();

        expect(items).toEqual([
            1,
            2,
            3,
            4,
        ]);
    });
});

describe('Denque.prototype.push', () => {
    it('Should do nothing if no arguments', () => {
        const a = new Deque();
        const before = a.length;
        const ret = a.push();

        expect(ret).toBe(before);
        expect(a.length).toBe(ret);
        expect(ret).toBe(0);
    });

    it('Should accept undefined values', () => {
        const a = new Deque();

        a.push(undefined);
        expect(a.length).toBe(1);
    });

    it('Should add falsey elements (except undefined)', () => {
        const a = new Deque();
        // var before = a.length;
        let ret = a.push(0);

        expect(ret).toBe(1);
        expect(a.length).toBe(1);
        const item = a.at(0);

        expect(item).toBe(0);
        ret = a.push('');
        expect(ret).toBe(2);
        expect(a.length).toBe(2);
        const item2 = a.at(1);

        expect(item2).toBe('');
        ret = a.push(null);
        expect(ret).toBe(3);
        expect(a.length).toBe(3);
        const item3 = a.at(2);

        expect(item3).toBe(null);
    });

    it('Should add single argument - plenty of capacity', () => {
        const a = new Deque([
            1,
            2,
            3,
            4,
            5,
        ]);

        expect(a._list.length - a.length).toBeGreaterThan(1);
        const before = a.length;
        const ret = a.push(1);

        expect(ret).toBe(before + 1);
        expect(a.length).toBe(ret);
        expect(ret).toBe(6);
        const items = a.toArray();

        expect(items).toEqual([
            1,
            2,
            3,
            4,
            5,
            1,
        ]);
    });

    it('Should add single argument - exact capacity', () => {
        const a = new Deque([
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
            11,
            12,
            13,
            14,
            15,
        ]);

        expect(a._list.length - a.length).toBe(1);
        const before = a.length;
        const ret = a.push(1);

        expect(ret).toBe(before + 1);
        expect(a.length).toBe(ret);
        expect(ret).toBe(16);
        const items = a.toArray();

        expect(items).toEqual([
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
            11,
            12,
            13,
            14,
            15,
            1,
        ]);
    });

    it('Should add single argument - over capacity', () => {
        const a = new Deque([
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
            11,
            12,
            13,
            14,
            15,
            16,
        ]);

        expect(a._list.length / a.length).toBe(2);
        const before = a.length;
        const ret = a.push(1);

        expect(ret).toBe(before + 1);
        expect(a.length).toBe(ret);
        expect(ret).toBe(17);
        const items = a.toArray();

        expect(items).toEqual([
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
            11,
            12,
            13,
            14,
            15,
            16,
            1,
        ]);
    });

    it('should respect capacity', () => {
        const a = new Deque([
            1,
            2,
            3,
        ], { capacity: 3 });

        a.push(4);

        expect(a.length).toBe(3);
        const item = a.at(0);

        expect(item).toBe(2);
        const item2 = a.at(1);

        expect(item2).toBe(3);
        const item3 = a.at(2);

        expect(item3).toBe(4);
    });
});

describe('Denque.prototype.unshift', () => {
    it('Should do nothing if no arguments', () => {
        const a = new Deque();
        const before = a.length;
        const ret = a.unshift();

        expect(ret).toBe(before);
        expect(a.length).toBe(ret);
        expect(ret).toBe(0);
    });

    it('Should accept undefined values', () => {
        const a = new Deque();

        a.unshift(undefined);
        expect(a.length).toBe(1);
    });

    it('Should unshift falsey elements (except undefined)', () => {
        const a = new Deque();
        // var before = a.length;
        let ret = a.unshift(0);

        expect(ret).toBe(1);
        expect(a.length).toBe(1);
        const item = a.at(0);

        expect(item).toBe(0);
        ret = a.unshift('');
        expect(ret).toBe(2);
        expect(a.length).toBe(2);
        const item2 = a.at(0);

        expect(item2).toBe('');
        ret = a.unshift(null);
        expect(ret).toBe(3);
        expect(a.length).toBe(3);
        const item3 = a.at(0);

        expect(item3).toBe(null);
    });

    it('Should add single argument - plenty of capacity', () => {
        const a = new Deque([
            1,
            2,
            3,
            4,
            5,
        ]);

        expect(a._list.length - a.length).toBeGreaterThan(1);
        const before = a.length;
        const ret = a.unshift(1);

        expect(ret).toBe(before + 1);
        expect(a.length).toBe(ret);
        expect(ret).toBe(6);
        const items = a.toArray();

        expect(items).toEqual([
            1,
            1,
            2,
            3,
            4,
            5,
        ]);
    });

    it('Should add single argument - exact capacity', () => {
        const a = new Deque([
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
            11,
            12,
            13,
            14,
            15,
        ]);

        expect(a._list.length - a.length).toBe(1);
        const before = a.length;
        const ret = a.unshift(1);

        expect(ret).toBe(before + 1);
        expect(a.length).toBe(ret);
        expect(ret).toBe(16);
        const items = a.toArray();

        expect(items).toEqual([
            1,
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
            11,
            12,
            13,
            14,
            15,
        ]);
    });

    it('Should add single argument - over capacity', () => {
        const a = new Deque([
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
            11,
            12,
            13,
            14,
            15,
            16,
        ]);

        expect(a._list.length / a.length).toBe(2);
        const before = a.length;
        const ret = a.unshift(1);

        expect(ret).toBe(before + 1);
        expect(a.length).toBe(ret);
        expect(ret).toBe(17);
        const items = a.toArray();

        expect(items).toEqual([
            1,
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
            11,
            12,
            13,
            14,
            15,
            16,
        ]);
    });

    it('should respect capacity', () => {
        const a = new Deque([
            1,
            2,
            3,
        ], { capacity: 3 });

        a.unshift(0);

        expect(a.length).toBe(3);
        const item = a.at(0);

        expect(item).toBe(0);
        const item2 = a.at(1);

        expect(item2).toBe(1);
        const item3 = a.at(2);

        expect(item3).toBe(2);
    });
});

describe('Denque.prototype.pop', () => {
    it('Should return undefined when empty denque', () => {
        const a = new Deque();

        expect(a.length).toBe(0);
        const popped = a.pop();

        expect(popped).toBeUndefined();
        const popped2 = a.pop();

        expect(popped2).toBeUndefined();
        expect(a.length).toBe(0);
    });

    it('Should return the item at the back of the denque', () => {
        const a = new Deque([
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
        ]);
        const b = [];

        b.push(1, 2, 3, 4, 5, 6, 7, 8, 9);

        const popped2 = a.pop();

        expect(popped2).toBe(9);
        const popped = a.pop();

        expect(popped).toBe(8);
        b.pop();
        b.pop();
        const items = a.toArray();

        expect(items).toEqual(b);
        a.unshift(5);
        a.unshift(4);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.push(1);
        a.push(2);
        a.push(3);
        a.push(4);
        a.push(5);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.pop();
        b.unshift(1, 2, 3, 4, 5);
        b.push(1, 2, 3, 4, 5);
        b.unshift(1, 2, 3);
        b.pop();
        const items2 = a.toArray();

        expect(items2).toEqual(b);
        const popped3 = a.pop();
        const popped4 = b.pop();

        expect(popped3).toBe(popped4);
        const items3 = a.toArray();

        expect(items3).toEqual(b);
    });
});

describe('Deque.prototype.shift', () => {
    it('Should return undefined when empty denque', () => {
        const a = new Deque();

        expect(a.length).toBe(0);
        const shifted = a.shift();

        expect(shifted).toBeUndefined();
        const shifted2 = a.shift();

        expect(shifted2).toBeUndefined();
        expect(a.length).toBe(0);
    });

    it('Should return the item at the front of the denque', () => {
        const a = new Deque([
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
        ]);
        const b = [];

        b.push(1, 2, 3, 4, 5, 6, 7, 8, 9);

        const shifted2 = a.shift();

        expect(shifted2).toBe(1);
        const shifted = a.shift();

        expect(shifted).toBe(2);
        b.shift();
        b.shift();
        const items = a.toArray();

        expect(items).toEqual(b);
        a.unshift(5);
        a.unshift(4);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.push(1);
        a.push(2);
        a.push(3);
        a.push(4);
        a.push(5);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.shift();
        b.unshift(1, 2, 3, 4, 5);
        b.push(1, 2, 3, 4, 5);
        b.unshift(1, 2, 3);
        b.shift();
        const items2 = a.toArray();

        expect(items2).toEqual(b);
        const shifted3 = a.shift();
        const shifted4 = b.shift();

        expect(shifted3).toBe(shifted4);
        const items3 = a.toArray();

        expect(items3).toEqual(b);
    });
});

describe('Denque.prototype.isEmpty', () => {
    it('should return true on empty denque', () => {
        const a = new Deque();

        const isEmptyResult = a.isEmpty();

        expect(isEmptyResult).toBe(true);
    });

    it('should return false on denque with items', () => {
        const a = new Deque([1]);

        const isEmptyResult = a.isEmpty();

        expect(isEmptyResult).toBe(false);
    });
});

describe('Denque.prototype.peekBack', () => {
    it('Should return undefined when queue is empty', () => {
        const a = new Deque();

        expect(a.length).toBe(0);
        const peekBackResult = a.peekBack();

        expect(peekBackResult).toBeUndefined();
        const peekBackResult2 = a.peekBack();

        expect(peekBackResult2).toBeUndefined();
        expect(a.length).toBe(0);
    });

    it('should return the item at the back of the denque', () => {
        const a = new Deque([
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
        ]);

        const peekBackResult = a.peekBack();

        expect(peekBackResult).toBe(9);

        let l = 5;

        while (l--) {
            a.pop();
        }

        const items = a.toArray();

        expect(items).toEqual([
            1,
            2,
            3,
            4,
        ]);

        const peekBackResult2 = a.peekBack();

        expect(peekBackResult2).toBe(4);
    });
});

describe('Denque.prototype.clear', () => {
    it('should clear the denque', () => {
        const a = new Deque([
            1,
            2,
            3,
            4,
        ]);

        const isEmptyResult2 = a.isEmpty();

        expect(isEmptyResult2).toBe(false);
        a.clear();
        const isEmptyResult = a.isEmpty();

        expect(isEmptyResult).toBe(true);
    });
});

describe('Denque.prototype.removeOne', () => {
    it('Should return undefined when empty denque', () => {
        const a = new Deque();

        expect(a.length).toBe(0);
        const removeOneResult = a.removeOne(1);

        expect(removeOneResult).toBeUndefined();
        expect(a.length).toBe(0);
    });

    it('Should return undefined when index is invalid', () => {
        const a = new Deque<string>();
        const b = new Deque();

        b.push('foobar');
        b.push('foobaz');
        expect(a.length).toBe(0);
        // @ts-expect-error -- wrong type
        const removeOneResult5 = a.removeOne('foobar');

        expect(removeOneResult5).toBeUndefined();
        // @ts-expect-error -- wrong type
        const removeOneResult2 = b.removeOne(-1, 2);

        expect(removeOneResult2).toBe('foobaz');
        // @ts-expect-error -- wrong type
        const removeOneResult4 = b.removeOne(-4, 0);

        expect(removeOneResult4).toBeUndefined();
        // @ts-expect-error -- wrong type
        const removeOneResult3 = b.removeOne(3, 2);

        expect(removeOneResult3).toBeUndefined();
        // @ts-expect-error -- wrong type
        const removeOneResult = a.removeOne({});

        expect(removeOneResult).toBeUndefined();
        expect(a.length).toBe(0);
    });
});

describe('Denque.prototype.remove', () => {
    it('Should return undefined when empty denque', () => {
        const a = new Deque();

        expect(a.length).toBe(0);
        // @ts-expect-error -- wrong type
        const removeResult2 = a.remove(1);

        expect(removeResult2).toBeUndefined();
        const removeResult = a.remove(2, 3);

        expect(removeResult).toBeUndefined();
        expect(a.length).toBe(0);
    });

    it('remove from the end of the queue if a negative index is provided', () => {
        const q = new Deque();

        q.push(1); // 1
        q.push(2); // 2
        q.push(3); // 3
        expect(q.length).toBe(3);
        const removeResult = q.remove(-2, 2);

        expect(removeResult).toEqual([
            2,
            3,
        ]); // [ 2, 3 ]
        expect(q.length).toBe(1);
    });

    it('Should return undefined if index or count invalid', () => {
        const a = new Deque();
        const b = new Deque();

        b.push('foobar');
        b.push('foobaz');
        expect(a.length).toBe(0);
        // @ts-expect-error -- wrong type
        const removeResult5 = a.remove('foobar');

        expect(removeResult5).toBeUndefined();
        const removeResult = b.remove(-1, 0);

        expect(removeResult).toBeUndefined();
        expect(b.remove(-1, 2)!.length).toBe(1);
        const removeResult2 = b.remove(-5, 1);

        expect(removeResult2).toBeUndefined();
        const removeResult3 = b.remove(66, 0);

        expect(removeResult3).toBeUndefined();
        // @ts-expect-error -- wrong type
        const removeResult4 = a.remove({});

        expect(removeResult4).toBeUndefined();
        expect(a.length).toBe(0);
    });

    it('Should return the item at the front of the denque', () => {
        const a = new Deque([
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
        ]);
        const b = [];

        b.push(1, 2, 3, 4, 5, 6, 7, 8, 9);

        const removeResult3 = a.remove(0, 1);
        const spliceResult3 = b.splice(0, 1);

        expect(removeResult3).toEqual(spliceResult3);
        const removeResult = a.remove(0, 1);
        const spliceResult = b.splice(0, 1);

        expect(removeResult).toEqual(spliceResult);
        const items = a.toArray();

        expect(items).toEqual(b);
        a.unshift(5);
        a.unshift(4);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.push(1);
        a.push(2);
        a.push(3);
        a.push(4);
        a.push(5);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.remove(0, 1);
        b.unshift(1, 2, 3, 4, 5);
        b.push(1, 2, 3, 4, 5);
        b.unshift(1, 2, 3);
        b.splice(0, 1);
        const items2 = a.toArray();

        expect(items2).toEqual(b);
        const removeResult2 = a.remove(0, 1);
        const spliceResult2 = b.splice(0, 1);

        expect(removeResult2).toEqual(spliceResult2);
        const items3 = a.toArray();

        expect(items3).toEqual(b);
    });

    it('Should return the item at the back of the denque', () => {
        const a = new Deque([
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
        ]);
        const b = [];

        b.push(1, 2, 3, 4, 5, 6, 7, 8, 9);
        const removeResult = a.remove(8, 1);
        const spliceResult = b.splice(8, 1);

        expect(removeResult).toEqual(spliceResult);
        const items = a.toArray();

        expect(items).toEqual(b);
        a.unshift(5);
        a.unshift(4);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.push(1);
        a.push(2);
        a.push(3);
        a.push(4);
        a.push(5);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.remove(20, 1);
        b.unshift(1, 2, 3, 4, 5);
        b.push(1, 2, 3, 4, 5);
        b.unshift(1, 2, 3);
        b.splice(20, 1);
        const items2 = a.toArray();

        expect(items2).toEqual(b);
        const removeResult2 = a.remove(19, 1);
        const spliceResult2 = b.splice(19, 1);

        expect(removeResult2).toEqual(spliceResult2);
        const items3 = a.toArray();

        expect(items3).toEqual(b);
    });

    it('Should return the item somewhere in the middle of the denque', () => {
        const a = new Deque([
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
        ]);
        const b = [];

        b.push(1, 2, 3, 4, 5, 6, 7, 8, 9);

        const removeResult4 = a.remove(4, 1);
        const spliceResult4 = b.splice(4, 1);

        expect(removeResult4).toEqual(spliceResult4);
        const removeResult = a.remove(5, 1);
        const spliceResult = b.splice(5, 1);

        expect(removeResult).toEqual(spliceResult);
        const removeResult2 = a.remove(3, 1);
        const spliceResult2 = b.splice(3, 1);

        expect(removeResult2).toEqual(spliceResult2);
        const items = a.toArray();

        expect(items).toEqual(b);
        a.unshift(5);
        a.unshift(4);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.push(1);
        a.push(2);
        a.push(3);
        a.push(4);
        a.push(5);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.remove(7, 1);
        b.unshift(1, 2, 3, 4, 5);
        b.push(1, 2, 3, 4, 5);
        b.unshift(1, 2, 3);
        b.splice(7, 1);

        const items3 = a.toArray();

        expect(items3).toEqual(b);
        const removeResult3 = a.remove(1, 4);
        const spliceResult3 = b.splice(1, 4);

        expect(removeResult3).toEqual(spliceResult3);
        const items2 = a.toArray();

        expect(items2).toEqual(b);
    });

    it('Should remove a number of items at the front of the denque', () => {
        const a = new Deque([
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
        ]);
        const b = [];

        b.push(1, 2, 3, 4, 5, 6, 7, 8, 9);

        const removeResult2 = a.remove(0, 5);
        const spliceResult2 = b.splice(0, 5);

        expect(removeResult2).toEqual(spliceResult2);
        const items = a.toArray();

        expect(items).toEqual(b);
        a.unshift(5);
        a.unshift(4);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.push(1);
        a.push(2);
        a.push(3);
        a.push(4);
        a.push(5);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.remove(0, 11);
        b.unshift(1, 2, 3, 4, 5);
        b.push(1, 2, 3, 4, 5);
        b.unshift(1, 2, 3);
        b.splice(0, 11);

        const items3 = a.toArray();

        expect(items3).toEqual(b);
        const removeResult = a.remove(0, 1);
        const spliceResult = b.splice(0, 1);

        expect(removeResult).toEqual(spliceResult);
        const items2 = a.toArray();

        expect(items2).toEqual(b);
    });

    it('Should remove a number of items at the back of the denque', () => {
        const a = new Deque([
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
        ]);
        const b = [];

        b.push(1, 2, 3, 4, 5, 6, 7, 8, 9);

        const removeResult = a.remove(5, 4);
        const spliceResult = b.splice(5, 4);

        expect(removeResult).toEqual(spliceResult);
        const items = a.toArray();

        expect(items).toEqual(b);
        a.unshift(5);
        a.unshift(4);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.push(1);
        a.push(2);
        a.push(3);
        a.push(4);
        a.push(5);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.remove(16, 3);
        b.unshift(1, 2, 3, 4, 5);
        b.push(1, 2, 3, 4, 5);
        b.unshift(1, 2, 3);
        b.splice(16, 3);

        const items3 = a.toArray();

        expect(items3).toEqual(b);
        const removeResult2 = a.remove(5, 100);
        const spliceResult2 = b.splice(5, 100);

        expect(removeResult2).toEqual(spliceResult2);
        const items2 = a.toArray();

        expect(items2).toEqual(b);
    });

    it('Should remove a number of items somewhere in the middle of the denque', () => {
        const a = new Deque([
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
        ]);
        const b = [];

        b.push(1, 2, 3, 4, 5, 6, 7, 8, 9);

        const removeResult2 = a.remove(3, 3);
        const spliceResult2 = b.splice(3, 3);

        expect(removeResult2).toEqual(spliceResult2);
        const items = a.toArray();

        expect(items).toEqual(b);
        a.unshift(5);
        a.unshift(4);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.push(1);
        a.push(2);
        a.push(3);
        a.push(4);
        a.push(5);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        // console.log(a.toArray())
        a.remove(8, 6);
        b.unshift(1, 2, 3, 4, 5);
        b.push(1, 2, 3, 4, 5);
        b.unshift(1, 2, 3);
        b.splice(8, 6);

        const items3 = a.toArray();

        expect(items3).toEqual(b);
        const removeResult = a.remove(3, 3);
        const spliceResult = b.splice(3, 3);

        expect(removeResult).toEqual(spliceResult);
        const items2 = a.toArray();

        expect(items2).toEqual(b);
    });

    it('Should clear denque', () => {
        const a = new Deque([
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
        ]);
        const b = [];

        b.push(1, 2, 3, 4, 5, 6, 7, 8, 9);
        a.remove(0, 9);
        b.splice(0, 9);
        const items = a.toArray();

        expect(items).toEqual(b);
    });
});

describe('Denque.prototype.splice', () => {
    it('Should remove and add items like native splice method at the front of denque', () => {
        const a = new Deque<number | number[]>([
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
        ]);
        const b: Array<number | number[]> = [];

        b.push(1, 2, 3, 4, 5, 6, 7, 8, 9);

        const spliceResult3 = a.splice(0, 2, 14, 15, 16);

        expect(spliceResult3).toEqual([
            1,
            2,
        ]);
        a.splice(0, 0, [
            11,
            12,
            13,
        ]);

        b.splice(0, 2, 14, 15, 16);
        b.splice(0, 0, [
            11,
            12,
            13,
        ]);

        const items2 = a.toArray();

        expect(items2).toEqual(b);
        a.unshift(5);
        a.unshift(4);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.push(1);
        a.push(2);
        a.push(3);
        a.push(4);
        a.push(5);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.splice(0, 0, 17, 18, 19);
        b.unshift(1, 2, 3, 4, 5);
        b.push(1, 2, 3, 4, 5);
        b.unshift(1, 2, 3);
        b.splice(0, 0, 17, 18, 19);
        const items = a.toArray();

        expect(items).toEqual(b);
        const spliceResult = a.splice(0, 2);
        const spliceResult2 = b.splice(0, 2);

        expect(spliceResult).toEqual(spliceResult2); // remove
        const items3 = a.toArray();

        expect(items3).toEqual(b);
    });

    it('Should remove and add items like native splice method at the end of denque', () => {
        const a = new Deque<number | number[]>([
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
        ]);
        const b: Array<number | number[]> = [];

        b.push(1, 2, 3, 4, 5, 6, 7, 8, 9);

        const spliceResult = a.splice(a.length - 1, 1, 14, 15, 16);

        expect(spliceResult).toEqual([9]); // remove then add
        a.splice(a.length, 0, [
            11,
            12,
            13,
        ]); // add

        b.splice(b.length - 1, 1, 14, 15, 16);
        b.splice(b.length, 0, [
            11,
            12,
            13,
        ]);
        const items = a.toArray();

        expect(items).toEqual(b);
        a.unshift(5);
        a.unshift(4);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.push(1);
        a.push(2);
        a.push(3);
        a.push(4);
        a.push(5);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.splice(a.length, 0, 17, 18, 19);
        b.unshift(1, 2, 3, 4, 5);
        b.push(1, 2, 3, 4, 5);
        b.unshift(1, 2, 3);
        b.splice(b.length, 0, 17, 18, 19);
        const items2 = a.toArray();

        expect(items2).toEqual(b);
        a.splice(18, 0, 18, 19);
        b.splice(18, 0, 18, 19);
        const items3 = a.toArray();

        expect(items3).toEqual(b);
        a.splice(21, 0, 1, 2, 3, 4, 5, 6);
        b.splice(21, 0, 1, 2, 3, 4, 5, 6);
        const items4 = a.toArray();

        expect(items4).toEqual(b);
        const spliceResult2 = a.splice(a.length - 1, 2);
        const spliceResult3 = b.splice(b.length - 1, 2);

        expect(spliceResult2).toEqual(spliceResult3); // remove
        const items5 = a.toArray();

        expect(items5).toEqual(b);
    });

    it('Should remove and add items like native splice method somewhere in the middle of denque', () => {
        const a = new Deque<number | number[]>([
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
        ]);
        const b: Array<number | number[]> = [];

        b.push(1, 2, 3, 4, 5, 6, 7, 8, 9);

        a.splice(2, 0, [
            11,
            12,
            13,
        ]);
        const spliceResult6 = a.splice(7, 2, 14, 15, 16);

        expect(spliceResult6).toEqual([
            7,
            8,
        ]); // remove then add
        const spliceResult3 = a.splice(10, 1, 17, 18);

        expect(spliceResult3).toEqual([9]);

        b.splice(2, 0, [
            11,
            12,
            13,
        ]);
        b.splice(7, 2, 14, 15, 16);
        b.splice(10, 1, 17, 18);
        const items = a.toArray();

        expect(items).toEqual(b);
        a.unshift(5);
        a.unshift(4);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        a.push(1);
        a.push(2);
        a.push(3);
        a.push(4);
        a.push(5);
        a.unshift(3);
        a.unshift(2);
        a.unshift(1);
        b.unshift(1, 2, 3, 4, 5);
        b.push(1, 2, 3, 4, 5);
        b.unshift(1, 2, 3);

        const spliceResult4 = a.splice(3, 3, 16, 15, 14);
        const spliceResult5 = b.splice(3, 3, 16, 15, 14);

        expect(spliceResult4).toEqual(spliceResult5);
        const items2 = a.toArray();

        expect(items2).toEqual(b);
        const spliceResult = a.splice(6, 1);
        const spliceResult2 = b.splice(6, 1);

        expect(spliceResult).toEqual(spliceResult2);
        const items3 = a.toArray();

        expect(items3).toEqual(b);
    });

    it('Should return undefined when index or count is invalid', () => {
        const a = new Deque();
        const b = new Deque();

        b.push('foobar');
        b.push('foobaz');
        expect(a.length).toBe(0);
        // @ts-expect-error -- wrong type
        const spliceResult5 = a.splice('foobar');

        expect(spliceResult5).toBeUndefined();
        const spliceResult = b.splice(-1, 0);

        expect(spliceResult).toBeUndefined();
        const spliceResult2 = b.splice(-5, 1);

        expect(spliceResult2).toBeUndefined();
        const spliceResult3 = b.splice(66, 0);

        expect(spliceResult3).toBeUndefined();
        // @ts-expect-error -- wrong type
        const spliceResult4 = a.splice({});

        expect(spliceResult4).toBeUndefined();
        expect(a.length).toBe(0);
    });

    it('Should return undefined when the queue is empty', () => {
        const a = new Deque();

        expect(a.length).toBe(0);
        const spliceResult = a.splice(1, 0);

        expect(spliceResult).toBeUndefined();
    });

    it('Should return undefined when trying to remove further than current size', () => {
        const a = new Deque();

        a.push('foobar');
        a.push('foobar1');
        a.push('foobar2');
        a.push('foobar3');
        expect(a.length).toBe(4);
        const spliceResult = a.splice(4, 234);

        expect(spliceResult).toBeUndefined();
    });

    it('Should remove and add items like native splice method to the empty denque', () => {
        const a = new Deque();

        const spliceResult = a.splice(0, 0, 1);

        expect(spliceResult).toEqual([]);
        const items = a.toArray();

        expect(items).toEqual([1]);
        a.clear();
        const spliceResult3 = a.splice(0, 0, 1, 2, 3, 4, 5);

        expect(spliceResult3).toEqual([]);
        const items4 = a.toArray();

        expect(items4).toEqual([
            1,
            2,
            3,
            4,
            5,
        ]);
        a.clear();
        const spliceResult2 = a.splice(0, 1, 1, 2);

        expect(spliceResult2).toBeUndefined(); // try to add and remove together
        const items3 = a.toArray();

        expect(items3).toEqual([
            1,
            2,
        ]);

        const b = new Deque<number>([]); // initialized via empty array

        const spliceResult4 = b.splice(0, 0, 1);

        expect(spliceResult4).toEqual([]);
        const items2 = b.toArray();

        expect(items2).toEqual([1]);
    });

    it('pop should shrink array when mostly empty', () => {
        const a = new Deque();

        for (let i = 0; i < 50000; i++) {
            a.push(i);
        }

        const maskA = a._capacityMask;

        for (let ii = 0; ii < 35000; ii++) {
            a.pop();
        }

        const maskB = a._capacityMask;

        expect(maskA > maskB).toBe(true);
    });
});
