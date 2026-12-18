import { join, posix } from 'node:path';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isAlreadyExistsError } from 'senaev-utils/src/utils/Error/isAlreadyExistsError/isAlreadyExistsError';
import { createFileIfNotExists } from 'senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite';
import { createFileDiffAsync } from 'senaev-utils/src/files/createFileDiffAsync';
import { withExclusiveFileWrite } from 'senaev-utils/src/files/withExclusiveFileWrite';
import { invalidArguments, CommandError } from 'senaev-utils/src/commands/CommandError';
import { getObjectKeys } from 'senaev-utils/src/utils/Object/getObjectKeys/getObjectKeys';

import {
    prepareNewNote, normalizeVaultPath, assertNotePath,
} from '../access/vaultAccess';
import { formatFrontmatterBlock } from '../markdown/frontmatter';
import type { VaultToolsConfig } from '../vaultToolsConfig';

/** `Ideas` and `Ideas.md` both mean the note `Ideas.md`; other extensions are refused later. */
export function withNoteExtension(config: VaultToolsConfig, path: string): string {
    return posix.extname(path) === '' ? `${path}${config.noteExtension}` : path;
}

export type CreateCommandInput = {
    path: string;
    content: string;
    frontmatter: Record<string, unknown> | undefined;
};

/** Creates a new note, with missing parent folders. Fails if anything already exists there. */
export async function createCommand(config: VaultToolsConfig, input: CreateCommandInput, execution: CommandExecution) {
    execution.throwIfAborted();
    const normalizedPath = normalizeVaultPath(input.path, 'path');

    const path = withNoteExtension(config, normalizedPath);
    const { content, frontmatter } = input;

    if (frontmatter !== undefined && content.startsWith('---')) {
        throw invalidArguments('Give the frontmatter either in "frontmatter" or inside "content", not both');
    }

    const fullContent = frontmatter === undefined || getObjectKeys(frontmatter).length === 0
        ? content
        : `${formatFrontmatterBlock(frontmatter)}${content}`;

    const lockPath = join(config.root, path);

    return await withExclusiveFileWrite({
        path: lockPath,
        execution,
        run: async () => {
            assertNotePath(config, path);
            const diff = await createFileDiffAsync(path, '', fullContent, execution);
            const absolutePath = await prepareNewNote(config, path, execution);

            const created = createFileIfNotExists({
                absolutePath,
                content: fullContent,
                signal: execution.signal,
            });

            await created.catch((error: unknown) => {
                execution.throwIfAborted();
                if (isAlreadyExistsError(error)) {
                    throw new CommandError('already_exists', `"${path}" already exists; use patch to change it`);
                }

                throw error;
            });
            execution.updateChangedFilesList(path);

            return {
                path,
                ...diff,
            };
        },
    });
}

export type CreateCommandResult = Awaited<ReturnType<typeof createCommand>>;
