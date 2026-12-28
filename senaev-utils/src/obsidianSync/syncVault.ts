import type { RelativePath } from '../types/Path/RelativePath';

import { getMergeType } from './choosePathConflictResolution';
import { hashFileContent } from './hashFileContent';
import {
    areSameEntries, planSync, type PathPlan,
} from './planSync';
import type {
    LocalVault, SyncDevice, SyncedEntry,
} from './SyncDevice';
import type {
    SyncEntry, SyncFile, SyncServer,
} from './SyncServer';

type SyncContext = {
    device: SyncDevice;
    server: SyncServer;
    stateId: string;
};

async function readLocalEntries(vault: LocalVault, syncedEntries: Map<RelativePath, SyncedEntry>): Promise<Map<RelativePath, SyncEntry>> {
    const entries = new Map<RelativePath, SyncEntry>();

    for (const item of await vault.list()) {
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

        const file = await vault.readFile(item.path);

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
    vault, path, hash,
}: {
    vault: LocalVault;
    path: RelativePath;
    hash: string;
}): Promise<Uint8Array | null> {
    const file = await vault.readFile(path);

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
    vault, path, local, target, content,
}: {
    vault: LocalVault;
    path: RelativePath;
    local: SyncEntry;
    target: { type: 'folder' } | { type: 'deleted' } | SyncFile;
    content: Uint8Array | null;
}): Promise<boolean> {
    const replaced = local.type === 'file'
        ? await readPlannedContent({
            vault,
            path,
            hash: local.hash,
        })
        : null;

    if (local.type === 'file' && replaced === null) {
        return false;
    }

    if (target.type === 'file' && content !== null) {
        if (local.type === 'folder' && !await vault.deleteFolder(path)) {
            return false;
        }

        return vault.writeFile(path, {
            replaced,
            file: {
                content,
                createdAt: target.createdAt,
                modifiedAt: target.modifiedAt,
            },
        });
    }

    if (replaced !== null && !await vault.deleteFile(path, replaced)) {
        return false;
    }

    if (target.type === 'folder') {
        return vault.createFolder(path);
    }

    return local.type !== 'folder' || vault.deleteFolder(path);
}

/** Brings both sides to the target. Returns `false` when the path must be compared again in the next sync. */
async function syncPath({
    device, server, stateId,
}: SyncContext, plan: PathPlan): Promise<boolean> {
    const {
        path, local, target,
    } = plan;
    const {
        vault, storage, onAction,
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
                vault,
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
            vault,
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

    await storage.writeSyncedEntry(path, {
        version,
        entry: target,
        text: content === null ? null : decodeMergeableText(path, content),
    });

    return true;
}

/** One sync of the whole vault. What it cannot finish stays for the next one. */
export async function syncVault(device: SyncDevice, server: SyncServer): Promise<void> {
    const {
        vault, storage, onAction,
    } = device;
    const lastHandledChange = await storage.readLastHandledChange();
    const syncedEntries = await storage.readSyncedEntries();
    const { lastChange, changes } = await server.getChanges(lastHandledChange);

    if (lastHandledChange !== null && lastHandledChange.stateId !== lastChange.stateId) {
        throw new Error('The server has a new state ID, and this is not supported yet');
    }

    const plans = planSync({
        localEntries: await readLocalEntries(vault, syncedEntries),
        serverEntries: new Map(changes.map((change) => [
            change.path,
            change,
        ])),
        syncedEntries,
    });
    let isFinished = true;

    for (const plan of plans) {
        try {
            const isPathFinished = await syncPath({
                device,
                server,
                stateId: lastChange.stateId,
            }, plan);

            isFinished &&= isPathFinished;
        } catch (error) {
            isFinished = false;
            onAction({
                type: 'failed',
                path: plan.path,
                message: error instanceof Error ? error.message : 'Unknown error',
            });
        }
    }

    if (isFinished) {
        await storage.writeLastHandledChange(lastChange);
    }
}
