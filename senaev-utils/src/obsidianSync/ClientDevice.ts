import type { UnsignedInteger } from '../types/Number/UnsignedInteger';
import type { RelativePath } from '../types/Path/RelativePath';
import type { UnixTimeMs } from '../types/Time/UnixTimeMs';

import type { ClientSyncAction } from './ClientSyncAction';
import type {
    SyncConflictReport, SyncLastHandledChange, SyncVersion, SyncEntry,
} from './SyncApi';

export type ClientFile = {
    content: Uint8Array;
    createdAt: UnixTimeMs;
    modifiedAt: UnixTimeMs;
};

export type ClientEntry =
    | { type: 'file'; path: RelativePath; createdAt: UnixTimeMs; modifiedAt: UnixTimeMs }
    | { type: 'folder'; path: RelativePath };

/**
 * The real files and folders of the vault on the device. A change names the content that it replaces, or `null` for a free path.
 * It returns `false` and changes nothing when something else is there, e.g. because the user is typing.
 * On a Mac and on Android a path is not free while the same name in another letter case is there.
 */
export type ClientFileSystem = {
    list: () => Promise<ClientEntry[]>;
    readFile: (path: RelativePath) => Promise<ClientFile | null>;
    writeFile: (path: RelativePath, change: { replaced: Uint8Array | null; file: ClientFile }) => Promise<boolean>;
    deleteFile: (path: RelativePath, replaced: Uint8Array) => Promise<boolean>;
    createFolder: (path: RelativePath) => Promise<boolean>;
    /** Returns `false` when the folder is not empty. */
    deleteFolder: (path: RelativePath) => Promise<boolean>;
};

/** What the device and the server both had at a path after its last sync. */
export type ClientLastSyncedEntry = {
    /** The state that `version` belongs to. Another one than the server has means that the server lost data since then. */
    stateId: string;
    version: SyncVersion;
    /** With the modification time of the file on this device: another time means that it must be read again. */
    entry: SyncEntry;
    /** The file here is the result of a conflict. The report goes to the server with the next upload of the file. */
    unsentConflict: SyncConflictReport | null;
};

/**
 * What the device sent to the server without knowing yet that it was saved. When the server has exactly this, it is the
 * device's own change. Otherwise a file that the user has restored since then would be deleted again.
 */
export type ClientSentEntry = {
    stateId: string;
    entry: SyncEntry;
};

/** What the sync remembers between its runs, stored on the device outside the vault. It must survive a restart. */
export type ClientSyncState = {
    /** `null` before the first sync has finished. */
    readLastHandledChange: () => Promise<SyncLastHandledChange | null>;
    /** Only after all changes up to this one are handled. After a crash, the device asks for them again. */
    writeLastHandledChange: (lastHandledChange: SyncLastHandledChange) => Promise<void>;
    readLastSyncedEntries: () => Promise<Map<RelativePath, ClientLastSyncedEntry>>;
    /** The base of the next merge. `null` when the last synced version was not a text that can be merged. */
    readLastSyncedText: (path: RelativePath) => Promise<string | null>;
    /** It also deletes the sent entry of the path. */
    writeLastSyncedEntry: (path: RelativePath, lastSynced: ClientLastSyncedEntry & { text: string | null }) => Promise<void>;
    readSentEntries: () => Promise<Map<RelativePath, ClientSentEntry>>;
    writeSentEntry: (path: RelativePath, sent: ClientSentEntry) => Promise<void>;
};

/** First the new and changed files are read, then the files and folders that differ are synced. */
export type ClientSyncProgress = {
    step: 'reading' | 'syncing';
    /** With the current one. */
    remaining: UnsignedInteger;
};

/** Everything that the sync engine gets from the device. */
export type ClientDevice = {
    onProgress: (progress: ClientSyncProgress) => void;
    fileSystem: ClientFileSystem;
    syncState: ClientSyncState;
    now: () => UnixTimeMs;
    onAction: (action: ClientSyncAction) => void;
};
