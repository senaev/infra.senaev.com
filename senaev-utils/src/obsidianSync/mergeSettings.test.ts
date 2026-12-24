import {
    describe, expect, it,
} from 'vitest';

import { mergeSettings } from './mergeSettings';

describe('mergeSettings', () => {
    it('merges by top-level key, and the server value wins', () => {
        const local = JSON.stringify({
            onlyLocal: 1,
            both: { local: true },
        });
        const server = JSON.stringify({
            both: { server: true },
            onlyServer: 2,
        });
        const text = mergeSettings(local, server);
        const merged: unknown = JSON.parse(text);

        expect(merged).toEqual({
            onlyLocal: 1,
            both: { server: true },
            onlyServer: 2,
        });
    });

    it.each([
        {
            name: 'a list',
            local: '["plugin-a"]',
            server: '["plugin-b"]',
        },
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
    ])('takes the server text for $name', ({ local, server }) => {
        const merged = mergeSettings(local, server);

        expect(merged).toBe(server);
    });
});
