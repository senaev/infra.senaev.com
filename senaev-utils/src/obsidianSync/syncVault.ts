import type { RelativePath } from '../types/Path/RelativePath';
import type { Sha256Hash } from '../utils/crypto/sha256/Sha256Hash';

import { hashFileContent } from './hashFileContent';
import { planSync, type ClientPathPlan } from './planSync';
import { syncPath } from './syncPath';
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
