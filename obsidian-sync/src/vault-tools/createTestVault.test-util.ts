import {
    mkdir, mkdtemp, rm, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';
import { getObjectEntries } from 'senaev-utils/src/utils/Object/getObjectEntries/getObjectEntries';

import { createTestVaultStore } from '../vault-store/createTestVaultStore.test-util';

import { createVaultToolsConfig, type VaultToolsConfig } from './vaultToolsConfig';

export type TestVault = {
    root: AbsolutePath;
    config: VaultToolsConfig;
    /** The absolute path of a file in the test vault. */
    path: (relativePath: string) => string;
    remove: () => Promise<void>;
};

/** A real vault folder on disk with the given files, for tests only. */
export async function createTestVault(files: Record<string, string | Uint8Array>): Promise<TestVault> {
    const tempDirectory = tmpdir();
    const directoryPrefix = join(tempDirectory, 'vault-tools-test-');

    const root = await mkdtemp(directoryPrefix);

    for (const [
        relativePath,
        content,
    ] of getObjectEntries(files)) {
        const targetPath = join(root, relativePath);
        const targetDirectory = dirname(targetPath);

        await mkdir(targetDirectory, { recursive: true });
        await writeFile(targetPath, content, 'utf8');
    }

    const fileManager = createTestVaultStore(root).createFileManagerForSource('mcp');

    return {
        root,
        config: createVaultToolsConfig(fileManager),
        path: (relativePath) => join(root, relativePath),
        remove: () => rm(root, {
            recursive: true,
            force: true,
        }),
    };
}
