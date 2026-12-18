import {
    mkdir, mkdtemp, realpath, rm, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { getObjectEntries } from 'senaev-utils/src/utils/Object/getObjectEntries/getObjectEntries';

import { createCodeToolsConfig, type CodeToolsConfig } from './codeToolsConfig';

export type TestRepositories = {
    config: CodeToolsConfig;
    /** The temporary folder that holds the repositories; it is not a repository itself. */
    root: string;
    /** The absolute path of a file in a test repository. */
    path: (repository: string, relativePath?: string) => string;
    remove: () => Promise<void>;
};

/**
 * A temporary folder with one folder per repository, for tests only. Tests keep files in
 * memory, so each repository gets a `.git/HEAD` marker instead of a real `git init`.
 */
export async function createTestRepositories(repos: Record<string, Record<string, string>>): Promise<TestRepositories> {
    const tempDirectory = tmpdir();
    const tempDirectoryPrefix = join(tempDirectory, 'code-tools-test-');
    const createdDirectory = await mkdtemp(tempDirectoryPrefix);
    const root = await realpath(createdDirectory);
    const config = createCodeToolsConfig(process.env);

    for (const [
        repository,
        files,
    ] of getObjectEntries(repos)) {
        const repositoryFiles = {
            '.git/HEAD': 'ref: refs/heads/main\n',
            ...files,
        };

        for (const [
            relativePath,
            content,
        ] of getObjectEntries(repositoryFiles)) {
            const filePath = join(root, repository, relativePath);
            const directory = dirname(filePath);

            await mkdir(directory, { recursive: true });
            await writeFile(filePath, content, 'utf8');
        }
    }

    return {
        config,
        root,
        path: (repository, relativePath = '') => join(root, repository, relativePath),
        remove: () => rm(root, {
            recursive: true,
            force: true,
        }),
    };
}
