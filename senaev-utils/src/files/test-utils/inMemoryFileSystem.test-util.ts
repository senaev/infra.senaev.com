import { tmpdir } from 'node:os';

import { vol } from 'memfs';
import { vi } from 'vitest';

import { memoryFs } from './memoryFs.test-util';

// Tests read and write files in memory: production code and test helpers that import
// node:fs or node:fs/promises get memfs, so no test touches the disk. Each test file starts
// with an empty volume. A test that wraps node:fs itself
// wraps memoryFs or memoryFsPromises, not the real module.
vi.mock('node:fs', async () => {
    const { memoryFs: fs } = await import('./memoryFs.test-util');

    return {
        ...fs,
        default: fs,
    };
});

vi.mock('node:fs/promises', async () => {
    const { memoryFsPromises } = await import('./memoryFs.test-util');

    return {
        ...memoryFsPromises,
        default: memoryFsPromises,
    };
});

// Test files share workers, and memfs keeps one volume per worker: empty it before each file.
vol.reset();
const temporaryFolder = tmpdir();

memoryFs.mkdirSync(temporaryFolder, { recursive: true });
