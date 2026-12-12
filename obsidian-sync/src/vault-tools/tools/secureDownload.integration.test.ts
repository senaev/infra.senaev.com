import {
    open, utimes, writeFile,
} from 'node:fs/promises';

import {
    afterEach, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from '../createTestVault.test-util';

import { downloadTool } from './downloadTool';

vi.mock('node:fs/promises', async () => {
    const { memoryFsPromises: fs } = await import('senaev-utils/src/files/test-utils/memoryFs.test-util.js');

    return {
        ...fs,
        open: vi.fn(fs.open),
    };
});
let vault: TestVault;

afterEach(async () => {
    await vault?.remove();
});

it('rejects an in-place same-size change detected after hashing', async () => {
    vault = await createTestVault({ 'a.pdf': 'ordinary' });
    const { memoryFsPromises: actual } = await import('senaev-utils/src/files/test-utils/memoryFs.test-util.js');

    vi.mocked(open).mockImplementationOnce(async (...args) => {
        const handle = await actual.open(...args);
        const read = handle.read.bind(handle);

        vi.spyOn(handle, 'read').mockImplementationOnce(async (...readArgs: Parameters<typeof read>) => {
            const aPath = vault.path('a.pdf');

            await writeFile(aPath, 'modified');
            // Filesystem clocks can give rapid writes identical timestamps. Make the
            // simulated version change explicit without sleeping for another tick.

            await utimes(aPath, new Date(0), new Date(0));

            return await read(...readArgs);
        });

        return handle;
    });
    const downloadResult = downloadTool(vault.config, { path: 'a.pdf' });

    await expect(downloadResult).rejects.toMatchObject({
        code: 'conflict',
        details: { reason: 'version_changed' },
    });
});
