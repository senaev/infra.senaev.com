import type { RelativePath } from '../types/Path/RelativePath';
import type { Sha256Hash } from '../utils/crypto/sha256/Sha256Hash';
import { stringifyUnknownError } from '../utils/Error/stringifyUnknownError/stringifyUnknownError';

import { hashFileContent } from './hashFileContent';
import {
    comparePath, planSync, type ClientPathPlan,
} from './planSync';
import { resolveConflict } from './resolveConflict';
import { syncPath, type ClientPathResult } from './syncPath';
import type { ClientDevice, ClientLastSyncedEntry } from './ClientDevice';
import type { SyncEntry, SyncApi } from './SyncApi';

async function readLocalEntries(
    {
        fileSystem, onAction, onProgress,
    }: Pick<ClientDevice, 'fileSystem' | 'onAction' | 'onProgress'>,
    syncedEntries: Map<RelativePath, ClientLastSyncedEntry>
): Promise<Map<RelativePath, SyncEntry>> {
    const entries = new Map<RelativePath, SyncEntry>();
    const pathsToRead: RelativePath[] = [];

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

        pathsToRead.push(item.path);
    }

    if (pathsToRead.length > 0) {
        onAction({
            type: 'reading_files',
            count: pathsToRead.length,
        });
    }

    for (const [
        index,
        path,
    ] of pathsToRead.entries()) {
        onProgress({
            step: 'reading',
            remaining: pathsToRead.length - index,
        });

        const file = await fileSystem.readFile(path);

        if (file !== null) {
            entries.set(path, {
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

/** Returns the unfinished paths, or that it must be repeated: after a conflict, or when the server had newer changes. */
async function syncVaultOnce(device: ClientDevice, server: SyncApi): Promise<RelativePath[] | 'repeat_now'> {
    const {
        syncState, onAction, onProgress,
    } = device;
    const lastHandledChange = await syncState.readLastHandledChange();
    const syncedEntries = await syncState.readLastSyncedEntries();
    const sentEntries = await syncState.readSentEntries();
    const { lastChange, changes } = await server.getChanges(lastHandledChange);

    const { stateId } = lastChange;
    const entries = {
        stateId,
        localEntries: await readLocalEntries(device, syncedEntries),
        serverEntries: new Map(changes.map((change) => [
            change.path,
            change,
        ])),
        syncedEntries,
        sentEntries,
        isFirstSync: lastHandledChange === null,
    };
    const context = {
        device,
        server,
        stateId,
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
                message: stringifyUnknownError(error),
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
        return 'repeat_now';
    }

    for (const [
        index,
        plan,
    ] of plans.entries()) {
        const { target } = plan;

        onProgress({
            step: 'syncing',
            remaining: plans.length - index,
        });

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

    return isRepeatNeeded ? 'repeat_now' : unfinishedPlans.map(({ path }) => path);
}

/** One sync of the whole vault. Returns the paths that it could not finish. They stay for the next one. */
export async function syncVault(device: ClientDevice, server: SyncApi): Promise<RelativePath[]> {
    let result: RelativePath[] | 'repeat_now' = 'repeat_now';

    while (result === 'repeat_now') {
        result = await syncVaultOnce(device, server);
    }

    return result;
}
