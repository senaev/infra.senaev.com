import type { RelativePath } from '../types/Path/RelativePath';

import { choosePathConflictResolution } from './choosePathConflictResolution';
import { createConflictedCopyPath } from './createConflictedCopyPath';
import { hashFileContent } from './hashFileContent';
import { mergeSettings } from './mergeSettings';
import { mergeTexts } from './mergeTexts';
import { areSameEntries, type ClientPathPlan } from './planSync';
import {
    decodeMergeableText, readPlannedContent, syncPath, type ClientPathResult, type ClientSyncContext,
} from './syncPath';
import type { ClientLastSyncedEntry } from './ClientDevice';
import type { SyncConflictReport, SyncFile } from './SyncApi';

type ClientConflict = {
    context: ClientSyncContext;
    plan: ClientPathPlan;
    synced: ClientLastSyncedEntry | null;
    /** Whether the device has never finished a sync, so its files can be much older than the server's. */
    isFirstSync: boolean;
    /** Compares any other path of the vault. */
    comparePath: (path: RelativePath) => ClientPathPlan;
};

type ConflictResult = SyncConflictReport['result'];

type MergedFile = {
    text: string;
    result: ConflictResult;
};

/** The server changed again before the previous result was uploaded, so both are reported as one. */
function joinResults(previous: ConflictResult, result: ConflictResult): ConflictResult | null {
    if (previous.type === 'merged_texts' && result.type === 'merged_texts') {
        return {
            type: 'merged_texts',
            linesKeptTwice: previous.linesKeptTwice + result.linesKeptTwice,
        };
    }

    if (previous.type === 'merged_settings' && result.type === 'merged_settings') {
        const keys = new Set([
            ...previous.keysWithLostLocalValue,
            ...result.keysWithLostLocalValue,
        ]);

        return {
            type: 'merged_settings',
            keysWithLostLocalValue: [...keys],
        };
    }

    return null;
}

function createReport({ plan, synced }: ClientConflict, result: ConflictResult): SyncConflictReport {
    const previous = synced?.unsentConflict ?? null;
    const joinedResult = previous && joinResults(previous.result, result);

    if (previous !== null && joinedResult !== null) {
        return {
            ...previous,
            result: joinedResult,
        };
    }

    return {
        lastSyncedHash: synced?.entry.type === 'file' ? synced.entry.hash : null,
        localHash: plan.local.type === 'file' ? plan.local.hash : null,
        result,
    };
}

function mergeFile({
    mergeType, baseText, localText, serverText,
}: {
    mergeType: 'merge_texts' | 'merge_settings';
    baseText: string | null;
    localText: string;
    serverText: string;
}): MergedFile | null {
    if (mergeType === 'merge_texts') {
        const { text, linesKeptTwice } = mergeTexts({
            baseText: baseText ?? '',
            localText,
            serverText,
        });

        return {
            text,
            result: {
                type: 'merged_texts',
                linesKeptTwice,
            },
        };
    }

    const merged = mergeSettings({
        baseText,
        localText,
        serverText,
    });

    return merged && {
        text: merged.text,
        result: {
            type: 'merged_settings',
            keysWithLostLocalValue: merged.keysWithLostLocalValue,
        },
    };
}

/**
 * Saves the merged file only here, on top of the server version. For the next comparison it is a usual local edit
 * of that version. Returns `null` when a version cannot be read as a text or as settings.
 */
async function saveMergedFile(conflict: ClientConflict, {
    mergeType, local, server,
}: {
    mergeType: 'merge_texts' | 'merge_settings';
    local: SyncFile;
    server: SyncFile;
}): Promise<ClientPathResult | null> {
    const { path, serverVersion } = conflict.plan;
    const { device, server: syncServer } = conflict.context;
    const {
        fileSystem, syncState, now, onAction,
    } = device;
    const localContent = await readPlannedContent({
        fileSystem,
        path,
        hash: local.hash,
    });

    if (localContent === null) {
        return 'repeat_later';
    }

    const serverContent = await syncServer.readContent(server.hash);
    const localText = decodeMergeableText(path, localContent);
    const serverText = decodeMergeableText(path, serverContent);

    if (localText === null || serverText === null) {
        return null;
    }

    const merged = mergeFile({
        mergeType,
        baseText: await syncState.readLastSyncedText(path),
        localText,
        serverText,
    });

    if (merged === null) {
        return null;
    }

    const content = new TextEncoder().encode(merged.text);
    const hash = await hashFileContent(content);
    const isServerVersion = hash === server.hash;

    // After a crash here the file is merged again, and it already has the server text.
    if (hash !== local.hash && !await fileSystem.writeFile(path, {
        replaced: localContent,
        file: {
            content,
            createdAt: server.createdAt,
            modifiedAt: isServerVersion ? server.modifiedAt : now(),
        },
    })) {
        return 'repeat_later';
    }

    const report = createReport(conflict, merged.result);
    const hasLostSetting = report.result.type === 'merged_settings' && report.result.keysWithLostLocalValue.length > 0;

    await syncState.writeLastSyncedEntry(path, {
        version: serverVersion,
        entry: server,
        text: serverText,
        unsentConflict: isServerVersion && !hasLostSetting ? null : report,
    });
    onAction(merged.result.type === 'merged_texts'
        ? {
            type: 'merged',
            path,
            linesKeptTwice: merged.result.linesKeptTwice,
        }
        : {
            type: 'conflict_resolved',
            path,
            resolution: 'merge_settings',
        });

    return 'repeat_now';
}

