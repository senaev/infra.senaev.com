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
import type {
    SyncConflictReport, SyncEntry, SyncFile,
} from './SyncApi';

type ClientConflict = {
    context: ClientSyncContext;
    plan: ClientPathPlan;
    synced: SyncEntry;
    /** Whether the device has never finished a sync, so its files can be much older than the server's. */
    isFirstSync: boolean;
    /** Compares any other path of the vault. */
    comparePath: (path: RelativePath) => ClientPathPlan;
};

type MergedFile = {
    text: string;
    result: SyncConflictReport['result'];
};

function createReport({ plan, synced }: ClientConflict, result: SyncConflictReport['result']): SyncConflictReport {
    return {
        lastSyncedHash: synced.type === 'file' ? synced.hash : null,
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

/** Returns `null` when a version cannot be read as a text or as settings. */
async function syncMergedFile(conflict: ClientConflict, {
    mergeType, local, server,
}: {
    mergeType: 'merge_texts' | 'merge_settings';
    local: SyncFile;
    server: SyncFile;
}): Promise<ClientPathResult | null> {
    const { context, plan } = conflict;
    const { path } = plan;
    const {
        fileSystem, syncState, now, onAction,
    } = context.device;
    const localContent = await readPlannedContent({
        fileSystem,
        path,
        hash: local.hash,
    });

    if (localContent === null) {
        return 'local_changed';
    }

    const serverContent = await context.server.readContent(server.hash);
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

    const newContent = new TextEncoder().encode(merged.text);
    const hash = await hashFileContent(newContent);
    const target = [
        local,
        server,
    ].find((file) => file.hash === hash) ?? {
        type: 'file',
        hash,
        createdAt: server.createdAt,
        modifiedAt: now(),
    };
    const hasLostSetting = merged.result.type === 'merged_settings' && merged.result.keysWithLostLocalValue.length > 0;
    const result = await syncPath(context, {
        plan,
        target,
        newContent,
        conflict: target === server && !hasLostSetting ? null : createReport(conflict, merged.result),
    });

    if (result === 'finished') {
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
    }

    return result;
}

/** A copy that an interrupted sync has already made is used again. */
function saveConflictedCopy(conflict: ClientConflict, {
    file, content,
}: {
    file: SyncFile;
    content: Uint8Array;
}): Promise<ClientPathResult> {
    const { path } = conflict.plan;
    const copyPath = createConflictedCopyPath({
        path,
        isPathTaken: (otherPath) => {
            const { local, server } = conflict.comparePath(otherPath);

            return [
                local,
                server,
            ].some((entry) => entry.type !== 'deleted' && !areSameEntries(entry, file));
        },
    });
    const plan = conflict.comparePath(copyPath);

    return syncPath(conflict.context, {
        plan,
        target: file,
        newContent: content,
        conflict: areSameEntries(plan.server, file)
            ? null
            : createReport(conflict, {
                type: 'conflicted_copy',
                originalPath: path,
            }),
    });
}

/** Resolves a path that changed on both sides. The rules are in README.md. */
export async function syncConflict(conflict: ClientConflict): Promise<ClientPathResult> {
    const {
        context, plan, isFirstSync,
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
            ? await syncMergedFile(conflict, {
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
    const target = isLocalKept ? local : server;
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

        if (content === null) {
            return 'local_changed';
        }

        const copyResult = await saveConflictedCopy(conflict, {
            file: replaced,
            content,
        });

        if (copyResult !== 'finished') {
            return copyResult;
        }
    }

    const result = await syncPath(context, {
        plan,
        target,
        newContent: null,
        conflict: null,
    });

    if (result === 'finished') {
        onAction({
            type: 'conflict_resolved',
            path,
            resolution,
        });
    }

    return result;
}
