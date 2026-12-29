import type { RelativePath } from '../types/Path/RelativePath';

import type { ClientLastSyncedEntry } from './ClientDevice';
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
    local, server, synced, isFirstSync,
}: {
    local: SyncEntry;
    server: SyncEntry;
    synced: SyncEntry;
    isFirstSync: boolean;
}): SyncEntry | null {
    if (areSameEntries(local, server) || areSameEntries(server, synced)) {
        return local;
    }

    // A change wins over a deletion.
    if (areSameEntries(local, synced) || local.type === 'deleted') {
        return server;
    }

    if (server.type === 'deleted') {
        return local;
    }

    if (isFirstSync && local.type === 'file' && server.type === 'file') {
        return server.modifiedAt > local.modifiedAt ? server : local;
    }

    return null;
}

function isAlreadySynced({
    local, server, serverVersion,
}: ClientPathPlan, synced: ClientLastSyncedEntry | undefined): boolean {
    if (synced?.version !== serverVersion || synced.unsentConflict !== null) {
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
    createFolders: 0,
    writeFiles: 1,
    deleteFiles: 2,
    deleteFolders: 3,
} as const;

type Phase = typeof PHASES[keyof typeof PHASES];

function getPhase({
    local, server, target,
}: ClientPathPlan): Phase {
    if (target?.type === 'folder') {
        return PHASES.createFolders;
    }

    if (local.type === 'folder' || server.type === 'folder') {
        return PHASES.deleteFolders;
    }

    return target?.type === 'deleted' ? PHASES.deleteFiles : PHASES.writeFiles;
}

export type ClientVaultEntries = {
    localEntries: Map<RelativePath, SyncEntry>;
    /** Only the paths that changed after the last handled change. The others are as last synced. */
    serverEntries: Map<RelativePath, SyncChange>;
    syncedEntries: Map<RelativePath, ClientLastSyncedEntry>;
    /** The device has never finished a sync, so its files can be much older than the server's. */
    isFirstSync: boolean;
};

export function comparePath({
    localEntries, serverEntries, syncedEntries, isFirstSync,
}: ClientVaultEntries, path: RelativePath): ClientPathPlan {
    const synced = syncedEntries.get(path);
    const changed = serverEntries.get(path);
    // After an upload the server lists the change of this device too, and later an interrupted sync repeats.
    const current = changed && changed.version > (synced?.version ?? 0) ? changed : synced;
    const local = localEntries.get(path) ?? DELETED;
    const server = current?.entry ?? DELETED;

    return {
        path,
        local,
        server,
        serverVersion: current?.version ?? 0,
        target: chooseTarget({
            local,
            server,
            synced: synced?.entry ?? DELETED,
            isFirstSync,
        }),
        // A newer equal version means that the server has the upload with the report, and only its answer was lost.
        unsentConflict: current !== synced && areSameEntries(local, server) ? null : synced?.unsentConflict ?? null,
    };
}

/** Compares the three states of every path. The result is in the order of the work, without what is in sync. */
export function planSync(entries: ClientVaultEntries): ClientPathPlan[] {
    const plans = new Map<RelativePath, ClientPathPlan>();
    const paths = new Set([
        ...entries.localEntries.keys(),
        ...entries.serverEntries.keys(),
        ...entries.syncedEntries.keys(),
    ]);

    for (const path of paths) {
        const plan = comparePath(entries, path);

        plans.set(path, plan);
    }

    keepParentFolders(plans);

    return [...plans.values()]
        .filter((plan) => {
            const synced = entries.syncedEntries.get(plan.path);

            return !isAlreadySynced(plan, synced);
        })
        .sort((a, b) => {
            const phase = getPhase(a);
            const depthDifference = getDepth(a) - getDepth(b);

            return phase - getPhase(b) || (phase === PHASES.deleteFolders ? -depthDifference : depthDifference);
        });
}
