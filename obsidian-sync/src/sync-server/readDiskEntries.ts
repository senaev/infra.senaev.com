import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isSyncedFile, isSyncedFolder } from 'senaev-utils/src/obsidianSync/syncedPaths';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import type { ServerDiskEntry, ServerIndexEntry } from '../vault-store/ServerIndex';
import type { VaultStore } from '../vault-store/VaultStore';

/**
 * Every synced file and folder of the vault. A file with the size and the modification time of its known entry is not
 * read. Fails when anything cannot be read, because a missing entry would look like a deleted file.
 */
export async function readDiskEntries({
    store, knownEntries, execution,
}: {
    store: Pick<VaultStore, 'createFileManagerForSource' | 'forDiskCheck'>;
    knownEntries: ReadonlyMap<RelativePath, ServerIndexEntry>;
    execution: CommandExecution;
}): Promise<Map<RelativePath, ServerDiskEntry>> {
    const files = store.createFileManagerForSource('sync');
    const {
        files: listedFiles, folders, errors,
    } = await store.forDiskCheck.list({
        filters: {
            includeFolder: isSyncedFolder,
            includeFile: isSyncedFile,
        },
        execution,
    });

    for (const { path, error } of errors) {
        throw new Error(`Could not read the folder "${path}"`, { cause: error });
    }

    const entries = new Map<RelativePath, ServerDiskEntry>(folders.map((path) => [
        path,
        { type: 'folder' },
    ]));

    for (const {
        path, size, createdAt, modifiedAt,
    } of listedFiles) {
        const known = knownEntries.get(path);

        if (known?.type === 'file' && known.size === size && known.modifiedAt === modifiedAt.getTime()) {
            entries.set(path, known);
            continue;
        }

        const content = await files.readPart({
            path,
            offset: 0,
            length: 0,
            maxBytes: Number.MAX_SAFE_INTEGER,
            execution,
        });

        entries.set(path, {
            type: 'file',
            hash: content.hash,
            size: content.size,
            createdAt: createdAt.getTime(),
            modifiedAt: modifiedAt.getTime(),
        });
    }

    return entries;
}
