// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import {
    describe, expect, it,
} from 'vitest';

import { noop } from '../../utils/Function/noop';
import { ObservableMap } from '../../utils/Map/ObservableMap/ObservableMap';

import { useObservableMap } from './useObservableMap';

describe('useObservableMap', () => {
    it('should initialize with provided map', () => {
        const initialMap = new Map([
            [
                'key1',
                'value1',
            ],
            [
                'key2',
                'value2',
            ],
        ]);

        const { result } = renderHook(() => {
            return useObservableMap(initialMap);
        });

        const item2 = result.current[0].get('key1');

        expect(item2).toBe('value1');
        const item = result.current[0].get('key2');

        expect(item).toBe('value2');
        expect(result.current[1]).toBe(0);
    });

    it('should set new values and trigger reload', () => {
        const initialMap = new Map();
        const { result } = renderHook(() => {
            return useObservableMap(initialMap);
        });

        expect(result.current[1]).toBe(0);

        act(() => {
            result.current[0].set('newKey', 'newValue');
        });

        const item = result.current[0].get('newKey');

        expect(item).toBe('newValue');
        expect(result.current[1]).toBe(1);
    });

    it('should not trigger reload when setting same value', () => {
        const initialMap = new Map([
            [
                'key1',
                'value1',
            ],
        ]);
        const { result } = renderHook(() => {
            return useObservableMap(initialMap);
        });

        expect(result.current[1]).toBe(0);

        act(() => {
            result.current[0].set('key1', 'value1');
        });

        const item = result.current[0].get('key1');

        expect(item).toBe('value1');
        expect(result.current[1]).toBe(0);
    });

    it('should update existing values and trigger reload', () => {
        const initialMap = new Map([
            [
                'key1',
                'value1',
            ],
        ]);
        const { result } = renderHook(() => {
            return useObservableMap(initialMap);
        });

        expect(result.current[1]).toBe(0);

        act(() => {
            result.current[0].set('key1', 'updatedValue');
        });

        const item = result.current[0].get('key1');

        expect(item).toBe('updatedValue');
        expect(result.current[1]).toBe(1);
    });

    it('should delete keys and trigger reload', () => {
        const initialMap = new Map([
            [
                'key1',
                'value1',
            ],
            [
                'key2',
                'value2',
            ],
        ]);
        const { result } = renderHook(() => {
            return useObservableMap(initialMap);
        });

        expect(result.current[1]).toBe(0);

        act(() => {
            const deleted = result.current[0].delete('key1');

            expect(deleted).toBe(true);
        });

        const item2 = result.current[0].get('key1');

        expect(item2).toBeUndefined();
        const item = result.current[0].get('key2');

        expect(item).toBe('value2');
        expect(result.current[1]).toBe(1);
    });

    it('should not trigger reload when deleting non-existent key', () => {
        const initialMap = new Map([
            [
                'key1',
                'value1',
            ],
        ]);
        const { result } = renderHook(() => {
            return useObservableMap(initialMap);
        });

        expect(result.current[1]).toBe(0);

        act(() => {
            const deleted = result.current[0].delete('nonExistentKey');

            expect(deleted).toBe(false);
        });

        expect(result.current[1]).toBe(0);
    });

    it('should provide keys iterator', () => {
        const initialMap = new Map([
            [
                'key1',
                'value1',
            ],
            [
                'key2',
                'value2',
            ],
        ]);
        const { result } = renderHook(() => {
            return useObservableMap(initialMap);
        });

        const keysResult = result.current[0].keys();
        const keys = Array.from(keysResult);

        expect(keys).toEqual([
            'key1',
            'key2',
        ]);
    });

    it('should provide entries iterator', () => {
        const initialMap = new Map([
            [
                'key1',
                'value1',
            ],
            [
                'key2',
                'value2',
            ],
        ]);
        const { result } = renderHook(() => {
            return useObservableMap(initialMap);
        });

        const entriesResult = result.current[0].entries();
        const entries = Array.from(entriesResult);

        expect(entries).toEqual([
            [
                'key1',
                'value1',
            ],
            [
                'key2',
                'value2',
            ],
        ]);
    });

    it('should provide values iterator', () => {
        const initialMap = new Map([
            [
                'key1',
                'value1',
            ],
            [
                'key2',
                'value2',
            ],
        ]);
        const { result } = renderHook(() => {
            return useObservableMap(initialMap);
        });

        const valuesResult = result.current[0].values();
        const values = Array.from(valuesResult);

        expect(values).toEqual([
            'value1',
            'value2',
        ]);
    });

    it('should provide forEach method', () => {
        const initialMap = new Map([
            [
                'key1',
                'value1',
            ],
            [
                'key2',
                'value2',
            ],
        ]);
        const { result } = renderHook(() => {
            return useObservableMap(initialMap);
        });

        const forEachResults: Array<[string, string]> = [];

        result.current[0].forEach((value, key) => {
            forEachResults.push([
                key,
                value,
            ]);
        });

        expect(forEachResults).toEqual([
            [
                'key1',
                'value1',
            ],
            [
                'key2',
                'value2',
            ],
        ]);
    });

    it('should check if key exists with has method', () => {
        const initialMap = new Map([
            [
                'key1',
                'value1',
            ],
            [
                'key2',
                'value2',
            ],
        ]);
        const { result } = renderHook(() => {
            return useObservableMap(initialMap);
        });

        const hasItem2 = result.current[0].has('key1');

        expect(hasItem2).toBe(true);
        const hasItem = result.current[0].has('key2');

        expect(hasItem).toBe(true);
        const hasItem3 = result.current[0].has('nonExistentKey');

        expect(hasItem3).toBe(false);
    });

    it('should work with different data types', () => {
        const initialMap = new Map<unknown, unknown>([
            [
                1,
                'number key',
            ],
            [
                'string',
                42,
            ],
            [
                true,
                { complex: 'object' },
            ],
        ]);
        const { result } = renderHook(() => {
            return useObservableMap(initialMap);
        });

        const item2 = result.current[0].get(1);

        expect(item2).toBe('number key');
        const item = result.current[0].get('string');

        expect(item).toBe(42);
        const item3 = result.current[0].get(true);

        expect(item3).toEqual({ complex: 'object' });
    });

    it('should handle multiple operations and increment reload index', () => {
        const initialMap = new Map();
        const { result } = renderHook(() => {
            return useObservableMap(initialMap);
        });

        expect(result.current[1]).toBe(0);

        act(() => {
            result.current[0].set('key1', 'value1');
        });
        expect(result.current[1]).toBe(1);

        act(() => {
            result.current[0].set('key2', 'value2');
        });
        expect(result.current[1]).toBe(2);

        act(() => {
            result.current[0].set('key2', 'value2');
        });
        expect(result.current[1]).toBe(2);

        act(() => {
            result.current[0].set('key2', 'value3');
        });
        expect(result.current[1]).toBe(3);

        act(() => {
            result.current[0].delete('key1');
        });
        expect(result.current[1]).toBe(4);
    });

    it('type have backward compatibility with Map', () => {
        const initialMap = new ObservableMap<string, number>();
        const mapAsState: Map<string, number> = initialMap;

        noop(mapAsState);
    });
});
