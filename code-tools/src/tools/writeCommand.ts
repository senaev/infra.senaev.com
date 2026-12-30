import { stat } from 'node:fs/promises';

import { assertExpectedHash, hashContent } from 'senaev-utils/src/files/contentHash';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { invalidArguments, CommandError } from 'senaev-utils/src/commands/CommandError';
import { createFileIfNotExists } from 'senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite';
import { isAlreadyExistsError } from 'senaev-utils/src/utils/Error/isAlreadyExistsError/isAlreadyExistsError';
import { createFileDiffAsync } from 'senaev-utils/src/files/createFileDiffAsync';
import { updateTextFileExclusively } from 'senaev-utils/src/files/updateTextFileExclusively';
import { withExclusiveFileWrite } from 'senaev-utils/src/files/withExclusiveFileWrite';

import type { CodeToolsConfig } from './codeToolsConfig';
import {
    createParentFolders, normalizeAbsolutePath, resolveExistingFile,
} from './fileAccess';

async function isFolder(path: string): Promise<boolean> {
    try {
        return (await stat(path)).isDirectory();
    } catch {
        return false;
    }
}

function folderError(path: string) {
    return invalidArguments(`"${path}" is a folder; "path" must name a file`);
}

async function createFile(path: string, content: string, execution: CommandExecution) {
    // Checked before the write too, which first creates a temporary file in the parent folder.
    if (await isFolder(path)) {
        throw folderError(path);
    }

    const diff = await createFileDiffAsync(path, '', content, execution);

    try {
        await createParentFolders(path, execution);
        await createFileIfNotExists({
            absolutePath: path,
            content,
            modifiedAt: undefined,
            signal: execution.signal,
        });
        execution.updateChangedFilesList(path);
    } catch (error) {
        execution.throwIfAborted();
        if (isAlreadyExistsError(error)) {
            if (await isFolder(path)) {
                throw folderError(path);
            }

            throw new CommandError('already_exists', `"${path}" already exists; read it and pass its "hash" as "expectedHash" to replace it`);
        }

        throw error;
    }

    return {
        original: '',
        diff,
    };
}

/** Replaces the whole file, but only the version the caller read. */
async function replaceFile(input: { path: string; target: string; content: string; expectedHash: string }, execution: CommandExecution) {
    const {
        path, target, content, expectedHash,
    } = input;
    const { before: original } = await updateTextFileExclusively({
        absolutePath: target,
        update: (current) => {
            assertExpectedHash(current, expectedHash, 'file');

            return content;
        },
        execution,
    });
    const diff = await createFileDiffAsync(path, original, content, execution);

    return {
        original,
        diff,
    };
}

export type WriteCommandInput = { path: string; content: string; expectedHash: string | undefined };

export async function writeCommand(_config: CodeToolsConfig, input: WriteCommandInput, execution: CommandExecution) {
    const path = normalizeAbsolutePath(input.path, 'path');
    const { content, expectedHash } = input;
    const target = expectedHash === undefined ? path : await resolveExistingFile(path, execution);

    execution.throwIfAborted();

    // A replacement takes the lock of the file inside updateTextFileExclusively.
    const { original, diff } = expectedHash === undefined
        ? await withExclusiveFileWrite({
            path: target,
            execution,
            run: () => createFile(path, content, execution),
        })
        : await replaceFile({
            path,
            target,
            content,
            expectedHash,
        }, execution);

    await execution.checkpoint();

    return {
        path,
        created: expectedHash === undefined,
        changed: content !== original || expectedHash === undefined,
        hash: hashContent(content),
        ...diff,
    };
}

export type WriteCommandResult = Awaited<ReturnType<typeof writeCommand>>;
