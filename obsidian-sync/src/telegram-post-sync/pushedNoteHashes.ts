import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { makeAsyncFunctionCallsSimultaneous } from 'senaev-utils/src/utils/makeAsyncFunctionCallsSimultaneous/makeAsyncFunctionCallsSimultaneous';
import { fromEntries } from 'senaev-utils/src/utils/Object/fromEntries/fromEntries';
import { getObjectEntries } from 'senaev-utils/src/utils/Object/getObjectEntries/getObjectEntries';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { logger } from '../logger';
import { createOrReplaceFile } from '../vault-store/createOrReplaceFile';
import { readTextIfExists } from '../vault-store/readTextIfExists';
import type { VaultFileManager } from '../vault-store/VaultFileManager';
import { TELEGRAM_SYNC_HASHES_FILE_PATH } from '../vaultPaths';

type HashFiles = Pick<VaultFileManager, 'readText' | 'write'>;

const pushedNoteHashes = new Map<string, string>();

// One after another: two notes pushed at once would write over the same version, and one would fail.
const save = makeAsyncFunctionCallsSimultaneous(async (files: HashFiles): Promise<void> => {
    const execution = createCommandExecution();

    try {
        const existingText = await readTextIfExists({
            files,
            path: TELEGRAM_SYNC_HASHES_FILE_PATH,
            execution,
        });
        const hashesByNote = fromEntries(pushedNoteHashes);
        const write = createOrReplaceFile({
            path: TELEGRAM_SYNC_HASHES_FILE_PATH,
            existingText,
            newText: `${JSON.stringify(hashesByNote, undefined, 4)}\n`,
        });

        await files.write({
            writes: [write],
            execution,
        });
    } catch (error) {
        logger.warn({
            err: error,
            path: TELEGRAM_SYNC_HASHES_FILE_PATH,
        }, '⚠️ Could not persist pushed note hashes');
    }
});

export async function loadPushedNoteHashes(files: HashFiles): Promise<void> {
    let content: string | undefined;

    try {
        content = await readTextIfExists({
            files,
            path: TELEGRAM_SYNC_HASHES_FILE_PATH,
            execution: createCommandExecution(),
        });
    } catch (error) {
        logger.warn({
            err: error,
            path: TELEGRAM_SYNC_HASHES_FILE_PATH,
        }, '⚠️ Could not read pushed note hashes, starting from an empty map');

        return;
    }

    if (content === undefined) {
        await save(files);
        logger.info(
            { path: TELEGRAM_SYNC_HASHES_FILE_PATH },
            '🆕 Created the pushed note hashes file, every tracked note will be pushed once'
        );

        return;
    }

    let parsed: unknown;

    try {
        parsed = JSON.parse(content);
    } catch (error) {
        logger.warn({
            err: error,
            path: TELEGRAM_SYNC_HASHES_FILE_PATH,
        }, '⚠️ Pushed note hashes file is not valid JSON, starting from an empty map');

        return;
    }

    if (!isObject(parsed)) {
        logger.warn(
            { path: TELEGRAM_SYNC_HASHES_FILE_PATH },
            '⚠️ Pushed note hashes file is not an object, starting from an empty map'
        );

        return;
    }

    for (const [
        relativePath,
        hash,
    ] of getObjectEntries(parsed)) {
        if (isString(hash)) {
            pushedNoteHashes.set(relativePath, hash);
        }
    }

    logger.info(
        {
            loaded: pushedNoteHashes.size,
            path: TELEGRAM_SYNC_HASHES_FILE_PATH,
        },
        '📖 Loaded pushed note hashes from the vault'
    );
}

export function getPushedNoteHash(relativePath: string): string | undefined {
    return pushedNoteHashes.get(relativePath);
}

export async function setPushedNoteHash({
    files, relativePath, hash,
}: {
    files: HashFiles;
    relativePath: string;
    hash: string;
}): Promise<void> {
    pushedNoteHashes.set(relativePath, hash);
    await save(files);
}

export async function deletePushedNoteHash(files: HashFiles, relativePath: string): Promise<void> {
    if (pushedNoteHashes.delete(relativePath)) {
        await save(files);
    }
}
