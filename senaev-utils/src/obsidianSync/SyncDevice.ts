import type { RelativePath } from '../types/Path/RelativePath';
import type { UnixTimeMs } from '../types/Time/UnixTimeMs';

import type { SyncAction } from './SyncAction';
import type {
    LastHandledChange, ServerVersion, SyncEntry,
} from './SyncServer';

export type LocalFile = {
    content: Uint8Array;
    createdAt: UnixTimeMs;
    modifiedAt: UnixTimeMs;
};

export type LocalEntry =
    | { type: 'file'; path: RelativePath; createdAt: UnixTimeMs; modifiedAt: UnixTimeMs }
    | { type: 'folder'; path: RelativePath };

/**
 * The vault on the device. A change names the content that it replaces, or `null` for a free path.
 * It returns `false` and changes nothing when something else is there, e.g. because the user is typing.
 */
export type LocalVault = {
    list: () => Promise<LocalEntry[]>;
    readFile: (path: RelativePath) => Promise<LocalFile | null>;
    writeFile: (path: RelativePath, change: { replaced: Uint8Array | null; file: LocalFile }) => Promise<boolean>;
    deleteFile: (path: RelativePath, replaced: Uint8Array) => Promise<boolean>;
    createFolder: (path: RelativePath) => Promise<boolean>;
    /** Returns `false` when the folder is not empty. */
    deleteFolder: (path: RelativePath) => Promise<boolean>;
};

/** What the device and the server both had at a path after its last sync. */
export type SyncedEntry = {
    version: ServerVersion;
    entry: SyncEntry;
    /** The base of the next merge of a file with a `getMergeType`. `null` for everything else. */
    text: string | null;
};

/** The memory of the sync on the device, outside the vault. It must survive a restart. */
export type SyncStorage = {
    /** `null` before the first sync has finished. */
    readLastHandledChange: () => Promise<LastHandledChange | null>;
    /** Only after all changes up to this one are handled. After a crash, the device asks for them again. */
    writeLastHandledChange: (lastHandledChange: LastHandledChange) => Promise<void>;
    readSyncedEntries: () => Promise<Map<RelativePath, SyncedEntry>>;
    writeSyncedEntry: (path: RelativePath, synced: SyncedEntry) => Promise<void>;
};

/** Everything that the sync engine gets from the device. */
export type SyncDevice = {
    vault: LocalVault;
    storage: SyncStorage;
    now: () => UnixTimeMs;
    onAction: (action: SyncAction) => void;
};
