import { posix } from 'node:path';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { createFileDiffAsync } from 'senaev-utils/src/files/createFileDiffAsync';
import { invalidArguments } from 'senaev-utils/src/commands/CommandError';
import { getObjectKeys } from 'senaev-utils/src/utils/Object/getObjectKeys/getObjectKeys';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

import { normalizeVaultPath, assertNotePath } from '../access/vaultAccess';
import { formatFrontmatterBlock } from '../markdown/frontmatter';
import type { VaultToolsConfig } from '../vaultToolsConfig';

/** `Ideas` and `Ideas.md` both mean the note `Ideas.md`; other extensions are refused later. */
export function withNoteExtension(config: VaultToolsConfig, path: string): string {
    if (posix.extname(path) === '') {
        return `${path}${config.noteExtension}`;
    }

    return path;
}

export type CreateCommandInput = {
    path: string;
    content: string;
    frontmatter: JsonObject | undefined;
};

/** Creates a new note, with missing parent folders. Fails if anything already exists there. */
export async function createCommand(config: VaultToolsConfig, input: CreateCommandInput, execution: CommandExecution) {
    execution.throwIfAborted();
    const normalizedPath = normalizeVaultPath(input.path);

    const path = withNoteExtension(config, normalizedPath);
    const { content, frontmatter } = input;

    if (frontmatter !== undefined && content.startsWith('---')) {
        throw invalidArguments('Give the frontmatter either in "frontmatter" or inside "content", not both');
    }

    const fullContent = frontmatter === undefined || getObjectKeys(frontmatter).length === 0
        ? content
        : `${formatFrontmatterBlock(frontmatter)}${content}`;

    assertNotePath(config, path);
    const diff = await createFileDiffAsync(path, '', fullContent, execution);

    await config.files.write({
        writes: [
            {
                operation: 'create',
                path,
                content: Buffer.from(fullContent),
            },
        ],
        execution,
    });

    return {
        path,
        ...diff,
    };
}

export type CreateCommandResult = Awaited<ReturnType<typeof createCommand>>;
