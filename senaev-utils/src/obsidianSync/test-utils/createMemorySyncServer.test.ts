import {
    describe, expect, it,
} from 'vitest';

import type {
    ServerVersion, ServerWriteResult, SyncFile, SyncServer,
} from '../SyncServer';

import { createMemorySyncServer } from './createMemorySyncServer.test-util';

function createFile(hash: string): SyncFile {
    return {
        type: 'file',
        hash,
        createdAt: 1,
        modifiedAt: 2,
    };
}

function writeNote({
    server, replacedVersion, hash,
}: {
    server: SyncServer;
    replacedVersion: ServerVersion;
    hash: string;
}): Promise<ServerWriteResult> {
    return server.write({
        path: 'note.md',
        replacedVersion,
        change: {
            type: 'file',
            file: createFile(hash),
            content: new TextEncoder().encode(`text of ${hash}`),
            merge: null,
        },
    });
}

describe('createMemorySyncServer', () => {
    it('refuses a write that replaces an old version, and changes nothing', async () => {
        const server = createMemorySyncServer();
        const first = await writeNote({
            server,
            replacedVersion: 0,
            hash: 'one',
        });
        const outdated = await writeNote({
            server,
            replacedVersion: 0,
            hash: 'two',
        });
        const { version, changes } = await server.getChanges(0);

        expect(first).toEqual({
            result: 'saved',
            version: 1,
        });
        expect(outdated).toEqual({ result: 'outdated' });
        expect(version).toBe(1);
        expect(changes).toEqual([
            {
                path: 'note.md',
                version: 1,
                entry: createFile('one'),
            },
        ]);
    });

    it('returns only the last change of each path after the given version, deletions included', async () => {
        const server = createMemorySyncServer();

        await server.write({
            path: 'folder',
            replacedVersion: 0,
            change: { type: 'folder' },
        });
        await writeNote({
            server,
            replacedVersion: 0,
            hash: 'one',
        });
        await server.write({
            path: 'note.md',
            replacedVersion: 2,
            change: { type: 'deleted' },
        });
        const { version, changes } = await server.getChanges(1);

        expect(version).toBe(3);
        expect(changes).toEqual([
            {
                path: 'note.md',
                version: 3,
                entry: { type: 'deleted' },
            },
        ]);
    });

    it('gives a content by its hash', async () => {
        const server = createMemorySyncServer();

        await writeNote({
            server,
            replacedVersion: 0,
            hash: 'one',
        });
        const content = await server.readContent('one');
        const text = new TextDecoder().decode(content);
        const unknown = server.readContent('unknown');

        expect(text).toBe('text of one');
        await expect(unknown).rejects.toThrow('no content');
    });
});
