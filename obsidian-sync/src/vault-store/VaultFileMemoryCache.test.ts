import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import {
    describe, expect, it, vi,
} from 'vitest';

import { VaultFileMemoryCache } from './VaultFileMemoryCache';

const MEGABYTE: Bytes = 1024 * 1024;

function setUp() {
    const onRemoval = vi.fn();
    const cache = new VaultFileMemoryCache({ onRemoval });

    return {
        cache,
        onRemoval,
        remember: (path: string, bytes: Buffer) => cache.remember(path, {
            bytes,
            version: null,
        }),
    };
}

describe('VaultFileMemoryCache', () => {
    it('removes the least recently used files over the memory limit', () => {
        const {
            cache, onRemoval, remember,
        } = setUp();
        // One buffer for all files: the limit counts its size for each of them.
        const content = Buffer.alloc(8 * MEGABYTE);

        for (let index = 0; index < 32; index++) {
            remember(`${index}.png`, content);
        }

        cache.get('0.png');
        remember('32.png', content);

        const usedAgain = cache.get('0.png');
        const leastRecentlyUsed = cache.get('1.png');
        const usage = cache.usage();

        expect(usedAgain).toBe(content);
        expect(leastRecentlyUsed).toBeUndefined();
        expect(usage).toEqual({
            files: 32,
            bytes: 256 * MEGABYTE,
        });
        expect(onRemoval.mock.calls).toEqual([['limit']]);
    });

    it('does not keep a file over 10 MB, nor its older copy', () => {
        const { cache, remember } = setUp();
        const small = Buffer.from('small');
        const large = Buffer.alloc((10 * MEGABYTE) + 1);

        remember('file.bin', small);
        remember('file.bin', large);
        const remembered = cache.get('file.bin');

        expect(remembered).toBeUndefined();
    });

    it('keeps an empty file', () => {
        const { cache, remember } = setUp();
        const empty = Buffer.alloc(0);

        remember('empty.md', empty);
        const remembered = cache.get('empty.md');

        expect(remembered).toBe(empty);
    });
});
