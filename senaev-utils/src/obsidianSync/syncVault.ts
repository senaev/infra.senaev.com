import type { RelativePath } from '../types/Path/RelativePath';
import type { Sha256Hash } from '../utils/crypto/sha256/Sha256Hash';

import { hashFileContent } from './hashFileContent';
import {
    comparePath, planSync, type ClientPathPlan,
} from './planSync';
import { resolveConflict } from './resolveConflict';
import { syncPath, type ClientPathResult } from './syncPath';
import type {
    ClientFileSystem, ClientDevice, ClientLastSyncedEntry,
} from './ClientDevice';
import type { SyncEntry, SyncApi } from './SyncApi';

async function readLocalEntries(fileSystem: ClientFileSystem, syncedEntries: Map<RelativePath, ClientLastSyncedEntry>): Promise<Map<RelativePath, SyncEntry>> {
    const entries = new Map<RelativePath, SyncEntry>();

    for (const item of await fileSystem.list()) {
        if (item.type === 'folder') {
            entries.set(item.path, { type: 'folder' });
            continue;
        }

        const synced = syncedEntries.get(item.path);
        // After a conflict, the last synced entry has the modification time of the server file.
        const syncedEntry = synced?.unsentConflict === null ? synced.entry : null;

        // Reading every file would be too slow on a phone.
        if (syncedEntry?.type === 'file' && syncedEntry.modifiedAt === item.modifiedAt) {
            entries.set(item.path, syncedEntry);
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

/** Returns whether it must be repeated at once: after a conflict, or when the server had newer changes. */
async function syncVaultOnce(device: ClientDevice, server: SyncApi): Promise<boolean> {
    const {
        fileSystem, syncState, onAction,
    } = device;
    const lastHandledChange = await syncState.readLastHandledChange();
    const syncedEntries = await syncState.readLastSyncedEntries();
    const { lastChange, changes } = await server.getChanges(lastHandledChange);

    const { stateId } = lastChange;
    const entries = {
        stateId,
        localEntries: await readLocalEntries(fileSystem, syncedEntries),
        serverEntries: new Map(changes.map((change) => [
            change.path,
            change,
        ])),
        syncedEntries,
        isFirstSync: lastHandledChange === null,
    };
    const serverHashes = new Set<Sha256Hash>();
    const localPaths = new Map<Sha256Hash, RelativePath>();

    for (const { entry } of [
        ...[...syncedEntries.values()].filter((synced) => synced.stateId === stateId),
        ...changes,
    ]) {
        if (entry.type === 'file') {
            serverHashes.add(entry.hash);
        }
    }

    for (const [
        path,
        entry,
    ] of entries.localEntries) {
        if (entry.type === 'file') {
            localPaths.set(entry.hash, path);
        }
    }

    const context = {
        device,
        server,
        stateId,
        serverHashes,
        localPaths,
    };
    const plans = planSync(entries);
    const unfinishedPlans: ClientPathPlan[] = [];
    let isRepeatNeeded = false;

    async function run(plan: ClientPathPlan, syncPlan: () => Promise<ClientPathResult>): Promise<void> {
        try {
            const result = await syncPlan();

            if (result !== 'finished') {
                unfinishedPlans.push(plan);
            }

            isRepeatNeeded ||= result === 'repeat_now';
        } catch (error) {
            unfinishedPlans.push(plan);
            onAction({
                type: 'failed',
                path: plan.path,
                message: error instanceof Error ? error.message : 'Unknown error',
            });
        }
    }

    for (const plan of plans.filter(({ target }) => target === null)) {
        await run(plan, () => resolveConflict({
            device,
            readServerContent: server.readContent,
            stateId,
            plan,
            synced: syncedEntries.get(plan.path) ?? null,
            comparePath: (path) => comparePath(entries, path),
        }));
    }

    // The resolved conflicts are usual changes now, so the plan is made again.
    if (isRepeatNeeded) {
        return true;
    }

    for (const plan of plans) {
        const { target } = plan;

        if (target === null) {
            continue;
        }

        if (mustDeletionWait(plan, unfinishedPlans)) {
            unfinishedPlans.push(plan);
            continue;
        }

        await run(plan, () => syncPath(context, {
            ...plan,
            target,
        }));
    }

    if (unfinishedPlans.length === 0) {
        await syncState.writeLastHandledChange(lastChange);
    }

    return isRepeatNeeded;
}

/** One sync of the whole vault. What it cannot finish stays for the next one. */
export async function syncVault(device: ClientDevice, server: SyncApi): Promise<void> {
    let isRepeatNeeded = true;

    while (isRepeatNeeded) {
        isRepeatNeeded = await syncVaultOnce(device, server);
    }
}
