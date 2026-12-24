import type { RelativePath } from '../../types/Path/RelativePath';
import type {
    ServerChange, ServerVersion, ServerWrite, ServerWriteResult, SyncServer,
} from '../SyncServer';

/** A sync server that keeps everything in memory and follows the rules of the real one. */
export function createMemorySyncServer(): SyncServer {
    const changes = new Map<RelativePath, ServerChange>();
    const contents = new Map<string, Uint8Array>();
    let lastVersion: ServerVersion = 0;

    function write({
        path, replacedVersion, change,
    }: ServerWrite): ServerWriteResult {
        const currentVersion = changes.get(path)?.version ?? 0;

        if (currentVersion !== replacedVersion) {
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

        return {
            result: 'saved',
            version: lastVersion,
        };
    }

    return {
        getChanges: (since) => Promise.resolve({
            stateId: 'memory',
            version: lastVersion,
            changes: [...changes.values()]
                .filter(({ version }) => version > since)
                .sort((a, b) => a.version - b.version),
        }),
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
    };
}
