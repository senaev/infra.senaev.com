import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import {
    hashBytes, MAX_FILE_BYTES, readFileBytes, resolveExistingFile,
} from '../access/vaultFiles';
import { isNotePath } from '../access/vaultAccess';
import {
    type FolderEntry, listFolder, walkVault,
} from '../access/walkVault';
import {
    getDiaryDate, isDiaryRangeRequested, matchesNoteScope, type NoteScope,
} from '../noteScope';
import type { VaultToolsConfig } from '../vaultToolsConfig';

async function describeEntry(config: VaultToolsConfig, entry: FolderEntry, execution: CommandExecution, includeAttachments = false) {
    await execution.checkpoint();
    if (entry.type === 'folder') {
        return entry;
    }

    const absolutePath = join(config.root, entry.path);

    const stats = await stat(absolutePath);
    const diaryDate = getDiaryDate(config, entry.path);
    const metadata: { hash?: string; hashUnavailable?: string } = {};

    if (includeAttachments) {
        if (stats.size > MAX_FILE_BYTES) {
            metadata.hashUnavailable = 'File exceeds 25 MiB';
        } else {
            const resolvedPath = await resolveExistingFile(config, entry.path, execution);
            const fileBytes = await readFileBytes(resolvedPath, execution);

            metadata.hash = hashBytes(fileBytes);
        }
    }

    return {
        ...entry,
        ...metadata,
        ...diaryDate !== null && { diaryDate },
        size: stats.size,
        modified: stats.mtime.toISOString(),
    };
}

export type ListCommandInput = {
    scope: NoteScope;
    includeAttachments?: boolean;
    recursive: boolean;
    offset: number;
    limit: number;
};

/**
 * Lists notes and folders. Without filters it shows one folder level, like a file
 * explorer; with `recursive`, a glob or a diary range it lists matching notes at any depth.
 */
export async function listCommand(config: VaultToolsConfig, input: ListCommandInput, execution: CommandExecution) {
    execution.throwIfAborted();
    const {
        scope, recursive, offset, limit,
    } = input;
    const isRecursive = recursive || scope.matchesGlob !== null || isDiaryRangeRequested(scope);
    let entries: FolderEntry[];
    let walkErrors: { path: string; message: string }[] = [];

    if (isRecursive) {
        const walk = await walkVault(config, scope.folder, execution);

        entries = walk.files
            .filter((path) => {
                return (input.includeAttachments === true || isNotePath(config, path)) && matchesNoteScope(config, scope, path);
            })
            .map((path) => {
                return {
                    path,
                    type: 'file',
                };
            });
        walkErrors = walk.errors;
    } else {
        entries = (await listFolder(config, scope.folder, execution))
            .filter((entry) => {
                return entry.type === 'folder' || input.includeAttachments === true || isNotePath(config, entry.path);
            });
    }

    const page = entries.slice(offset, offset + limit);
    const nextOffset = offset + page.length < entries.length ? offset + page.length : null;

    const describedEntries = [];
    const entryErrors: { path: string; message: string }[] = [];

    for (const entry of page) {
        try {
            const describedEntry = await describeEntry(config, entry, execution, input.includeAttachments);

            describedEntries.push(describedEntry);
        } catch (error) {
            execution.throwIfAborted();
            entryErrors.push({
                path: entry.path,
                message: stringifyUnknownError(error),
            });
        }
    }

    execution.throwIfAborted();

    return {
        folder: scope.folder,
        recursive: isRecursive,
        total: entries.length,
        offset,
        limit,
        nextOffset,
        entries: describedEntries,
        complete: walkErrors.length === 0 && entryErrors.length === 0,
        entryErrors,
        walkErrors,
    };
}

export type ListCommandResult = Awaited<ReturnType<typeof listCommand>>;
