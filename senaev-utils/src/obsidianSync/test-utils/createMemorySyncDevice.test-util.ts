import type { RelativePath } from '../../types/Path/RelativePath';
import type { UnixTimeMs } from '../../types/Time/UnixTimeMs';
import { deepEqual } from '../../utils/Object/deepEqual/deepEqual';
import type { SyncAction } from '../SyncAction';
import type {
    LocalEntry, LocalFile, LocalVault, SyncDevice, SyncedEntry,
} from '../SyncDevice';
import type { LastHandledChange } from '../SyncServer';

export type MemorySyncDevice = {
    device: SyncDevice;
    /** Everything that the sync did, e.g. `uploaded note.md`, since the last call. */
    takeActions: () => string[];
    /** The user writes a file. The parent folders are created too, as Obsidian does. */
    edit: (file: { path: RelativePath; text: string; modifiedAt: UnixTimeMs }) => void;
    createFolder: (path: RelativePath) => void;
    /** The user deletes a file, or a folder with everything in it. */
    remove: (path: RelativePath) => void;
    /** The text of each file, and `null` for a folder. */
    getContents: () => Record<RelativePath, string | null>;
    /** The files that the sync has read since the last call. */
    takeReadPaths: () => RelativePath[];
};

function getParentFolder(path: RelativePath): RelativePath {
    const end = path.lastIndexOf('/');

    return end === -1 ? '' : path.slice(0, end);
}

/** A device with its vault and its storage in memory. */
export function createMemorySyncDevice(): MemorySyncDevice {
    /** `null` is a folder. */
    const vaultItems = new Map<RelativePath, LocalFile | null>();
    const syncedEntries = new Map<RelativePath, SyncedEntry & { text: string | null }>();
    let lastHandledChange: LastHandledChange | null = null;
    let actions: SyncAction[] = [];
    let readPaths: RelativePath[] = [];

    function assertParentExists(path: RelativePath): void {
        const parent = getParentFolder(path);

        if (parent !== '' && vaultItems.get(parent) !== null) {
            throw new Error(`There is no folder for ${path}`);
        }
    }

    function hasContent(path: RelativePath, content: Uint8Array | null): boolean {
        const item = vaultItems.get(path);

        if (content === null || !item) {
            return content === null && item === undefined;
        }

        const itemBytes = [...item.content];
        const bytes = [...content];

        return deepEqual(itemBytes, bytes);
    }

    function createFolder(path: RelativePath): void {
        if (path === '' || vaultItems.has(path)) {
            return;
        }

        const parent = getParentFolder(path);

        createFolder(parent);
        vaultItems.set(path, null);
    }

    const vault: LocalVault = {
        list: () => {
            const entries = [...vaultItems].map(([
                path,
                file,
            ]): LocalEntry => {
                if (file === null) {
                    return {
                        type: 'folder',
                        path,
                    };
                }

                return {
                    type: 'file',
                    path,
                    createdAt: file.createdAt,
                    modifiedAt: file.modifiedAt,
                };
            });

            return Promise.resolve(entries);
        },
        readFile: (path) => {
            readPaths.push(path);

            return Promise.resolve(vaultItems.get(path) ?? null);
        },
        writeFile: (path, { replaced, file }) => {
            assertParentExists(path);

            if (!hasContent(path, replaced)) {
                return Promise.resolve(false);
            }

            vaultItems.set(path, file);

            return Promise.resolve(true);
        },
        deleteFile: (path, replaced) => Promise.resolve(hasContent(path, replaced) && vaultItems.delete(path)),
        createFolder: (path) => {
            assertParentExists(path);

            if (vaultItems.has(path)) {
                return Promise.resolve(false);
            }

            vaultItems.set(path, null);

            return Promise.resolve(true);
        },
        deleteFolder: (path) => {
            const isFolder = vaultItems.get(path) === null;
            const isEmpty = [...vaultItems.keys()].every((other) => !other.startsWith(`${path}/`));

            return Promise.resolve(isFolder && isEmpty && vaultItems.delete(path));
        },
    };

    return {
        device: {
            vault,
            storage: {
                readLastHandledChange: () => Promise.resolve(lastHandledChange),
                writeLastHandledChange: (change) => {
                    lastHandledChange = change;

                    return Promise.resolve();
                },
                readSyncedEntries: () => Promise.resolve(new Map(syncedEntries)),
                readSyncedText: (path) => Promise.resolve(syncedEntries.get(path)?.text ?? null),
                writeSyncedEntry: (path, synced) => {
                    syncedEntries.set(path, synced);

                    return Promise.resolve();
                },
            },
            now: () => 0,
            onAction: (action) => {
                actions.push(action);
            },
        },
        takeActions: () => {
            const taken = actions.map((action) => 'path' in action ? `${action.type} ${action.path}` : action.type);

            actions = [];

            return taken;
        },
        edit: ({
            path, text, modifiedAt,
        }) => {
            const parent = getParentFolder(path);

            createFolder(parent);
            vaultItems.set(path, {
                content: new TextEncoder().encode(text),
                createdAt: 1,
                modifiedAt,
            });
        },
        createFolder,
        remove: (path) => {
            [...vaultItems.keys()]
                .filter((other) => other === path || other.startsWith(`${path}/`))
                .forEach((other) => vaultItems.delete(other));
        },
        getContents: () => {
            const contents: Record<RelativePath, string | null> = {};

            for (const [
                path,
                file,
            ] of vaultItems) {
                contents[path] = file === null ? null : new TextDecoder().decode(file.content);
            }

            return contents;
        },
        takeReadPaths: () => {
            const taken = readPaths;

            readPaths = [];

            return taken;
        },
    };
}
