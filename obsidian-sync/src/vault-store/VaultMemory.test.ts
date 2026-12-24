import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import {
    describe, expect, it, vi,
} from 'vitest';

import { VaultMemory } from './VaultMemory';

const MEGABYTE: Bytes = 1024 * 1024;

function setUp() {
    const onRemoval = vi.fn();
    const memory = new VaultMemory(onRemoval);

    return {
        memory,
        onRemoval,
        remember: (path: string, bytes: Buffer) => memory.remember(path, {
            bytes,
            version: null,
        }),
    };
}

describe('VaultMemory', () => {
    it('removes the least recently used files over the memory limit', () => {
        const {
            memory, onRemoval, remember,
        } = setUp();
        // One buffer for all files: the limit counts its size for each of them.
        const content = Buffer.alloc(8 * MEGABYTE);

        for (let index = 0; index < 32; index++) {
            remember(`${index}.png`, content);
        }

        memory.get('0.png');
        remember('32.png', content);

        const usedAgain = memory.get('0.png');
        const leastRecentlyUsed = memory.get('1.png');
        const usage = memory.usage();

        expect(usedAgain).toBe(content);
        expect(leastRecentlyUsed).toBeUndefined();
        expect(usage).toEqual({
            files: 32,
            bytes: 256 * MEGABYTE,
        });
        expect(onRemoval.mock.calls).toEqual([['limit']]);
    });

    it('does not keep a file over 10 MB, nor its older copy', () => {
        const { memory, remember } = setUp();
        const small = Buffer.from('small');
        const large = Buffer.alloc((10 * MEGABYTE) + 1);

        remember('file.bin', small);
        remember('file.bin', large);
        const remembered = memory.get('file.bin');

        expect(remembered).toBeUndefined();
    });

    it('keeps an empty file', () => {
        const { memory, remember } = setUp();
        const empty = Buffer.alloc(0);

        remember('empty.md', empty);
        const remembered = memory.get('empty.md');

        expect(remembered).toBe(empty);
    });
});
