import type { RelativePath } from '../../types/Path/RelativePath';
import type { Sha256Hash } from '../../utils/crypto/sha256/Sha256Hash';
import { deepEqual } from '../../utils/Object/deepEqual/deepEqual';
import type {
    SyncChange, SyncLastHandledChange, SyncVersion, SyncWriteRequest, SyncWriteResponse, SyncApi,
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
    const waitingDevices = new Set<VoidFunction>();
    let lastVersion: SyncVersion = 0;
    let stateNumber = 1;

    function getStateId(): string {
        return `state-${stateNumber}`;
    }

    function getLastChange(): SyncLastHandledChange {
        return {
            stateId: getStateId(),
            version: lastVersion,
        };
    }

    function notifyWaitingDevices(): void {
        waitingDevices.forEach((resolve) => resolve());
        waitingDevices.clear();
    }

    function write({
        path, stateId, replacedVersion, change,
    }: SyncWriteRequest): SyncWriteResponse {
        const currentVersion = changes.get(path)?.version ?? 0;

        if (stateId !== getStateId() || currentVersion !== replacedVersion) {
            return { result: 'outdated' };
        }

        if (change.type === 'file') {
            contents.set(change.file.hash, change.content);
        }

        lastVersion += 1;
        changes.set(path, {
            path,
            version: lastVersion,
            entry: change.type === 'file' ? change.file : { type: change.type },
        });
        notifyWaitingDevices();

        return {
            result: 'saved',
            version: lastVersion,
        };
    }

    return {
        server: {
            getChanges: (after) => {
                const lastChange = getLastChange();
                const since = after?.stateId === lastChange.stateId ? after.version : 0;

                return Promise.resolve({
                    lastChange,
                    changes: [...changes.values()]
                        .filter(({ version }) => version > since)
                        .sort((a, b) => a.version - b.version),
                });
            },
            waitForNextChange: (after, signal) => new Promise((resolve) => {
                const lastChange = getLastChange();

                if (!signal.aborted && deepEqual(lastChange, after)) {
                    waitingDevices.add(resolve);
                    signal.addEventListener('abort', () => resolve(), { once: true });
                } else {
                    resolve();
                }
            }),
            readContent: (hash) => {
                const content = contents.get(hash);
                const isCurrent = [...changes.values()].some(({ entry }) => entry.type === 'file' && entry.hash === hash);

                if (content === undefined || !isCurrent) {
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
            notifyWaitingDevices();
        },
        loseEverything: () => {
            changes.clear();
            contents.clear();
            lastVersion = 0;
            stateNumber += 1;
            notifyWaitingDevices();
        },
    };
}
