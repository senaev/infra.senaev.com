import {
    mkdir, readFile, writeFile,
} from 'node:fs/promises';

import {
    describe, expect, it, vi,
} from 'vitest';

import { createCommandExecution } from '../commands/CommandExecution';

import { MAX_TEXT_FILE_BYTES } from './readTextFile';
import { updateTextFileExclusively } from './updateTextFileExclusively';

const PATH = '/update-text-file/note.md';

async function fileWith(content: string | Uint8Array): Promise<void> {
    await mkdir('/update-text-file', { recursive: true });
    await writeFile(PATH, content);
}

const readText = (path: string) => readFile(path, 'utf8');

describe('updateTextFileExclusively', () => {
    it('passes the content to the update, writes its result and reports the change', async () => {
        await fileWith('old\n');
        const published = vi.fn();
        const execution = createCommandExecution();

        const result = await updateTextFileExclusively({
            absolutePath: PATH,
            update: (content) => `${content}new\n`,
            published,
            execution,
        });
        const content = await readText(PATH);

        expect(result).toEqual({
            before: 'old\n',
            after: 'old\nnew\n',
            changed: true,
        });
        expect(content).toBe('old\nnew\n');
        expect(published).toHaveBeenCalledOnce();
    });

    it('writes nothing when the update keeps the content or throws', async () => {
        await fileWith('same\n');
        const published = vi.fn();
        const execution = createCommandExecution();

        const result = await updateTextFileExclusively({
            absolutePath: PATH,
            update: (content) => content,
            published,
            execution,
        });
        const failed = updateTextFileExclusively({
            absolutePath: PATH,
            update: () => {
                throw new Error('invalid edit');
            },
            published,
            execution,
        });

        await expect(failed).rejects.toThrow('invalid edit');
        expect(result.changed).toBe(false);
        expect(published).not.toHaveBeenCalled();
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
            published: () => {},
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
            'x'.repeat(MAX_TEXT_FILE_BYTES + 1),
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
        const published = vi.fn();
        const execution = createCommandExecution();

        const updated = updateTextFileExclusively({
            absolutePath: PATH,
            update: () => after,
            published,
            execution,
        });

        await expect(updated).rejects.toMatchObject({ code });
        const content = await readText(PATH);

        expect(content).toBe('old\n');
        expect(published).not.toHaveBeenCalled();
    });

    it('writes nothing and fails with conflict when another process changes the file while the update runs', async () => {
        await fileWith('old\n');
        const published = vi.fn();
        const execution = createCommandExecution();

        const updated = updateTextFileExclusively({
            absolutePath: PATH,
            update: async (content) => {
                await writeFile(PATH, 'saved by Obsidian\n');

                return `${content}new\n`;
            },
            published,
            execution,
        });

        await expect(updated).rejects.toMatchObject({ code: 'conflict' });
        const content = await readText(PATH);

        expect(content).toBe('saved by Obsidian\n');
        expect(published).not.toHaveBeenCalled();
    });

    it('fails with conflict when the file holds other content right after the write', async () => {
        await fileWith('old\n');
        const execution = createCommandExecution();

        const updated = updateTextFileExclusively({
            absolutePath: PATH,
            update: () => 'new\n',
            // Runs right after the rename: another writer replaces the file at once.
            published: () => {
                void writeFile(PATH, 'changed by another writer\n');
            },
            execution,
        });

        await expect(updated).rejects.toMatchObject({ code: 'conflict' });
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
            published: () => {},
            execution,
        });

        await ready;
        const second = updateTextFileExclusively({
            absolutePath: PATH,
            update: () => 'second\n',
            published: () => {},
            execution,
        });

        await expect(second).rejects.toMatchObject({ code: 'conflict' });
        release();
        await first;
        const content = await readText(PATH);

        expect(content).toBe('first\n');
    });
});
