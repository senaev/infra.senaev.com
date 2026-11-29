import {
    mkdir, mkdtemp, rm, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { createVaultToolsConfig, type VaultToolsConfig } from './vaultToolsConfig';

export type TestVault = {
    config: VaultToolsConfig;
    /** The absolute path of a file in the test vault. */
    path: (relativePath: string) => string;
    remove: () => Promise<void>;
};

/** A real vault folder on disk with the given files, for tests only. */
export async function createTestVault(files: Record<string, string>): Promise<TestVault> {
    const tempDirectory = tmpdir();
    const directoryPrefix = join(tempDirectory, 'vault-tools-test-');

    const root = await mkdtemp(directoryPrefix);

    for (const [
        relativePath,
        content,
    ] of Object.entries(files)) {
        const targetPath = join(root, relativePath);
        const targetDirectory = dirname(targetPath);

        await mkdir(targetDirectory, { recursive: true });
        await writeFile(targetPath, content, 'utf8');
    }

    return {
        config: createVaultToolsConfig(root),
        path: (relativePath) => {
            return join(root, relativePath);
        },
        remove: () => {
            return rm(root, {
                recursive: true,
                force: true,
            });
        },
    };
}
