import type { RelativePath } from '../types/Path/RelativePath';
import type { Sha256Hash } from '../utils/crypto/sha256/Sha256Hash';

import { getMergeType } from './choosePathConflictResolution';
import { hashFileContent } from './hashFileContent';
import { areSameEntries, type ClientPathPlan } from './planSync';
import type { ClientFileSystem, ClientDevice } from './ClientDevice';
import type {
    SyncEntry, SyncApi, SyncConflictReport,
} from './SyncApi';

export type ClientSyncContext = {
    device: ClientDevice;
    server: SyncApi;
    stateId: string;
};

/** After a change on one of the sides, the path must be compared again. */
export type ClientPathResult = 'finished' | 'local_changed' | 'server_changed';

/** Returns `null` when the file is not the planned one anymore, e.g. because the user is typing. */
export async function readPlannedContent({
    fileSystem, path, hash,
}: {
    fileSystem: ClientFileSystem;
    path: RelativePath;
    hash: Sha256Hash;
}): Promise<Uint8Array | null> {
    const file = await fileSystem.readFile(path);

    if (file === null || await hashFileContent(file.content) !== hash) {
        return null;
    }

    return file.content;
}

export function decodeMergeableText(path: RelativePath, content: Uint8Array): string | null {
    if (getMergeType(path) === null) {
        return null;
    }

    try {
        return new TextDecoder('utf-8', {
            fatal: true,
            ignoreBOM: true,
        }).decode(content);
    } catch {
        return null;
    }
}

/** Returns `false` and loses nothing when the path has changed since the plan was made. */
async function changeLocalPath({
    fileSystem, path, local, target, content,
}: {
    fileSystem: ClientFileSystem;
    path: RelativePath;
    local: SyncEntry;
    target: SyncEntry;
    content: Uint8Array | null;
}): Promise<boolean> {
    const replaced = local.type === 'file'
        ? await readPlannedContent({
            fileSystem,
            path,
            hash: local.hash,
        })
        : null;

    if (local.type === 'file' && replaced === null) {
        return false;
    }

    if (target.type === 'file' && content !== null) {
        if (local.type === 'folder' && !await fileSystem.deleteFolder(path)) {
            return false;
        }

        return fileSystem.writeFile(path, {
            replaced,
            file: {
                content,
                createdAt: target.createdAt,
                modifiedAt: target.modifiedAt,
            },
        });
    }

    if (replaced !== null && !await fileSystem.deleteFile(path, replaced)) {
        return false;
    }

    if (target.type === 'folder') {
        return fileSystem.createFolder(path);
    }

    return local.type !== 'folder' || fileSystem.deleteFolder(path);
}

/**
 * Brings both sides to the target. The server is first: when it refuses the change, the device still has its own
 * version, and the next comparison starts from it.
 */
export async function syncPath({
    device, server, stateId,
}: ClientSyncContext, {
    plan, target, newContent, conflict,
}: {
    plan: ClientPathPlan;
    target: SyncEntry;
    /** The content of the target when neither side has it at this path. */
    newContent: Uint8Array | null;
    /** It is sent also when the server already has the target. */
    conflict: SyncConflictReport | null;
}): Promise<ClientPathResult> {
    const { path, local } = plan;
    const {
        fileSystem, syncState, onAction,
    } = device;
    const isLocalReady = areSameEntries(local, target);
    const isServerReady = areSameEntries(plan.server, target);
    let version = plan.serverVersion;
    let content = newContent;

    // A text is also needed as the base of the next merge.
    const isContentNeeded = !isLocalReady || !isServerReady || getMergeType(path) !== null;

    if (target.type === 'file' && content === null && isContentNeeded) {
        content = isLocalReady
            ? await readPlannedContent({
                fileSystem,
                path,
                hash: target.hash,
            })
            : await server.readContent(target.hash);

        if (content === null) {
            return 'local_changed';
        }
    }

    if (!isServerReady || conflict !== null) {
        const written = await server.write({
            path,
            stateId,
            replacedVersion: version,
            change: target.type === 'file' && content !== null
                ? {
                    type: 'file',
                    file: target,
                    content,
                    conflict,
                }
                : { type: target.type === 'folder' ? 'folder' : 'deleted' },
        });

        if (written.result === 'outdated') {
            onAction({
                type: 'upload_outdated',
                path,
            });

            return 'server_changed';
        }

        version = written.version;
        onAction({
            type: target.type === 'deleted' ? 'deleted_on_server' : 'uploaded',
            path,
        });
    }

    if (!isLocalReady) {
        if (!await changeLocalPath({
            fileSystem,
            path,
            local,
            target,
            content,
        })) {
            return 'local_changed';
        }

        onAction({
            type: target.type === 'deleted' ? 'deleted_here' : 'downloaded',
            path,
        });
    }

    await syncState.writeLastSyncedEntry(path, {
        version,
        entry: target,
        text: content === null ? null : decodeMergeableText(path, content),
    });

    return 'finished';
}
