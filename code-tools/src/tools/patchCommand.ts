import { assertExpectedHash, hashContent } from 'senaev-utils/src/files/contentHash';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { createFileDiffAsync } from 'senaev-utils/src/files/createFileDiffAsync';
import { updateTextFile } from 'senaev-utils/src/files/updateTextFile';
import { withExclusiveFileWrite } from 'senaev-utils/src/files/withExclusiveFileWrite';
import { replaceExactlyOnceAsync as replaceText } from 'senaev-utils/src/files/textEdits';

import type { CodeToolsConfig } from './codeToolsConfig';
import {
    normalizeAbsolutePath, readTextFile, resolveExistingFile,
} from './fileAccess';

export type Replacement = {
    find: string;
    replace: string;
};

/**
 * Applies all replacements in memory, in order, and writes the result once. If one fails,
 * nothing is written. The new hash lets the caller edit the same file again at once.
 */
export type PatchCommandInput = { path: string; expectedHash: string; operations: readonly Replacement[] };

export async function patchCommand(_config: CodeToolsConfig, input: PatchCommandInput, execution: CommandExecution) {
    const path = normalizeAbsolutePath(input.path, 'path');
    const { expectedHash, operations } = input;

    const target = await resolveExistingFile(path, execution);

    return await withExclusiveFileWrite(target, async () => {
        const {
            before, after, changed,
        } = await updateTextFile({
            absolutePath: target,
            read: (filePath) => readTextFile(filePath, execution),
            update: async (original) => {
                assertExpectedHash(original, expectedHash, 'file');

                let updated = original;

                for (const operation of operations) {
                    await execution.checkpoint();
                    updated = await replaceText(updated, operation.find, operation.replace, { execution });
                }

                return updated;
            },
            published: () => execution.changedPath(target),
            execution,
        });

        const diff = await createFileDiffAsync(path, before, after, execution);

        await execution.checkpoint();

        return {
            path,
            changed,
            hash: hashContent(after),
            ...diff,
        };
    }, execution);
}

export type PatchCommandResult = Awaited<ReturnType<typeof patchCommand>>;
