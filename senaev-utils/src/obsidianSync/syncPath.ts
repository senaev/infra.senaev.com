import type { RelativePath } from '../types/Path/RelativePath';
import type { Sha256Hash } from '../utils/crypto/sha256/Sha256Hash';

import { getMergeType } from './choosePathConflictResolution';
import { hashFileContent } from './hashFileContent';
import { areSameEntries, type ClientPathPlan } from './planSync';
import type { ClientFileSystem, ClientDevice } from './ClientDevice';
import type {
    SyncEntry, SyncFile, SyncApi,
} from './SyncApi';

export type ClientSyncContext = {
    device: ClientDevice;
    server: SyncApi;
    stateId: string;
};

/** Returns `null` when the file is not the planned one anymore, e.g. because the user is typing. */
async function readPlannedContent({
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

function decodeMergeableText(path: RelativePath, content: Uint8Array): string | null {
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
    target: { type: 'folder' } | { type: 'deleted' } | SyncFile;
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

/** Brings both sides to the target. Returns `false` when the path must be compared again in the next sync. */
export async function syncPath({
    device, server, stateId,
}: ClientSyncContext, plan: ClientPathPlan): Promise<boolean> {
    const {
        path, local, target,
    } = plan;
    const {
        fileSystem, syncState, onAction,
    } = device;

    if (target === null) {
        throw new Error('Both sides changed the path, and conflicts are not supported yet');
    }

    const isLocalReady = areSameEntries(local, target);
    const isServerReady = areSameEntries(plan.server, target);
    let version = plan.serverVersion;
    let content: Uint8Array | null = null;

    // A text is also needed as the base of the next merge.
    const isContentNeeded = !isLocalReady || !isServerReady || getMergeType(path) !== null;

    if (target.type === 'file' && isContentNeeded) {
        content = isLocalReady
            ? await readPlannedContent({
                fileSystem,
                path,
                hash: target.hash,
            })
            : await server.readContent(target.hash);

        if (content === null) {
            return false;
        }
    }

    if (!isLocalReady) {
        if (!await changeLocalPath({
            fileSystem,
            path,
            local,
            target,
            content,
        })) {
            return false;
        }

        onAction({
            type: target.type === 'deleted' ? 'deleted_here' : 'downloaded',
            path,
        });
    }

    if (!isServerReady) {
        const written = await server.write({
            path,
            stateId,
            replacedVersion: version,
            change: target.type === 'file' && content !== null
                ? {
                    type: 'file',
                    file: target,
                    content,
                    conflict: null,
                }
                : { type: target.type === 'folder' ? 'folder' : 'deleted' },
        });

        if (written.result === 'outdated') {
            onAction({
                type: 'upload_outdated',
                path,
            });

            return false;
        }

        version = written.version;
        onAction({
            type: target.type === 'deleted' ? 'deleted_on_server' : 'uploaded',
            path,
        });
    }

    await syncState.writeLastSyncedEntry(path, {
        version,
        entry: target,
        text: content === null ? null : decodeMergeableText(path, content),
    });

    return true;
}
