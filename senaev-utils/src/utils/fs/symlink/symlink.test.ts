import { lstat, readlink } from 'node:fs/promises';

import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { ensureSymlink } from './symlink';

afterEach(() => {
    vi.useRealTimers();
});

describe('ensureSymlink', () => {
    it('keeps an existing symlink to the correct target even before the target exists', async () => {
        const symlinkPath = '/agent/auth.json';
        const target = '/shared/auth.json';

        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
        await ensureSymlink(symlinkPath, target);
        const original = await lstat(symlinkPath);

        vi.setSystemTime(new Date('2026-01-01T00:00:01Z'));
        await ensureSymlink(symlinkPath, target);
        const current = await lstat(symlinkPath);

        expect(current.birthtimeMs).toBe(original.birthtimeMs);
    });

    it('replaces a symlink pointing to a different target', async () => {
        const symlinkPath = '/bot/auth.json';

        await ensureSymlink(symlinkPath, '/old/auth.json');
        await ensureSymlink(symlinkPath, '/shared/auth.json');
        const target = await readlink(symlinkPath);

        expect(target).toBe('/shared/auth.json');
    });
});
