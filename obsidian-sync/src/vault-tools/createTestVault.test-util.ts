import {
    mkdir, mkdtemp, rm, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';
import { getObjectEntries } from 'senaev-utils/src/utils/Object/getObjectEntries/getObjectEntries';

import { readDiskEntries } from '../sync-server/readDiskEntries';
import { ServerIndex } from '../vault-store/ServerIndex';
import { VaultStore } from '../vault-store/VaultStore';

import { createVaultToolsConfig, type VaultToolsConfig } from './vaultToolsConfig';

export type TestVault = {
    root: AbsolutePath;
    store: VaultStore;
    config: VaultToolsConfig;
    /** The absolute path of a file in the test vault. */
    path: (relativePath: string) => string;
    /** For a test that wrote to the disk itself: saves all files of the disk to the index, as the check of the disk does. */
    saveDiskToIndex: () => Promise<void>;
    remove: () => Promise<void>;
};

/** A real vault folder on disk with the given files, which are also in the index, for tests only. */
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

    const index = new ServerIndex(':memory:');
    const storeOptions = {
        root,
        index,
    };
    const store = new VaultStore(storeOptions);
    const fileManager = store.createFileManagerForSource('mcp');
    // Another store, so these reads are not in the metrics of the tested one.
    const diskReader = new VaultStore(storeOptions).createFileManagerForSource('sync');
    const saveDiskToIndex = async () => {
        const diskEntries = await readDiskEntries({
            files: diskReader,
            knownEntries: new Map(),
            execution: createCommandExecution(),
        });
        const changes = Array.from(diskEntries, ([
            path,
            entry,
        ]) => {
            return {
                path,
                entry,
            };
        });

        index.saveChanges(changes);
    };

    await saveDiskToIndex();

    return {
        root,
        store,
        config: createVaultToolsConfig(fileManager),
        path: (relativePath) => join(root, relativePath),
        saveDiskToIndex,
        remove: () => rm(root, {
            recursive: true,
            force: true,
        }),
    };
}
