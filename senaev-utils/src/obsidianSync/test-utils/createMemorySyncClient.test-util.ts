import { getParentPath } from '../../files/getParentPath';
import type { RelativePath } from '../../types/Path/RelativePath';
import type { UnixTimeMs } from '../../types/Time/UnixTimeMs';
import { deepEqual } from '../../utils/Object/deepEqual/deepEqual';
import type { ClientSyncAction } from '../ClientSyncAction';
import type {
    ClientEntry, ClientFile, ClientFileSystem, ClientDevice, ClientLastSyncedEntry, ClientSentEntry,
} from '../ClientDevice';
import type { SyncLastHandledChange } from '../SyncApi';

export type MemorySyncClient = {
    device: ClientDevice;
    /** Everything that the sync changed, e.g. `uploaded note.md`, since the last call. Without the comparison of the files. */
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

/** A device with its files and its sync state in memory. */
export function createMemorySyncClient(): MemorySyncClient {
    /** `null` is a folder. */
    const vaultItems = new Map<RelativePath, ClientFile | null>();
    const syncedEntries = new Map<RelativePath, ClientLastSyncedEntry & { text: string | null }>();
    const sentEntries = new Map<RelativePath, ClientSentEntry>();
    let lastHandledChange: SyncLastHandledChange | null = null;
    let actions: ClientSyncAction[] = [];
    let readPaths: RelativePath[] = [];

    function assertParentExists(path: RelativePath): void {
        const parent = getParentPath(path);

        if (parent !== '' && vaultItems.get(parent) !== null) {
            throw new Error(`There is no folder for ${path}`);
        }
    }

    /** `Note.md` and `note.md` are the same file, as on a Mac and on Android. */
    function isFree(path: RelativePath): boolean {
        return [...vaultItems.keys()].every((other) => other.toLowerCase() !== path.toLowerCase());
    }

    function hasContent(path: RelativePath, content: Uint8Array | null): boolean {
        if (content === null) {
            return isFree(path);
        }

        const item = vaultItems.get(path);

        if (!item) {
            return false;
        }

        const itemBytes = [...item.content];
        const bytes = [...content];

        return deepEqual(itemBytes, bytes);
    }

    function createFolder(path: RelativePath): void {
        if (path === '' || vaultItems.has(path)) {
            return;
        }

        const parent = getParentPath(path);

        createFolder(parent);
        vaultItems.set(path, null);
    }

    const fileSystem: ClientFileSystem = {
        list: () => {
            const entries = [...vaultItems].map(([
                path,
                file,
            ]): ClientEntry => {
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

            if (!isFree(path)) {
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
            fileSystem,
            syncState: {
                readLastHandledChange: () => Promise.resolve(lastHandledChange),
                writeLastHandledChange: (change) => {
                    lastHandledChange = change;

                    return Promise.resolve();
                },
                readLastSyncedEntries: () => Promise.resolve(new Map(syncedEntries)),
                readLastSyncedText: (path) => Promise.resolve(syncedEntries.get(path)?.text ?? null),
                writeLastSyncedEntry: (path, synced) => {
                    syncedEntries.set(path, synced);
                    sentEntries.delete(path);

                    return Promise.resolve();
                },
                readSentEntries: () => Promise.resolve(new Map(sentEntries)),
                writeSentEntry: (path, sent) => {
                    sentEntries.set(path, sent);

                    return Promise.resolve();
                },
            },
            now: () => 0,
            onProgress: () => undefined,
            onAction: (action) => {
                actions.push(action);
            },
        },
        takeActions: () => {
            const changes = actions.filter(({ type }) => type !== 'reading_files' && type !== 'already_same');
            const taken = changes.map((action) => 'path' in action ? `${action.type} ${action.path}` : action.type);

            actions = [];

            return taken;
        },
        edit: ({
            path, text, modifiedAt,
        }) => {
            const parent = getParentPath(path);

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
