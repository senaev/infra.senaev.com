import type { UnsignedInteger } from '../types/Number/UnsignedInteger';
import type { RelativePath } from '../types/Path/RelativePath';
import type { UnixTimeMs } from '../types/Time/UnixTimeMs';
import type { Sha256Hash } from '../utils/crypto/sha256/Sha256Hash';

// Type names in this folder: `Client…` is only for the client, `Server…` only for the server, `Sync…` for both.

/** The server gives the next number to every change of any path. 0 is the time before the first one. */
export type SyncVersion = UnsignedInteger;

export type SyncFile = {
    type: 'file';
    hash: Sha256Hash;
    createdAt: UnixTimeMs;
    modifiedAt: UnixTimeMs;
};

/** What is at a path. A deleted one stays known, so the other devices learn about the deletion. */
export type SyncEntry = SyncFile | { type: 'folder' } | { type: 'deleted' };

export type SyncChange = {
    path: RelativePath;
    version: SyncVersion;
    entry: SyncEntry;
};

export type SyncLastHandledChange = {
    /** The server takes another ID when it lost files or its index. Then the versions of the old ID mean nothing. */
    stateId: string;
    version: SyncVersion;
};

export type SyncChanges = {
    /** What to ask after the next time. Another `stateId` than the asked one means that `changes` has every path. */
    lastChange: SyncLastHandledChange;
    /** Only the last change of each path. */
    changes: SyncChange[];
};

/** What the device did with a file that changed on both sides. For the log and the alert of the server. */
export type SyncConflictReport = {
    /** `null` when both sides created the file. */
    lastSyncedHash: Sha256Hash | null;
    /** `null` when the device has a folder at this path. */
    localHash: Sha256Hash | null;
    /** `null` when the server has a folder at this path. */
    serverHash: Sha256Hash | null;
    result:
        /** The server raises an alert when `linesKeptTwice` is not 0. */
        | { type: 'merged_texts'; linesKeptTwice: UnsignedInteger }
        | { type: 'merged_settings'; keysWithLostLocalValue: string[] }
        /** This file is the copy, and the server raises an alert. */
        | { type: 'conflicted_copy'; originalPath: RelativePath };
};

export type SyncWriteRequest = {
    path: RelativePath;
    /** The state that `replacedVersion` belongs to. */
    stateId: string;
    /** The version that the device has seen, or 0 for a new path. */
    replacedVersion: SyncVersion;
    change:
        | { type: 'file'; file: SyncFile; content: Uint8Array; conflict: SyncConflictReport | null }
        | { type: 'folder' }
        | { type: 'deleted' };
};

export type SyncWriteResponse =
    | { result: 'saved'; version: SyncVersion }
    /**
     * Nothing was changed: the path has a newer version than the replaced one, or the server has another
     * `stateId`. The device asks for the changes and tries again. HTTP 409.
     */
    | { result: 'outdated' };

/** What the server offers and the client calls. A call rejects when there is no connection or no answer. */
export type SyncApi = {
    /** `null` asks for every path. */
    getChanges: (after: SyncLastHandledChange | null) => Promise<SyncChanges>;
    /** Resolves when the server has something newer, after 25 seconds, or when `signal` aborts. */
    waitForNextChange: (after: SyncLastHandledChange, signal: AbortSignal) => Promise<void>;
    readContent: (hash: Sha256Hash) => Promise<Uint8Array>;
    write: (request: SyncWriteRequest) => Promise<SyncWriteResponse>;
};
