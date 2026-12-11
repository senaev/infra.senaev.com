import {
    mkdtemp, readFile, rm, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createCommandExecution, type CommandExecution } from '../commands/CommandExecution';
import { walkDirectory } from '../utils/fs/walkDirectory/walkDirectory';
import { createFileExclusively, replaceFileAtomically } from '../utils/fs/atomicFileWrite/atomicFileWrite';

import { createFileDiffAsync } from './createFileDiffAsync';
import { readTextFile } from './readTextFile';
import { prepareNewFilePath } from './rootRelativePath';
import { replaceExactlyOnceAsync } from './textEdits';
import { withFileMutation } from './withFileMutation';

// The diff runs in this thread: createFileDiffAsync.integration.test.ts tests the real worker.
vi.mock(import('./createFileDiffAsync'), async () => {
    const { createFileDiff } = await import('./createFileDiff');

    return {
        createFileDiffAsync: vi.fn(async (path: string, before: string, after: string, execution: CommandExecution) => {
            execution.throwIfAborted();
            await execution.checkpoint();

            return createFileDiff(path, before, after);
        }),
    };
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
        const execution = createCommandExecution({ changedPath: (path) => ownChanges.add(path) });

        await writeFile(file, 'before');
        const result = await withFileMutation(file, async () => {
            const before = await readTextFile(file, execution);
            const after = await replaceExactlyOnceAsync(before, 'before', 'after', { execution });
            const diff = await createFileDiffAsync('sample.md', before, after, execution);

            await replaceFileAtomically(file, after, execution.signal, () => execution.changedPath('sample.md'));

            return diff;
        }, execution);

        const contents2 = await readFile(file, 'utf8');

        expect(contents2).toBe('after');
        expect(result.diff).toContain('+after');
        expect([...ownChanges]).toEqual(['sample.md']);
        const newPath = await prepareNewFilePath(root, 'new/child.md', execution);

        const joined = join(root, 'new/child.md');

        expect(newPath).toBe(joined);
        const hasItem = ownChanges.has('new');

        expect(hasItem).toBe(true);
        await createFileExclusively(newPath, 'created', execution.signal, () => execution.changedPath('new/child.md'));
        const fileExclusively = createFileExclusively(file, 'overwrite', execution.signal);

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

    it('rejects pre-aborted work without invoking a mutation handler or reserving its path', async () => {
        const controller = new AbortController();
        const reason = Object.assign(new Error('cancelled'), { code: 'ENOENT' });
        const run = vi.fn(() => Promise.resolve('unexpected'));

        controller.abort(reason);
        const execution = createCommandExecution({ signal: controller.signal });

        const joined = join(root, 'missing');
        const textFile = readTextFile(joined, execution);

        await expect(textFile).rejects.toBe(reason);
        const replaceExactlyOnceAsyncResult = replaceExactlyOnceAsync('text', 'missing', 'new', { execution });

        await expect(replaceExactlyOnceAsyncResult).rejects.toBe(reason);
        const fileDiffAsync = createFileDiffAsync('note', 'old', 'new', execution);

        await expect(fileDiffAsync).rejects.toBe(reason);
        const withFileMutationResult = withFileMutation('reserved', run, execution);

        await expect(withFileMutationResult).rejects.toBe(reason);
        expect(run).not.toHaveBeenCalled();
        const commandExecution = createCommandExecution();
        const withFileMutationResult2 = await withFileMutation('reserved', () => Promise.resolve('available'), commandExecution);

        expect(withFileMutationResult2).toBe('available');
    });

    it('releases reservations after cancellation of a running handler', async () => {
        const controller = new AbortController();
        const reason = new Error('cancel active mutation');
        let started = () => {};
        const ready = new Promise<void>((resolve) => {
            started = resolve;
        });
        const execution = createCommandExecution({ signal: controller.signal });
        const running = withFileMutation('active', async () => {
            started();
            await new Promise<void>((resolve) => execution.signal.addEventListener('abort', () => resolve(), { once: true }));
            execution.throwIfAborted();
        }, execution);
        const observed = running.catch((error: unknown) => error);

        try {
            await ready;
            controller.abort(reason);
            expect(await observed).toBe(reason);
            const commandExecution = createCommandExecution();
            const withFileMutationResult = await withFileMutation('active', () => Promise.resolve('released'), commandExecution);

            expect(withFileMutationResult).toBe('released');
        } finally {
            controller.abort(reason);
            await observed;
        }
    });
});
