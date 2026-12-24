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

export type ServerChanges = {
    /** Another ID means that the server lost its state, so its versions cannot be compared with the known ones. */
    stateId: string;
    /** The version to ask from the next time. */
    version: ServerVersion;
    /** Only the last change of each path. */
    changes: ServerChange[];
};

/** Sent with a merged note, so that the server can log the merge and keep the local text in the history. */
export type MergeReport = {
    localText: string;
    droppedPieces: UnsignedInteger;
};

export type ServerWrite = {
    path: RelativePath;
    /** The version that the device has seen, or 0 for a new path. */
    replacedVersion: ServerVersion;
    change:
        | { type: 'file'; file: SyncFile; content: Uint8Array; merge: MergeReport | null }
        | { type: 'folder' }
        | { type: 'deleted' };
};

export type ServerWriteResult =
    | { result: 'saved'; version: ServerVersion }
    /** The path has a newer version than the replaced one, and nothing was changed: HTTP 409. */
    | { result: 'outdated' };

/** The server as the sync engine sees it. A call rejects when there is no connection. */
export type SyncServer = {
    getChanges: (since: ServerVersion) => Promise<ServerChanges>;
    readContent: (hash: string) => Promise<Uint8Array>;
    write: (write: ServerWrite) => Promise<ServerWriteResult>;
};
