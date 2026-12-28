import {
    describe, expect, it,
} from 'vitest';

import { mergeSettings } from './mergeSettings';

function merge({
    base, local, server,
}: { base: unknown; local: unknown; server: unknown }) {
    const result = mergeSettings({
        baseText: base === null ? null : JSON.stringify(base),
        localText: JSON.stringify(local),
        serverText: JSON.stringify(server),
    });
    const settings: unknown = result === null ? null : JSON.parse(result.text);

    return {
        settings,
        lostKeys: result?.keysWithLostLocalValue,
    };
}

describe('mergeSettings', () => {
    it.each([
        {
            name: 'B6: keeps the changes of different keys',
            base: {
                theme: 'light',
                fontSize: 16,
            },
            local: {
                theme: 'dark',
                fontSize: 16,
                onlyLocal: 1,
            },
            server: {
                theme: 'light',
                fontSize: 18,
                onlyServer: 2,
            },
            settings: {
                theme: 'dark',
                fontSize: 18,
                onlyLocal: 1,
                onlyServer: 2,
            },
            lostKeys: [],
        },
        {
            name: 'B6a: takes the server value when both sides changed the key',
            base: { color: { name: 'red' } },
            local: { color: { name: 'green' } },
            server: { color: { name: 'blue' } },
            settings: { color: { name: 'blue' } },
            lostKeys: ['color'],
        },
        {
            name: 'loses nothing when both sides changed the key in the same way',
            base: { color: 'red' },
            local: { color: 'blue' },
            server: { color: 'blue' },
            settings: { color: 'blue' },
            lostKeys: [],
        },
        {
            name: 'B6b: keeps a key that is changed here and removed there',
            base: { width: 700 },
            local: { width: 800 },
            server: {},
            settings: { width: 800 },
            lostKeys: [],
        },
        {
            name: 'B6b: keeps a key that is removed here and changed there',
            base: { width: 700 },
            local: {},
            server: { width: 800 },
            settings: { width: 800 },
            lostKeys: [],
        },
        {
            name: 'B6c: removes the keys that one side removed',
            base: {
                a: 1,
                b: null,
                c: 3,
            },
            local: {
                b: null,
                c: 3,
            },
            server: {
                a: 1,
                c: 3,
            },
            settings: { c: 3 },
            lostKeys: [],
        },
        {
            name: 'B6d: keeps the keys of both without a last synced version',
            base: null,
            local: {
                onlyLocal: 1,
                both: 'local',
            },
            server: {
                onlyServer: 2,
                both: 'server',
            },
            settings: {
                onlyLocal: 1,
                onlyServer: 2,
                both: 'server',
            },
            lostKeys: ['both'],
        },
        {
            name: 'B6e: merges a list by its items',
            base: [
                'a',
                'b',
                'c',
            ],
            local: [
                'a',
                'c',
                'added here',
            ],
            server: [
                'a',
                'b',
                'added there',
            ],
            settings: [
                'a',
                'added there',
                'added here',
            ],
            lostKeys: [],
        },
        {
            name: 'B6e: has an item that both sides added once',
            base: null,
            local: [
                'a',
                { id: 1 },
            ],
            server: [
                { id: 1 },
                'b',
            ],
            settings: [
                { id: 1 },
                'b',
                'a',
            ],
            lostKeys: [],
        },
    ])('$name', ({
        base, local, server, settings, lostKeys,
    }) => {
        const result = merge({
            base,
            local,
            server,
        });

        expect(result).toEqual({
            settings,
            lostKeys,
        });
    });

    it.each([
        {
            name: 'broken local JSON',
            local: '{"a":',
            server: '{"b":1}',
        },
        {
            name: 'broken server JSON',
            local: '{"a":1}',
            server: '{"b":',
        },
        {
            name: 'an object and a list',
            local: '{"a":1}',
            server: '["a"]',
        },
        {
            name: 'values that are not an object or a list',
            local: '1',
            server: '2',
        },
    ])('B6f: does not merge $name', ({ local, server }) => {
        const result = mergeSettings({
            baseText: '{}',
            localText: local,
            serverText: server,
        });

        expect(result).toBeNull();
    });
});
