import type { RelativePath } from '../types/Path/RelativePath';
import type { UnixTimeMs } from '../types/Time/UnixTimeMs';

export type ClientSyncItem =
    | { type: 'file'; modifiedAt: UnixTimeMs }
    | { type: 'folder' }
    | { type: 'deleted' };

export type ClientPathConflictResolution =
    | 'take_server_version'
    /** The local version stays, and is sent to the server. */
    | 'keep_local_version'
    /** See `mergeTexts` and `mergeSettings`. A file that they cannot read gets `keep_server_file_and_rename_local_file`. */
    | 'merge_texts'
    | 'merge_settings'
    /** The new path of the renamed file comes from `createConflictedCopyPath`. */
    | 'keep_server_file_and_rename_local_file'
    | 'keep_server_folder_and_rename_local_file'
    | 'keep_local_folder_and_rename_server_file';

const TEXT_EXTENSIONS = [
    '.md',
    '.txt',
    '.csv',
];

/** How the versions of a file are merged. `null` when they are not: then both files stay. */
export function getMergeType(path: RelativePath): 'merge_texts' | 'merge_settings' | null {
    const lowerCasePath = path.toLowerCase();

    if (TEXT_EXTENSIONS.some((extension) => lowerCasePath.endsWith(extension))) {
        return 'merge_texts';
    }

    if (path.startsWith('.obsidian/') && lowerCasePath.endsWith('.json')) {
        return 'merge_settings';
    }

    return null;
}

/**
 * What a device does with a path that changed both on it and on the server. The rules are in README.md.
 * Equal contents or two folders are not a conflict and must not get here.
 */
export function choosePathConflictResolution({
    path, local, server, isFirstSync,
}: {
    path: RelativePath;
    local: ClientSyncItem;
    server: ClientSyncItem;
    /** Whether the device has never finished a sync, so its files can be much older than the server's. */
    isFirstSync: boolean;
}): ClientPathConflictResolution {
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

    if (isFirstSync) {
        return server.modifiedAt > local.modifiedAt ? 'take_server_version' : 'keep_local_version';
    }

    return getMergeType(path) ?? 'keep_server_file_and_rename_local_file';
}
