import {
    mkdir, readFile, writeFile,
} from 'node:fs/promises';

import {
    describe, expect, it, vi,
} from 'vitest';

import { createCommandExecution } from '../commands/CommandExecution';

import { updateTextFile } from './updateTextFile';

const PATH = '/update-text-file/note.md';

async function fileWith(content: string): Promise<void> {
    await mkdir('/update-text-file', { recursive: true });
    await writeFile(PATH, content);
}

const readText = (path: string) => readFile(path, 'utf8');

describe('updateTextFile', () => {
    it('passes the content to the update, writes its result and reports the change', async () => {
        await fileWith('old\n');
        const published = vi.fn();
        const execution = createCommandExecution();

        const result = await updateTextFile({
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

        const result = await updateTextFile({
            absolutePath: PATH,
            read: readText,
            update: (content) => content,
            published,
            execution,
        });
        const failed = updateTextFile({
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

    it('fails with conflict when the file holds other content right after the write', async () => {
        await fileWith('old\n');
        const execution = createCommandExecution();
        let reads = 0;
        // The second read comes after the write: another writer replaced the file meanwhile.
        const read = async (path: string) => {
            reads += 1;

            return reads === 1 ? await readText(path) : 'changed by another writer\n';
        };

        const updated = updateTextFile({
            absolutePath: PATH,
            read,
            update: () => 'new\n',
            published: () => {},
            execution,
        });

        await expect(updated).rejects.toMatchObject({ code: 'conflict' });
    });
});
