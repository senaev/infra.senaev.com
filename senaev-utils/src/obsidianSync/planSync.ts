import type { RelativePath } from '../types/Path/RelativePath';

import { isInSettingsFolder } from './syncedPaths';
import type { ClientLastSyncedEntry, ClientSentEntry } from './ClientDevice';
import type {
    SyncChange, SyncConflictReport, SyncVersion, SyncEntry,
} from './SyncApi';

export type ClientPathPlan = {
    path: RelativePath;
    local: SyncEntry;
    server: SyncEntry;
    serverVersion: SyncVersion;
    /** What both sides must have in the end. `null` is a conflict. */
    target: SyncEntry | null;
    unsentConflict: SyncConflictReport | null;
};

const DELETED: SyncEntry = { type: 'deleted' };

export function areSameEntries(a: SyncEntry, b: SyncEntry): boolean {
    if (a.type === 'file' && b.type === 'file') {
        return a.hash === b.hash;
    }

    return a.type === b.type;
}

function chooseTarget({
    path, local, server, synced, isFirstSync, hasServerLostData,
}: {
    path: RelativePath;
    local: SyncEntry;
    server: SyncEntry;
    synced: SyncEntry;
    isFirstSync: boolean;
    hasServerLostData: boolean;
}): SyncEntry | null {
    if (areSameEntries(local, server)) {
        return local;
    }

    // Another device has brought the file back, so it is not deleted.
    if (hasServerLostData && local.type === 'deleted') {
        return server;
    }

    if (areSameEntries(server, synced)) {
        return local;
    }

    const isLocalChanged = !areSameEntries(local, synced);
    const mustNewerWin = isFirstSync && isLocalChanged;

    if (mustNewerWin && local.type === 'file' && server.type === 'file') {
        // The default settings of a new vault are newer than the real ones.
        if (isInSettingsFolder(path) || server.modifiedAt > local.modifiedAt) {
            return server;
        }

        return local;
    }

    // After a loss, an old device can bring back an old version. So another version is a conflict, not a newer one.
    const isServerNewer = !isLocalChanged && (!hasServerLostData || server.type === 'deleted');

    // A change wins over a deletion.
    if (isServerNewer || local.type === 'deleted') {
        return server;
    }

    if (server.type === 'deleted') {
        return local;
    }

    return null;
}

function isAlreadySynced({
    local, server, serverVersion,
}: ClientPathPlan, { stateId, synced }: { stateId: string; synced: ClientLastSyncedEntry | undefined }): boolean {
    if (synced?.stateId !== stateId || synced.version !== serverVersion || synced.unsentConflict !== null) {
        return false;
    }

    if (!areSameEntries(local, server) || !areSameEntries(local, synced.entry)) {
        return false;
    }

    return local.type !== 'file' || synced.entry.type !== 'file' || local.modifiedAt === synced.entry.modifiedAt;
}

function getParentFolders(path: RelativePath): RelativePath[] {
    const names = path.split('/');

    return names.slice(1).map((_, index) => names.slice(0, index + 1).join('/'));
}

/** A folder stays when something in it stays, also when one side deleted it or never listed it. */
function keepParentFolders(plans: Map<RelativePath, ClientPathPlan>): void {
    const remainingPaths = [...plans.values()]
        .filter(({ target }) => target?.type !== 'deleted')
        .map(({ path }) => path);

    for (const folder of new Set(remainingPaths.flatMap(getParentFolders))) {
        const plan = plans.get(folder) ?? {
            path: folder,
            local: DELETED,
            server: DELETED,
            serverVersion: 0,
            target: DELETED,
            unsentConflict: null,
        };

        if (plan.target?.type === 'folder') {
            continue;
        }

        plans.set(folder, {
            ...plan,
            target: plan.target?.type === 'deleted' ? { type: 'folder' } : null,
        });
    }
}

function getDepth({ path }: ClientPathPlan): number {
    return path.split('/').length;
}

/**
 * The order of the work. A folder exists before its files and is empty before its deletion, and a moved file is
 * at its new path before the old one is deleted.
 */
const PHASES = {
    /** `note.md` cannot be saved while `Note.md` is there. The server already has the contents. */
    freeNamesInOtherLetterCase: 0,
    createFolders: 1,
    writeFiles: 2,
    deleteFiles: 3,
    deleteFolders: 4,
} as const;

type Phase = typeof PHASES[keyof typeof PHASES];

