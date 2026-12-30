import type { RelativePath } from '../types/Path/RelativePath';

import { createConflictedCopyPath } from './createConflictedCopyPath';
import { downloadFile } from './downloadFile';
import { getMergeType } from './getMergeType';
import { hashFileContent } from './hashFileContent';
import { mergeSettings } from './mergeSettings';
import { mergeTexts } from './mergeTexts';
import { areSameEntries, type ClientPathPlan } from './planSync';
import {
    decodeMergeableText, readPlannedContent, type ClientPathResult,
} from './syncPath';
import type { ClientDevice, ClientLastSyncedEntry } from './ClientDevice';
import type {
    SyncApi, SyncConflictReport, SyncFile,
} from './SyncApi';

type ClientConflict = {
    device: ClientDevice;
    readServerFile: SyncApi['readFile'];
    stateId: string;
    plan: ClientPathPlan;
    synced: ClientLastSyncedEntry | null;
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
    const previous = plan.unsentConflict;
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
    path, baseText, localText, serverText,
}: {
    path: RelativePath;
    baseText: string | null;
    localText: string;
    serverText: string;
}): MergedFile | null {
    if (getMergeType(path) === 'merge_texts') {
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
 * Saves the merged file on top of the server version, so it becomes a usual local edit of that version.
 * Returns `null` when the versions cannot be merged.
 */
async function saveMergedFile(conflict: ClientConflict, {
    localContent, local, server,
}: {
    localContent: Uint8Array;
    local: SyncFile;
    server: SyncFile;
}): Promise<ClientPathResult | null> {
    const { path, serverVersion } = conflict.plan;
    const {
        fileSystem, syncState, now, onAction,
    } = conflict.device;

    if (getMergeType(path) === null) {
        return null;
    }

    const serverContent = await downloadFile({
        readServerFile: conflict.readServerFile,
        path,
        hash: server.hash,
    });
    const localText = decodeMergeableText(path, localContent);
    const serverText = decodeMergeableText(path, serverContent);

    if (localText === null || serverText === null) {
        return null;
    }

    // After a loss, the server version can be older than the last synced one, which is then not their common base.
    const hasBase = conflict.synced?.stateId === conflict.stateId;
    const merged = mergeFile({
        path,
        baseText: hasBase ? await syncState.readLastSyncedText(path) : null,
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
        stateId: conflict.stateId,
        version: serverVersion,
        entry: server,
        text: serverText,
        unsentConflict: isServerVersion && !hasLostSetting ? null : report,
    });
    onAction({
        type: 'conflict_resolved',
        path,
        result: merged.result,
    });

    return 'repeat_now';
}

/** Saves the copy as a usual new file. */
async function saveConflictedCopy(conflict: ClientConflict, {
    file, content,
}: {
    file: SyncFile;
    content: Uint8Array;
}): Promise<boolean> {
    const { path } = conflict.plan;
    const {
        fileSystem, syncState, onAction,
    } = conflict.device;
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

    const result: ConflictResult = {
        type: 'conflicted_copy',
        originalPath: path,
    };

    await syncState.writeLastSyncedEntry(copyPath, {
        stateId: conflict.stateId,
        version: copyPlan.serverVersion,
        entry: copyPlan.server,
        text: null,
        unsentConflict: createReport(conflict, result),
    });

    const isSaved = await fileSystem.writeFile(copyPath, {
        replaced: null,
        file: {
            content,
            createdAt: file.createdAt,
            modifiedAt: file.modifiedAt,
        },
    });

    if (isSaved) {
        onAction({
            type: 'conflict_resolved',
            path: copyPath,
            result,
        });
    }

    return isSaved;
}

/**
 * Turns a conflict into usual changes of this device, by the rules in README.md. It sends nothing to the server:
 * the repeated sync does.
 */
export async function resolveConflict(conflict: ClientConflict): Promise<ClientPathResult> {
    const { fileSystem, syncState } = conflict.device;
    const {
        path, local, server, serverVersion,
    } = conflict.plan;

    if (local.type === 'file') {
        const content = await readPlannedContent({
            fileSystem,
            path,
            hash: local.hash,
        });

        if (content === null) {
            return 'repeat_later';
        }

        const mergeResult = server.type === 'file'
            ? await saveMergedFile(conflict, {
                localContent: content,
                local,
                server,
            })
            : null;

        if (mergeResult !== null) {
            return mergeResult;
        }

        // The path is free after that, so the sync takes the server version.
        const isRenamed = await saveConflictedCopy(conflict, {
            file: local,
            content,
        }) && await fileSystem.deleteFile(path, content);

        return isRenamed ? 'repeat_now' : 'repeat_later';
    }

    if (server.type !== 'file') {
        throw new Error('A conflict must have a file');
    }

    const content = await downloadFile({
        readServerFile: conflict.readServerFile,
        path,
        hash: server.hash,
    });

    if (!await saveConflictedCopy(conflict, {
        file: server,
        content,
    })) {
        return 'repeat_later';
    }

    // The folder here becomes a usual local change of the server file.
    await syncState.writeLastSyncedEntry(path, {
        stateId: conflict.stateId,
        version: serverVersion,
        entry: server,
        text: null,
        unsentConflict: null,
    });

    return 'repeat_now';
}
