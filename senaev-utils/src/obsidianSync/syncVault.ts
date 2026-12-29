import type { RelativePath } from '../types/Path/RelativePath';
import type { Sha256Hash } from '../utils/crypto/sha256/Sha256Hash';

import { getMergeType } from './choosePathConflictResolution';
import { hashFileContent } from './hashFileContent';
import {
    areSameEntries, planSync, type ClientPathPlan,
} from './planSync';
import type {
    ClientFileSystem, ClientDevice, ClientLastSyncedEntry,
} from './ClientDevice';
import type {
    SyncEntry, SyncFile, SyncApi,
} from './SyncApi';

type SyncContext = {
    device: ClientDevice;
    server: SyncApi;
    stateId: string;
};

async function readLocalEntries(fileSystem: ClientFileSystem, syncedEntries: Map<RelativePath, ClientLastSyncedEntry>): Promise<Map<RelativePath, SyncEntry>> {
    const entries = new Map<RelativePath, SyncEntry>();

    for (const item of await fileSystem.list()) {
        if (item.type === 'folder') {
            entries.set(item.path, { type: 'folder' });
            continue;
        }

        const synced = syncedEntries.get(item.path)?.entry;

        // Reading every file would be too slow on a phone.
        if (synced?.type === 'file' && synced.modifiedAt === item.modifiedAt) {
            entries.set(item.path, synced);
            continue;
        }

        const file = await fileSystem.readFile(item.path);

        if (file !== null) {
            entries.set(item.path, {
                type: 'file',
                hash: await hashFileContent(file.content),
                createdAt: file.createdAt,
                modifiedAt: file.modifiedAt,
            });
        }
    }

    return entries;
}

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
async function syncPath({
    device, server, stateId,
}: SyncContext, plan: ClientPathPlan): Promise<boolean> {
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

function getFileHashes({ local, server }: ClientPathPlan): Sha256Hash[] {
    return [
        local,
        server,
    ].flatMap((entry) => entry.type === 'file' ? [entry.hash] : []);
}

/** A moved file is deleted at the old path only after it is at the new one, and a folder only when it is empty. */
function mustDeletionWait(plan: ClientPathPlan, unfinishedPlans: ClientPathPlan[]): boolean {
    const hashes = getFileHashes(plan);

    return plan.target?.type === 'deleted' && unfinishedPlans.some((unfinished) => {
        const isInside = unfinished.path.startsWith(`${plan.path}/`);

        return isInside || getFileHashes(unfinished).some((hash) => hashes.includes(hash));
    });
}

/** One sync of the whole vault. What it cannot finish stays for the next one. */
export async function syncVault(device: ClientDevice, server: SyncApi): Promise<void> {
    const {
        fileSystem, syncState, onAction,
    } = device;
    const lastHandledChange = await syncState.readLastHandledChange();
    const syncedEntries = await syncState.readLastSyncedEntries();
    const { lastChange, changes } = await server.getChanges(lastHandledChange);

    if (lastHandledChange !== null && lastHandledChange.stateId !== lastChange.stateId) {
        throw new Error('The server has a new state ID, and this is not supported yet');
    }

    const plans = planSync({
        localEntries: await readLocalEntries(fileSystem, syncedEntries),
        serverEntries: new Map(changes.map((change) => [
            change.path,
            change,
        ])),
        syncedEntries,
    });
    const unfinishedPlans: ClientPathPlan[] = [];

    for (const plan of plans) {
        if (mustDeletionWait(plan, unfinishedPlans)) {
            unfinishedPlans.push(plan);
            continue;
        }

        try {
            const isPathFinished = await syncPath({
                device,
                server,
                stateId: lastChange.stateId,
            }, plan);

            if (!isPathFinished) {
                unfinishedPlans.push(plan);
            }
        } catch (error) {
            unfinishedPlans.push(plan);
            onAction({
                type: 'failed',
                path: plan.path,
                message: error instanceof Error ? error.message : 'Unknown error',
            });
        }
    }

    if (unfinishedPlans.length === 0) {
        await syncState.writeLastHandledChange(lastChange);
    }
}
