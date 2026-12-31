import {
    describe, expect, it,
} from 'vitest';

import type { RelativePath } from '../../types/Path/RelativePath';
import type { Sha256Hash } from '../../utils/crypto/sha256/Sha256Hash';
import type {
    SyncVersion, SyncWriteResponse, SyncFile, SyncApi,
} from '../SyncApi';

import { createMemorySyncServer } from './createMemorySyncServer.test-util';

function createFile(hash: Sha256Hash): SyncFile {
    return {
        type: 'file',
        hash,
        createdAt: 1,
        modifiedAt: 2,
    };
}

function writeFile({
    server, path, stateId, replacedVersion, hash,
}: {
    server: SyncApi;
    path: RelativePath;
    stateId: string;
    replacedVersion: SyncVersion;
    hash: Sha256Hash;
}): Promise<SyncWriteResponse> {
    return server.write({
        path,
        stateId,
        replacedVersion,
        change: {
            type: 'file',
            file: createFile(hash),
            content: new TextEncoder().encode(`text of ${hash}`),
            conflict: null,
        },
    });
}

describe('createMemorySyncServer', () => {
    it('refuses a write that replaces an old version, and changes nothing', async () => {
        const { server } = createMemorySyncServer();
        const write = {
            server,
            path: 'note.md',
            stateId: 'state-1',
            replacedVersion: 0,
        };
        const first = await writeFile({
            ...write,
            hash: 'one',
        });
        const outdated = await writeFile({
            ...write,
            hash: 'two',
        });
        const all = await server.getChanges(null);

        expect(first).toEqual({
            result: 'saved',
            version: 1,
        });
        expect(outdated).toEqual({ result: 'outdated' });
        expect(all).toEqual({
            lastChange: {
                stateId: 'state-1',
                version: 1,
            },
            changes: [
                {
                    path: 'note.md',
                    version: 1,
                    entry: createFile('one'),
                },
            ],
        });
    });

    it('returns only the last change of each path after the given one, deletions included', async () => {
        const { server } = createMemorySyncServer();
        const stateId = 'state-1';

        await server.write({
            path: 'folder',
            stateId,
            replacedVersion: 0,
            change: { type: 'folder' },
        });
        await writeFile({
            server,
            path: 'note.md',
            stateId,
            replacedVersion: 0,
            hash: 'one',
        });
        await server.write({
            path: 'note.md',
            stateId,
            replacedVersion: 2,
            change: { type: 'deleted' },
        });
        const { lastChange, changes } = await server.getChanges({
            stateId,
            version: 1,
        });

        expect(lastChange.version).toBe(3);
        expect(changes).toEqual([
            {
                path: 'note.md',
                version: 3,
                entry: { type: 'deleted' },
            },
        ]);
    });

    it('gives a content by its hash', async () => {
        const { server } = createMemorySyncServer();

        await writeFile({
            server,
            path: 'note.md',
            stateId: 'state-1',
            replacedVersion: 0,
            hash: 'one',
        });
        const content = await server.readContent('one');
        const text = new TextDecoder().decode(content);
        const unknown = server.readContent('unknown');

        expect(text).toBe('text of one');
        await expect(unknown).rejects.toThrow('no content');
    });

    it('after losing a file, returns every other path and refuses writes for the old state', async () => {
        const { server, loseFiles } = createMemorySyncServer();
        const stateId = 'state-1';

        await writeFile({
            server,
            path: 'kept.md',
            stateId,
            replacedVersion: 0,
            hash: 'one',
        });
        await writeFile({
            server,
            path: 'lost.md',
            stateId,
            replacedVersion: 0,
            hash: 'two',
        });
        loseFiles(['lost.md']);
        const { lastChange, changes } = await server.getChanges({
            stateId,
            version: 2,
        });
        const oldState = await writeFile({
            server,
            path: 'kept.md',
            stateId,
            replacedVersion: 1,
            hash: 'three',
        });
        const paths = changes.map(({ path }) => path);

        expect(lastChange.stateId).toBe('state-2');
        expect(paths).toEqual(['kept.md']);
        expect(oldState).toEqual({ result: 'outdated' });
    });

    it('after losing everything, refuses a write whose version has the same number in the new state', async () => {
        const { server, loseEverything } = createMemorySyncServer();
        const write = {
            server,
            path: 'note.md',
            replacedVersion: 0,
            hash: 'one',
        };

        await writeFile({
            ...write,
            stateId: 'state-1',
        });
        loseEverything();
        const { changes } = await server.getChanges(null);
        const refilled = await writeFile({
            ...write,
            stateId: 'state-2',
        });
        const oldState = await writeFile({
            ...write,
            stateId: 'state-1',
            replacedVersion: 1,
            hash: 'two',
        });

        expect(changes).toEqual([]);
        expect(refilled).toEqual({
            result: 'saved',
            version: 1,
        });
        expect(oldState).toEqual({ result: 'outdated' });
    });
});
