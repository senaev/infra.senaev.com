import {
    mkdir, readFile, writeFile,
} from 'node:fs/promises';

import {
    describe, expect, it, vi,
} from 'vitest';

import { createCommandExecution } from '../commands/CommandExecution';

import { MAX_EDITABLE_TEXT_FILE_BYTES } from './readTextFile';
import { updateTextFileExclusively } from './updateTextFileExclusively';

const PATH = '/update-text-file/note.md';

async function fileWith(content: string | Uint8Array): Promise<void> {
    await mkdir('/update-text-file', { recursive: true });
    await writeFile(PATH, content);
}

const readText = (path: string) => readFile(path, 'utf8');

/** An execution that records the paths it reports, and runs `onChanged` for each. */
function recordingExecution(onChanged: () => void) {
    const changedPaths: string[] = [];
    const execution = createCommandExecution({
        updateChangedFilesList: (path) => {
            changedPaths.push(path);
            onChanged();
        },
    });

    return {
        execution,
        changedPaths,
    };
}

describe('updateTextFileExclusively', () => {
    it('passes the content to the update, writes its result and reports the change', async () => {
        await fileWith('old\n');
        const { execution, changedPaths } = recordingExecution(() => {});

        const result = await updateTextFileExclusively({
            absolutePath: PATH,
            update: (content) => `${content}new\n`,
            execution,
        });
        const content = await readText(PATH);

        expect(result).toEqual({
            before: 'old\n',
            after: 'old\nnew\n',
        });
        expect(content).toBe('old\nnew\n');
        expect(changedPaths).toEqual([PATH]);
    });

    it('writes nothing when the update keeps the content or throws', async () => {
        await fileWith('same\n');
        const { execution, changedPaths } = recordingExecution(() => {});

        const result = await updateTextFileExclusively({
            absolutePath: PATH,
            update: (content) => content,
            execution,
        });
        const failed = updateTextFileExclusively({
            absolutePath: PATH,
            update: () => {
                throw new Error('invalid edit');
            },
            execution,
        });

        await expect(failed).rejects.toThrow('invalid edit');
        expect(result).toEqual({
            before: 'same\n',
            after: 'same\n',
        });
        expect(changedPaths).toEqual([]);
    });

    it.each([
        [
            'not valid UTF-8',
            Uint8Array.from([
                0x61,
                0xff,
                0x0a,
            ]),
            'invalid_text_encoding',
        ],
        [
            'binary',
            Uint8Array.from([
                0x61,
                0x00,
                0x62,
            ]),
            'binary_file',
        ],
    ])('refuses a file that is %s and leaves it as it is', async (_name, bytes, code) => {
        await fileWith(bytes);
        const update = vi.fn((content: string) => `${content}new\n`);
        const execution = createCommandExecution();

        const updated = updateTextFileExclusively({
            absolutePath: PATH,
            update,
            execution,
        });

        await expect(updated).rejects.toMatchObject({ code });
        const content = await readFile(PATH);

        expect(update).not.toHaveBeenCalled();
        expect(new Uint8Array(content)).toEqual(bytes);
    });

    it.each([
        [
            'over the size limit',
            'x'.repeat(MAX_EDITABLE_TEXT_FILE_BYTES + 1),
            'file_too_large',
        ],
        [
            'with a NUL character',
            'old\n\u0000',
            'binary_file',
        ],
        [
            'with a lone surrogate',
            'old\n\uD800',
            'invalid_text_encoding',
        ],
    ])('refuses new content %s and leaves the file as it is', async (_name, after, code) => {
        await fileWith('old\n');
        const { execution, changedPaths } = recordingExecution(() => {});

        const updated = updateTextFileExclusively({
            absolutePath: PATH,
            update: () => after,
            execution,
        });

        await expect(updated).rejects.toMatchObject({ code });
        const content = await readText(PATH);

        expect(content).toBe('old\n');
        expect(changedPaths).toEqual([]);
    });

    it('writes nothing and fails with conflict when another process changes the file while the update runs', async () => {
        await fileWith('old\n');
        const { execution, changedPaths } = recordingExecution(() => {});

        const updated = updateTextFileExclusively({
            absolutePath: PATH,
            update: async (content) => {
                await writeFile(PATH, 'saved by Obsidian\n');

                return `${content}new\n`;
            },
            execution,
        });

        await expect(updated).rejects.toMatchObject({ code: 'conflict' });
        const content = await readText(PATH);

        expect(content).toBe('saved by Obsidian\n');
        expect(changedPaths).toEqual([]);
    });

    it('fails with conflict when the file holds other content right after the write', async () => {
        await fileWith('old\n');
        // The path is reported right after the rename: another writer replaces the file at once.
        const { execution, changedPaths } = recordingExecution(() => {
            void writeFile(PATH, 'changed by another writer\n');
        });

        const updated = updateTextFileExclusively({
            absolutePath: PATH,
            update: () => 'new\n',
            execution,
        });

        await expect(updated).rejects.toMatchObject({ code: 'conflict' });
        // The file was changed, so the operation still reports it.
        expect(changedPaths).toEqual([PATH]);
    });

    it('is the only write to the file in this process while it runs', async () => {
        await fileWith('old\n');
        const execution = createCommandExecution();
        let release = () => {};
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        let started = () => {};
        const ready = new Promise<void>((resolve) => {
            started = resolve;
        });

        const first = updateTextFileExclusively({
            absolutePath: PATH,
            update: async () => {
                started();
                await gate;

                return 'first\n';
            },
            execution,
        });

        await ready;
        // Another command, so another execution: the same execution may write a path it holds.
        const second = updateTextFileExclusively({
            absolutePath: PATH,
            update: () => 'second\n',
            execution: createCommandExecution(),
        });

        await expect(second).rejects.toMatchObject({ code: 'conflict' });
        release();
        await first;
        const content = await readText(PATH);

        expect(content).toBe('first\n');
    });
});
