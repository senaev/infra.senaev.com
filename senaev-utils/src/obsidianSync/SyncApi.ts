import type { UnsignedInteger } from '../types/Number/UnsignedInteger';
import type { RelativePath } from '../types/Path/RelativePath';
import type { UnixTimeMs } from '../types/Time/UnixTimeMs';

// Type names in this folder: `Client…` is only for the client, `Server…` only for the server, `Sync…` for both.

/** The server gives the next number to every change of any path. 0 is the time before the first one. */
export type SyncVersion = UnsignedInteger;

export type SyncFile = {
    type: 'file';
    /** SHA-256 of the content. */
    hash: string;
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

export type SyncWriteRequest = {
    path: RelativePath;
    /** The state that `replacedVersion` belongs to. */
    stateId: string;
    /** The version that the device has seen, or 0 for a new path. */
    replacedVersion: SyncVersion;
    change:
        /** `droppedPieces` is for the log of the server. It is `null` when the file is not the result of a merge. */
        | { type: 'file'; file: SyncFile; content: Uint8Array; droppedPieces: UnsignedInteger | null }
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

/** What the server offers and the client calls. A call rejects when there is no connection. */
export type SyncApi = {
    /** `null` asks for every path. */
    getChanges: (after: SyncLastHandledChange | null) => Promise<SyncChanges>;
    readContent: (hash: string) => Promise<Uint8Array>;
    write: (request: SyncWriteRequest) => Promise<SyncWriteResponse>;
};
