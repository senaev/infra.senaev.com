import type { RelativePath } from '../types/Path/RelativePath';
import type { UnixTimeMs } from '../types/Time/UnixTimeMs';

export type SyncItem =
    | { type: 'file'; modifiedAt: UnixTimeMs }
    | { type: 'folder' }
    | { type: 'deleted' };

export type PathConflictResolution =
    | 'take_server_version'
    /** The local version stays, and is sent to the server. */
    | 'keep_local_version'
    /** See `mergeMarkdown`. */
    | 'merge_markdown'
    /** See `mergeSettings`. */
    | 'merge_settings'
    /** One side has a file where the other has a folder: the file gets the name of `conflictedCopyPath`. */
    | 'keep_server_folder_and_rename_local_file'
    | 'keep_local_folder_and_rename_server_file';

function isMdPath(path: RelativePath): boolean {
    return path.toLowerCase().endsWith('.md');
}

function isJsonPath(path: RelativePath): boolean {
    return path.toLowerCase().endsWith('.json');
}

/**
 * What a device does with a path that changed both on it and on the server. The rules are those of
 * Obsidian Sync. Equal contents or two folders are not a conflict and must not get here.
 */
export function choosePathConflictResolution({
    path, local, server, isFirstSync,
}: {
    path: RelativePath;
    local: SyncItem;
    server: SyncItem;
    /** Whether the device has never finished a sync, so its files can be much older than the server's. */
    isFirstSync: boolean;
}): PathConflictResolution {
    // A change wins over a deletion.
    if (local.type === 'deleted') {
        return 'take_server_version';
    }

    if (server.type === 'deleted') {
        return 'keep_local_version';
    }

    if (local.type === 'folder') {
        return 'keep_local_folder_and_rename_server_file';
    }

    if (server.type === 'folder') {
        return 'keep_server_folder_and_rename_local_file';
    }

    if (isFirstSync && server.modifiedAt > local.modifiedAt) {
        return 'take_server_version';
    }

    if (isMdPath(path) && !isFirstSync) {
        return 'merge_markdown';
    }

    if (path.startsWith('.obsidian/') && isJsonPath(path)) {
        return 'merge_settings';
    }

    return 'keep_local_version';
}
