import { readFile } from 'node:fs/promises';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { withCommandExecution } from 'senaev-utils/src/commands/test-utils/withCommandExecution.test-util';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import {
    afterEach, describe, expect, it,
} from 'vitest';

import { createTestVault, type TestVault } from '../createTestVault.test-util';

import { editTextFile } from './editTextFile';

let vault: TestVault;

afterEach(async () => {
    await vault.remove();
});

async function edit(expectedContent: string, change: (content: string) => string | Promise<string>) {
    const changedPaths = new Set<string>();
    const options = {
        signal: new AbortController().signal,
        changedPaths,
        log: () => {},
    };
    const editing = withCommandExecution(options, (execution) => editTextFile({
        config: vault.config,
        path: 'a.md',
        expectedHash: hashContent(expectedContent),
        edit: change,
        execution,
    }));
    const outcome = await editing.catch((error: unknown) => error);
    const filePath = vault.path('a.md');

    return {
        outcome,
        content: await readFile(filePath, 'utf8'),
        changedPaths: [...changedPaths],
    };
}

describe('editTextFile', () => {
    it('writes the edited text and returns both versions', async () => {
        vault = await createTestVault({ 'a.md': 'one' });

        const result = await edit('one', (content) => `${content} two`);

        expect(result).toEqual({
            outcome: {
                before: 'one',
                after: 'one two',
            },
            content: 'one two',
            changedPaths: ['a.md'],
        });
    });

    it('fails with a conflict when the file has another version', async () => {
        vault = await createTestVault({ 'a.md': 'new' });

        const result = await edit('old', () => 'edited');

        expect(result).toMatchObject({
            outcome: { code: 'conflict' },
            content: 'new',
            changedPaths: [],
        });
    });

    it('keeps a change that is saved while the edit runs', async () => {
        vault = await createTestVault({ 'a.md': 'one' });

        const result = await edit('one', async () => {
            await vault.config.files.write({
                writes: [
                    {
                        operation: 'replace',
                        path: 'a.md',
                        content: Buffer.from('saved meanwhile'),
                        expectedHash: hashContent('one'),
                    },
                ],
                execution: createCommandExecution(),
            });

            return 'edited';
        });

        expect(result).toMatchObject({
            outcome: { code: 'conflict' },
            content: 'saved meanwhile',
            changedPaths: [],
        });
    });

    it('writes nothing when the edit returns the same text', async () => {
        vault = await createTestVault({ 'a.md': 'one' });

        const result = await edit('one', (content) => content);

        expect(result).toMatchObject({
            outcome: {
                before: 'one',
                after: 'one',
            },
            changedPaths: [],
        });
    });
});
