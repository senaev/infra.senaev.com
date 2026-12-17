import {
    mkdir, readFile, writeFile,
} from 'node:fs/promises';

import {
    describe, expect, it, vi,
} from 'vitest';

import { createCommandExecution } from '../commands/CommandExecution';

import { updateTextFileExclusively } from './updateTextFileExclusively';

const PATH = '/update-text-file/note.md';

async function fileWith(content: string): Promise<void> {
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
            read: readText,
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
            read: readText,
            update: (content) => content,
            published,
            execution,
        });
        const failed = updateTextFileExclusively({
            absolutePath: PATH,
            read: readText,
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

    it('writes nothing and fails with conflict when another process changes the file while the update runs', async () => {
        await fileWith('old\n');
        const published = vi.fn();
        const execution = createCommandExecution();

        const updated = updateTextFileExclusively({
            absolutePath: PATH,
            read: readText,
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
        let reads = 0;
        // The third read comes after the write: another writer replaced the file meanwhile.
        const read = async (path: string) => {
            reads += 1;

            return reads < 3 ? await readText(path) : 'changed by another writer\n';
        };

        const updated = updateTextFileExclusively({
            absolutePath: PATH,
            read,
            update: () => 'new\n',
            published: () => {},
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
            read: readText,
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
            read: readText,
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
