import type { PositiveInteger } from '../types/Number/PositiveInteger';
import type { RelativePath } from '../types/Path/RelativePath';
import type { Sha256Hash } from '../utils/crypto/sha256/Sha256Hash';
import { stringifyUnknownError } from '../utils/Error/stringifyUnknownError/stringifyUnknownError';
import { parallelsLimitPromise } from '../utils/parallelsLimitPromise';

import { hashFileContent } from './hashFileContent';
import {
    areSameEntries, comparePath, planSync, type ClientPathPlan,
} from './planSync';
import { resolveConflict } from './resolveConflict';
import { syncPath, type ClientPathResult } from './syncPath';
import type { ClientDevice, ClientLastSyncedEntry } from './ClientDevice';
import type { SyncEntry, SyncApi } from './SyncApi';

const PARALLEL_DOWNLOADS = 5 as PositiveInteger;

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

function isDownload({
    local, server, target, unsentConflict,
}: ClientPathPlan): boolean {
    if (target?.type !== 'file' || local.type === 'folder' || unsentConflict !== null) {
        return false;
    }

    return areSameEntries(server, target) && !areSameEntries(local, target);
}

/** The downloads that follow each other are together, and every other plan is alone, because their order matters. */
function groupDownloads(plans: ClientPathPlan[]): ClientPathPlan[][] {
    const groups: ClientPathPlan[][] = [];
    let downloads: ClientPathPlan[] | null = null;

    for (const plan of plans) {
        if (!isDownload(plan)) {
            groups.push([plan]);
            downloads = null;
        } else if (downloads === null) {
            downloads = [plan];
            groups.push(downloads);
        } else {
            downloads.push(plan);
        }
    }

    return groups;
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

    let remaining = plans.length;

    async function handlePlan(plan: ClientPathPlan): Promise<void> {
        const { target } = plan;

        onProgress({
            step: 'syncing',
            remaining,
        });

        if (mustDeletionWait(plan, unfinishedPlans)) {
            unfinishedPlans.push(plan);
        } else if (target !== null) {
            await run(plan, () => syncPath(context, {
                ...plan,
                target,
            }));
        }

        remaining -= 1;
    }

    for (const group of groupDownloads(plans)) {
        const functions = group.map((plan) => () => handlePlan(plan));

        await parallelsLimitPromise(functions, PARALLEL_DOWNLOADS);
    }

    if (unfinishedPlans.length === 0) {
        await syncState.writeLastHandledChange(lastChange);
    }

    if (isRepeatNeeded) {
        return 'repeat_now';
    }

    return unfinishedPlans.map(({ path }) => path);
}

/** One sync of the whole vault. Returns the paths that it could not finish. They stay for the next one. */
export async function syncVault(device: ClientDevice, server: SyncApi): Promise<RelativePath[]> {
    let result: RelativePath[] | 'repeat_now' = 'repeat_now';

    while (result === 'repeat_now') {
        result = await syncVaultOnce(device, server);
    }

    return result;
}
