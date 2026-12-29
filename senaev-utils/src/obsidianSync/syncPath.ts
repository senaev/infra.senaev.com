import type { RelativePath } from '../types/Path/RelativePath';
import type { Sha256Hash } from '../utils/crypto/sha256/Sha256Hash';

import { getMergeType } from './getMergeType';
import { hashFileContent } from './hashFileContent';
import { areSameEntries, type ClientPathPlan } from './planSync';
import type { ClientFileSystem, ClientDevice } from './ClientDevice';
import type {
    SyncApi, SyncEntry, SyncFile, SyncWriteRequest, SyncWriteResponse,
} from './SyncApi';

export type ClientSyncContext = {
    device: ClientDevice;
    server: SyncApi;
    stateId: string;
    /** The files that the server had when the sync started. Their contents are not uploaded again. */
    serverHashes: Set<Sha256Hash>;
    /** Where the device had each file when the sync started. Their contents are not downloaded again. */
    localPaths: Map<Sha256Hash, RelativePath>;
};

/** `repeat_later` is for a file that is changing right now, e.g. because the user is typing. */
export type ClientPathResult = 'finished' | 'repeat_now' | 'repeat_later';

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

async function getServerContent({
    device, server, localPaths,
}: ClientSyncContext, hash: Sha256Hash): Promise<Uint8Array> {
    const localPath = localPaths.get(hash);
    const localContent = localPath === undefined
        ? null
        : await readPlannedContent({
            fileSystem: device.fileSystem,
            path: localPath,
            hash,
        });

    return localContent ?? server.readContent(hash);
}

async function writeToServer({ server, serverHashes }: ClientSyncContext, request: SyncWriteRequest): Promise<SyncWriteResponse> {
    const { change } = request;

    if (change.type !== 'file' || !serverHashes.has(change.file.hash)) {
        return server.write(request);
    }

    const response = await server.write({
        ...request,
        change: {
            ...change,
            content: null,
        },
    });

    // The server can have replaced its file with this content since then.
    return response.result === 'content_missing' ? server.write(request) : response;
}

/** Brings both sides to the target. */
export async function syncPath(context: ClientSyncContext, plan: ClientPathPlan & { target: SyncEntry }): Promise<ClientPathResult> {
    const { device, stateId } = context;
    const {
        path, local, target, unsentConflict,
    } = plan;
    const {
        fileSystem, syncState, onAction,
    } = device;
    const isReportNeeded = target.type === 'file' && unsentConflict !== null;
    const isLocalReady = areSameEntries(local, target);
    const isServerReady = areSameEntries(plan.server, target) && !isReportNeeded;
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
            : await getServerContent(context, target.hash);

        if (content === null) {
            return 'repeat_later';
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
            return 'repeat_later';
        }

        onAction({
            type: target.type === 'deleted' ? 'deleted_here' : 'downloaded',
            path,
        });
    }

    if (!isServerReady) {
        const written = await writeToServer(context, {
            path,
            stateId,
            replacedVersion: version,
            change: target.type === 'file' && content !== null
                ? {
                    type: 'file',
                    file: target,
                    content,
                    conflict: unsentConflict,
                }
                : { type: target.type === 'folder' ? 'folder' : 'deleted' },
        });

        if (written.result !== 'saved') {
            onAction({
                type: 'upload_outdated',
                path,
            });

            return 'repeat_now';
        }

        version = written.version;
        onAction({
            type: target.type === 'deleted' ? 'deleted_on_server' : 'uploaded',
            path,
        });
    }

    await syncState.writeLastSyncedEntry(path, {
        stateId,
        version,
        entry: target,
        text: content === null ? null : decodeMergeableText(path, content),
        unsentConflict: null,
    });

    return 'finished';
}
