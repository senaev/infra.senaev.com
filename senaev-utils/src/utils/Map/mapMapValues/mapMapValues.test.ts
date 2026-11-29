import {
    describe,
    expect,
    it,
} from 'vitest';

import { mapMapValues } from './mapMapValues';

describe('mapMapValues', () => {
    it('should transform all values in the map using the callback function', () => {
        const originalMap = new Map<string, number>([
            [
                'a',
                1,
            ],
            [
                'b',
                2,
            ],
            [
                'c',
                3,
            ],
        ]);

        const result = mapMapValues(originalMap, (value) => {
            return value * 2;
        });

        expect(result.size).toBe(3);
        const item = result.get('a');

        expect(item).toBe(2);
        const item2 = result.get('b');

        expect(item2).toBe(4);
        const item3 = result.get('c');

        expect(item3).toBe(6);
    });

    it('should pass both value and key to the callback function', () => {
        const originalMap = new Map<string, number>([
            [
                'x',
                10,
            ],
            [
                'y',
                20,
            ],
        ]);

        const result = mapMapValues(originalMap, (value, key) => {
            return `${key}:${value}`;
        });

        const item2 = result.get('x');

        expect(item2).toBe('x:10');
        const item = result.get('y');

        expect(item).toBe('y:20');
    });

    it('should not modify the original map', () => {
        const originalMap = new Map<string, number>([
            [
                'a',
                1,
            ],
            [
                'b',
                2,
            ],
        ]);

        const entriesResult = originalMap.entries();
        const originalEntries = Array.from(entriesResult);

        mapMapValues(originalMap, (value) => {
            return value * 10;
        });

        const entriesResult2 = originalMap.entries();
        const items = Array.from(entriesResult2);

        expect(items).toEqual(originalEntries);
    });

    it('should return an empty map when given an empty map', () => {
        const originalMap = new Map<string, number>();
        const result = mapMapValues(originalMap, (value) => {
            return value * 2;
        });

        expect(result.size).toBe(0);
        const entriesResult = result.entries();
        const items = Array.from(entriesResult);

        expect(items).toEqual([]);
    });

    it('should work with different value types', () => {
        const originalMap = new Map<string, string>([
            [
                'a',
                'hello',
            ],
            [
                'b',
                'world',
            ],
        ]);

        const result = mapMapValues(originalMap, (value) => {
            return value.toUpperCase();
        });

        const item2 = result.get('a');

        expect(item2).toBe('HELLO');
        const item = result.get('b');

        expect(item).toBe('WORLD');
    });

    it('should work with different key types', () => {
        const originalMap = new Map<number, string>([
            [
                1,
                'one',
            ],
            [
                2,
                'two',
            ],
        ]);

        const result = mapMapValues(originalMap, (value, key) => {
            return `${key}-${value}`;
        });

        const item2 = result.get(1);

        expect(item2).toBe('1-one');
        const item = result.get(2);

        expect(item).toBe('2-two');
    });

    it('should work with object keys', () => {
        const key1 = { id: 1 };
        const key2 = { id: 2 };
        const originalMap = new Map<object, number>([
            [
                key1,
                100,
            ],
            [
                key2,
                200,
            ],
        ]);

        const result = mapMapValues(originalMap, (value) => {
            return value / 10;
        });

        const item2 = result.get(key1);

        expect(item2).toBe(10);
        const item = result.get(key2);

        expect(item).toBe(20);
    });

    it('should work with complex transformation functions', () => {
        const originalMap = new Map<string, { count: number; name: string }>([
            [
                'user1',
                {
                    count: 5,
                    name: 'Alice',
                },
            ],
            [
                'user2',
                {
                    count: 3,
                    name: 'Bob',
                },
            ],
        ]);

        const result = mapMapValues(originalMap, (value, key) => {
            return {
                id: key,
                displayName: `${value.name} (${value.count})`,
            };
        });

        const item2 = result.get('user1');

        expect(item2).toEqual({
            id: 'user1',
            displayName: 'Alice (5)',
        });
        const item = result.get('user2');

        expect(item).toEqual({
            id: 'user2',
            displayName: 'Bob (3)',
        });
    });

    it('should handle callback that returns different types', () => {
        const originalMap = new Map<string, number>([
            [
                'a',
                1,
            ],
            [
                'b',
                2,
            ],
        ]);

        const result = mapMapValues(originalMap, (value) => {
            return value > 1;
        });

        const item2 = result.get('a');

        expect(item2).toBe(false);
        const item = result.get('b');

        expect(item).toBe(true);
    });

    it('should preserve map order', () => {
        const originalMap = new Map<string, number>([
            [
                'z',
                1,
            ],
            [
                'a',
                2,
            ],
            [
                'm',
                3,
            ],
        ]);

        const result = mapMapValues(originalMap, (value) => {
            return value * 2;
        });

        const keysResult = result.keys();
        const resultKeys = Array.from(keysResult);
        const keysResult2 = originalMap.keys();
        const originalKeys = Array.from(keysResult2);

        expect(resultKeys).toEqual(originalKeys);
    });
});
