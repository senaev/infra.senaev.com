import type { RelativePath } from '../../types/Path/RelativePath';
import type { Sha256Hash } from '../../utils/crypto/sha256/Sha256Hash';
import type {
    SyncChange, SyncVersion, SyncWriteRequest, SyncWriteResponse, SyncApi,
} from '../SyncApi';

export type MemorySyncServer = {
    server: SyncApi;
    /** The files disappear from the disk, and the server finds it: it forgets them and takes a new state ID. */
    loseFiles: (paths: RelativePath[]) => void;
    /** The server starts again with an empty disk and an empty index. */
    loseEverything: () => void;
};

/** A sync server that keeps everything in memory and follows the rules of the real one. */
export function createMemorySyncServer(): MemorySyncServer {
    const changes = new Map<RelativePath, SyncChange>();
    const contents = new Map<Sha256Hash, Uint8Array>();
    let lastVersion: SyncVersion = 0;
    let stateNumber = 1;

    function getStateId(): string {
        return `state-${stateNumber}`;
    }

    function hasFile(hash: Sha256Hash): boolean {
        return [...changes.values()].some(({ entry }) => entry.type === 'file' && entry.hash === hash);
    }

    function write({
        path, stateId, replacedVersion, change,
    }: SyncWriteRequest): SyncWriteResponse {
        const currentVersion = changes.get(path)?.version ?? 0;

        if (stateId !== getStateId() || currentVersion !== replacedVersion) {
            return { result: 'outdated' };
        }

        if (change.type === 'file' && change.content !== null) {
            contents.set(change.file.hash, change.content);
        }

        if (change.type === 'file' && change.content === null && !hasFile(change.file.hash)) {
            return { result: 'content_missing' };
        }

        lastVersion += 1;
        changes.set(path, {
            path,
            version: lastVersion,
            entry: change.type === 'file' ? change.file : { type: change.type },
        });

        return {
            result: 'saved',
            version: lastVersion,
        };
    }

    return {
        server: {
            getChanges: (after) => {
                const stateId = getStateId();
                const since = after?.stateId === stateId ? after.version : 0;

                return Promise.resolve({
                    lastChange: {
                        stateId,
                        version: lastVersion,
                    },
                    changes: [...changes.values()]
                        .filter(({ version }) => version > since)
                        .sort((a, b) => a.version - b.version),
                });
            },
            readContent: (hash) => {
                const content = contents.get(hash);

                if (content === undefined) {
                    const error = new Error(`The server has no content with the hash ${hash}`);

                    return Promise.reject(error);
                }

                return Promise.resolve(content);
            },
            write: (serverWrite) => {
                const result = write(serverWrite);

                return Promise.resolve(result);
            },
        },
        loseFiles: (paths) => {
            paths.forEach((path) => changes.delete(path));
            stateNumber += 1;
        },
        loseEverything: () => {
            changes.clear();
            contents.clear();
            lastVersion = 0;
            stateNumber += 1;
        },
    };
}
