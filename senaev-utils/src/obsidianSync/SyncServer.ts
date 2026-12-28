import type { UnsignedInteger } from '../types/Number/UnsignedInteger';
import type { RelativePath } from '../types/Path/RelativePath';
import type { UnixTimeMs } from '../types/Time/UnixTimeMs';

/** The server gives the next number to every change of any path. 0 is the time before the first one. */
export type ServerVersion = UnsignedInteger;

export type SyncFile = {
    type: 'file';
    /** SHA-256 of the content. */
    hash: string;
    createdAt: UnixTimeMs;
    modifiedAt: UnixTimeMs;
};

/** What is at a path. A deleted one stays known, so the other devices learn about the deletion. */
export type SyncEntry = SyncFile | { type: 'folder' } | { type: 'deleted' };

export type ServerChange = {
    path: RelativePath;
    version: ServerVersion;
    entry: SyncEntry;
};

export type LastHandledChange = {
    /** The server takes another ID when it lost files or its index. Then the versions of the old ID mean nothing. */
    stateId: string;
    version: ServerVersion;
};

export type ServerChanges = {
    /** What to ask after the next time. Another `stateId` than the asked one means that `changes` has every path. */
    lastChange: LastHandledChange;
    /** Only the last change of each path. */
    changes: ServerChange[];
};

/** What the device did with a file that changed on both sides. For the log and the alert of the server. */
export type SyncConflictReport = {
    /** `null` when both sides created the file. */
    lastSyncedHash: string | null;
    localHash: string;
    result:
        /** The server raises an alert when `linesKeptTwice` is not 0. */
        | { type: 'merged_texts'; linesKeptTwice: UnsignedInteger }
        | { type: 'merged_settings'; keysWithLostLocalValue: string[] }
        /** This file is the copy, and the server raises an alert. */
        | { type: 'conflicted_copy'; originalPath: RelativePath };
};

export type ServerWrite = {
    path: RelativePath;
    /** The state that `replacedVersion` belongs to. */
    stateId: string;
    /** The version that the device has seen, or 0 for a new path. */
    replacedVersion: ServerVersion;
    change:
        | { type: 'file'; file: SyncFile; content: Uint8Array; conflict: SyncConflictReport | null }
        | { type: 'folder' }
        | { type: 'deleted' };
};

export type ServerWriteResult =
    | { result: 'saved'; version: ServerVersion }
    /**
     * Nothing was changed: the path has a newer version than the replaced one, or the server has another
     * `stateId`. The device asks for the changes and tries again. HTTP 409.
     */
    | { result: 'outdated' };

/** The server as the sync engine sees it. A call rejects when there is no connection. */
export type SyncServer = {
    /** `null` asks for every path. */
    getChanges: (after: LastHandledChange | null) => Promise<ServerChanges>;
    readContent: (hash: string) => Promise<Uint8Array>;
    write: (write: ServerWrite) => Promise<ServerWriteResult>;
};
