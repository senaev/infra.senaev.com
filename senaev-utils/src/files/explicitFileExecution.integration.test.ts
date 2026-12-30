import {
    mkdtemp, readFile, rm, truncate, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createCommandExecution } from '../commands/CommandExecution';
import { walkDirectory } from '../utils/fs/walkDirectory/walkDirectory';
import { createFileIfNotExists, replaceFileAtomically } from '../utils/fs/atomicFileWrite/atomicFileWrite';

import { createFileDiffAsync } from './createFileDiffAsync';
import {
    MAX_FILE_BYTES, MAX_EDITABLE_TEXT_FILE_BYTES, readTextFile,
} from './readTextFile';
import { prepareNewFilePath } from './rootRelativePath';
import { replaceExactlyOnceAsync } from './textEdits';
import { withExclusiveFileWrite } from './withExclusiveFileWrite';

// The diff runs in this thread: createFileDiffAsync.integration.test.ts tests the real worker.
vi.mock(import('./createFileDiffAsync'), async () => {
    const { createFileDiffInThread } = await import('./test-utils/createFileDiffInThread.test-util');

    return { createFileDiffAsync: vi.fn(createFileDiffInThread) };
});

let root: string;

beforeEach(async () => {
    const tmpdirResult = tmpdir();
    const joined = join(tmpdirResult, 'explicit-file-execution-');

    root = await mkdtemp(joined);
});
afterEach(async () => {
    await rm(root, {
        recursive: true,
        force: true,
    });
});

describe('explicit file execution capabilities', () => {
    it('reads, edits, computes a diff and publishes using only explicit capabilities', async () => {
        const file = join(root, 'sample.md');
        const ownChanges = new Set<string>();
        const execution = createCommandExecution({ updateChangedFilesList: (path) => ownChanges.add(path) });

        await writeFile(file, 'before');
        const result = await withExclusiveFileWrite({
            path: file,
            execution,
            run: async () => {
                const before = await readTextFile({
                    path: file,
                    execution,
                });
                const after = await replaceExactlyOnceAsync(before, 'before', 'after', { execution });
                const diff = await createFileDiffAsync('sample.md', before, after, execution);

                await replaceFileAtomically({
                    absolutePath: file,
                    content: after,
                    modifiedAt: undefined,
                    signal: execution.signal,
                });
                execution.updateChangedFilesList('sample.md');

                return diff;
            },
        });

        const contents2 = await readFile(file, 'utf8');

        expect(contents2).toBe('after');
        expect(result.diff).toContain('+after');
        expect([...ownChanges]).toEqual(['sample.md']);
        const newPath = await prepareNewFilePath({
            root,
            relativePath: 'new/child.md',
            execution,
        });

        const joined = join(root, 'new/child.md');

        expect(newPath).toBe(joined);
        const hasItem = ownChanges.has('new');

        expect(hasItem).toBe(true);
        await createFileIfNotExists({
            absolutePath: newPath,
            content: 'created',
            modifiedAt: undefined,
            signal: execution.signal,
        });
        execution.updateChangedFilesList('new/child.md');
        const fileExclusively = createFileIfNotExists({
            absolutePath: file,
            content: 'overwrite',
            modifiedAt: undefined,
            signal: execution.signal,
        });

        await expect(fileExclusively).rejects.toMatchObject({ code: 'EEXIST' });
        const contents = await readFile(file, 'utf8');

        expect(contents).toBe('after');
        const walk = await walkDirectory(root, '', {}, execution);

        const sortedItems = walk.files.sort();

        expect(sortedItems).toEqual([
            'new/child.md',
            'sample.md',
        ]);
        expect(walk.errors).toEqual([]);
    });

    it('rejects a text file larger than 25 MiB when no limit is passed', async () => {
        const path = join(root, 'large.md');
        const execution = createCommandExecution();

        await writeFile(path, '');
        await truncate(path, MAX_FILE_BYTES + 1);

        const text = readTextFile({
            path,
            execution,
        });

        await expect(text).rejects.toMatchObject({
            code: 'file_too_large',
            message: 'The text file is larger than 25 MB',
        });
    });

    it('rejects pre-aborted work without invoking a mutation handler or reserving its path', async () => {
        const controller = new AbortController();
        const reason = Object.assign(new Error('cancelled'), { code: 'ENOENT' });
        const run = vi.fn(() => Promise.resolve('unexpected'));

        controller.abort(reason);
        const execution = createCommandExecution({ signal: controller.signal });

        const joined = join(root, 'missing');
        const textFile = readTextFile({
            path: joined,
            execution,
            maxBytes: MAX_EDITABLE_TEXT_FILE_BYTES,
        });

        await expect(textFile).rejects.toBe(reason);
        const replaceExactlyOnceAsyncResult = replaceExactlyOnceAsync('text', 'missing', 'new', { execution });

        await expect(replaceExactlyOnceAsyncResult).rejects.toBe(reason);
        const fileDiffAsync = createFileDiffAsync('note', 'old', 'new', execution);

        await expect(fileDiffAsync).rejects.toBe(reason);
        const exclusiveWriteResult = withExclusiveFileWrite({
            path: 'reserved',
            execution,
            run,
        });

        await expect(exclusiveWriteResult).rejects.toBe(reason);
        expect(run).not.toHaveBeenCalled();
        const commandExecution = createCommandExecution();
        const laterWrite = await withExclusiveFileWrite({
            path: 'reserved',
            execution: commandExecution,
            run: () => Promise.resolve('available'),
        });

        expect(laterWrite).toBe('available');
    });

    it('releases reservations after cancellation of a running handler', async () => {
        const controller = new AbortController();
        const reason = new Error('cancel active mutation');
        let started = () => {};
        const ready = new Promise<void>((resolve) => {
            started = resolve;
        });
        const execution = createCommandExecution({ signal: controller.signal });
        const running = withExclusiveFileWrite({
            path: 'active',
            execution,
            run: async () => {
                started();
                await new Promise<void>((resolve) => execution.signal.addEventListener('abort', () => resolve(), { once: true }));
                execution.throwIfAborted();
            },
        });
        const observed = running.catch((error: unknown) => error);

        try {
            await ready;
            controller.abort(reason);
            expect(await observed).toBe(reason);
            const commandExecution = createCommandExecution();
            const exclusiveWriteResult = await withExclusiveFileWrite({
                path: 'active',
                execution: commandExecution,
                run: () => Promise.resolve('released'),
            });

            expect(exclusiveWriteResult).toBe('released');
        } finally {
            controller.abort(reason);
            await observed;
        }
    });
});