/** Saves the copy only here. For the next comparison it is a usual new file. */
async function saveConflictedCopy(conflict: ClientConflict, {
    file, content,
}: {
    file: SyncFile;
    content: Uint8Array;
}): Promise<boolean> {
    const { path } = conflict.plan;
    const { fileSystem, syncState } = conflict.context.device;
    // An interrupted sync can have saved the copy already. A file that is about to be deleted or replaced is not a copy.
    const isSavedCopy = ({ target }: ClientPathPlan) => target !== null && areSameEntries(target, file);
    const copyPath = createConflictedCopyPath({
        path,
        isPathTaken: (otherPath) => {
            const otherPlan = conflict.comparePath(otherPath);
            const isFree = otherPlan.local.type === 'deleted' && otherPlan.server.type === 'deleted';

            return !isFree && !isSavedCopy(otherPlan);
        },
    });
    const copyPlan = conflict.comparePath(copyPath);

    if (isSavedCopy(copyPlan)) {
        return true;
    }

    await syncState.writeLastSyncedEntry(copyPath, {
        version: copyPlan.serverVersion,
        entry: copyPlan.server,
        text: null,
        unsentConflict: createReport(conflict, {
            type: 'conflicted_copy',
            originalPath: path,
        }),
    });

    return fileSystem.writeFile(copyPath, {
        replaced: null,
        file: {
            content,
            createdAt: file.createdAt,
            modifiedAt: file.modifiedAt,
        },
    });
}

/**
 * Resolves a path that changed on both sides, by the rules in README.md. A merged file and a conflicted copy are
 * only saved here: the repeated sync uploads them as any other change.
 */
export async function syncConflict(conflict: ClientConflict): Promise<ClientPathResult> {
    const {
        context, plan, synced, isFirstSync,
    } = conflict;
    const {
        path, local, server,
    } = plan;
    const { fileSystem, onAction } = context.device;
    let resolution = choosePathConflictResolution({
        path,
        local,
        server,
        isFirstSync,
    });

    if (resolution === 'merge_texts' || resolution === 'merge_settings') {
        const result = local.type === 'file' && server.type === 'file'
            ? await saveMergedFile(conflict, {
                mergeType: resolution,
                local,
                server,
            })
            : null;

        if (result !== null) {
            return result;
        }

        resolution = 'keep_server_file_and_rename_local_file';
    }

    const isLocalKept = resolution === 'keep_local_version' || resolution === 'keep_local_folder_and_rename_server_file';
    const replaced = isLocalKept ? server : local;
    const isCopyNeeded = resolution !== 'keep_local_version' && resolution !== 'take_server_version';

    if (isCopyNeeded && replaced.type === 'file') {
        const content = isLocalKept
            ? await context.server.readContent(replaced.hash)
            : await readPlannedContent({
                fileSystem,
                path,
                hash: replaced.hash,
            });

        if (content === null || !await saveConflictedCopy(conflict, {
            file: replaced,
            content,
        })) {
            return 'repeat_later';
        }
    }

    const result = await syncPath(context, {
        ...plan,
        target: isLocalKept ? local : server,
        unsentConflict: isLocalKept ? synced?.unsentConflict ?? null : null,
    });

    if (result !== 'finished') {
        return result;
    }

    onAction({
        type: 'conflict_resolved',
        path,
        resolution,
    });

    return isCopyNeeded ? 'repeat_now' : 'finished';
}