function getNamesCreatedHere(plans: ClientPathPlan[]): Set<string> {
    const paths = plans
        .filter(({ local, target }) => local.type === 'deleted' && target !== null && target.type !== 'deleted')
        .map(({ path }) => path.toLowerCase());

    return new Set(paths);
}

function getPhase({
    path, local, server, target,
}: ClientPathPlan, namesCreatedHere: Set<string>): Phase {
    const isDeletedHere = local.type !== 'deleted' && target?.type === 'deleted';
    const name = path.toLowerCase();
    const names = [
        name,
        ...getParentFolders(name),
    ];

    if (isDeletedHere && names.some((other) => namesCreatedHere.has(other))) {
        return PHASES.freeNamesInOtherLetterCase;
    }

    if (target?.type === 'folder') {
        return PHASES.createFolders;
    }

    if (local.type === 'folder' || server.type === 'folder') {
        return PHASES.deleteFolders;
    }

    if (target?.type === 'deleted') {
        return PHASES.deleteFiles;
    }

    return PHASES.writeFiles;
}

export type ClientVaultEntries = {
    localEntries: Map<RelativePath, SyncEntry>;
    /** The current state of the server. */
    stateId: string;
    /**
     * Only the paths that changed after the last handled change. The others are as last synced, or lost when they
     * were synced in another state.
     */
    serverEntries: Map<RelativePath, SyncChange>;
    syncedEntries: Map<RelativePath, ClientLastSyncedEntry>;
    sentEntries: Map<RelativePath, ClientSentEntry>;
    /** The device has never finished a sync, so its files can be much older than the server's. */
    isFirstSync: boolean;
};

export function comparePath({
    localEntries, stateId, serverEntries, syncedEntries, sentEntries, isFirstSync,
}: ClientVaultEntries, path: RelativePath): ClientPathPlan {
    const synced = syncedEntries.get(path);
    const hasServerLostData = synced !== undefined && synced.stateId !== stateId;
    const known = hasServerLostData ? undefined : synced;
    const changed = serverEntries.get(path);
    // After an upload the server lists the change of this device too, and later an interrupted sync repeats.
    const current = changed && changed.version > (known?.version ?? 0) ? changed : known;
    const local = localEntries.get(path) ?? DELETED;
    const server = current?.entry ?? DELETED;
    const isLost = hasServerLostData && changed === undefined;
    const sent = sentEntries.get(path);
    const isSentChange = sent?.stateId === stateId && areSameEntries(server, sent.entry);
    // Another device can have sent the same contents, so only another file can replace them because of this.
    const isOwnChange = isSentChange && local.type === 'file';
    const isReportSent = isOwnChange || (current !== synced && areSameEntries(local, server));

    return {
        path,
        local,
        server,
        serverVersion: current?.version ?? 0,
        // A lost file is not a deleted one, so the device brings it back.
        target: isLost
            ? local
            : chooseTarget({
                path,
                local,
                server,
                synced: isOwnChange ? server : synced?.entry ?? DELETED,
                isFirstSync,
                hasServerLostData,
            }),
        // The server has the upload with the report, and only its answer was lost.
        unsentConflict: isReportSent ? null : synced?.unsentConflict ?? null,
    };
}

/** Compares the three states of every path. The result is in the order of the work, without what is in sync. */
export function planSync(entries: ClientVaultEntries): ClientPathPlan[] {
    const plans = new Map<RelativePath, ClientPathPlan>();
    const paths = new Set([
        ...entries.localEntries.keys(),
        ...entries.serverEntries.keys(),
        ...entries.syncedEntries.keys(),
        ...entries.sentEntries.keys(),
    ]);

    for (const path of paths) {
        const plan = comparePath(entries, path);

        plans.set(path, plan);
    }

    keepParentFolders(plans);

    const allPlans = [...plans.values()];
    const namesCreatedHere = getNamesCreatedHere(allPlans);

    return allPlans
        .filter((plan) => {
            const synced = entries.syncedEntries.get(plan.path);

            return entries.sentEntries.has(plan.path) || !isAlreadySynced(plan, {
                stateId: entries.stateId,
                synced,
            });
        })
        .sort((a, b) => {
            const phase = getPhase(a, namesCreatedHere);
            const phaseDifference = phase - getPhase(b, namesCreatedHere);
            const depthDifference = getDepth(a) - getDepth(b);
            const isDeepestFirst = phase === PHASES.freeNamesInOtherLetterCase || phase === PHASES.deleteFolders;

            return phaseDifference || (isDeepestFirst ? -depthDifference : depthDifference);
        });
}
