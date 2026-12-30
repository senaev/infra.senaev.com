import { withCommandExecution } from 'senaev-utils/src/commands/test-utils/withCommandExecution.test-util';
import { fromEntries } from 'senaev-utils/src/utils/Object/fromEntries/fromEntries';
import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from '../createTestVault.test-util';

import { readNotes } from './readNotes';

let vault: TestVault;

afterEach(async () => {
    vi.restoreAllMocks();
    await vault.remove();
});

function executionOptions() {
    return {
        signal: new AbortController().signal,
        changedPaths: new Set<string>(),
        log: () => {},
    };
}

describe('readNotes', () => {
    it('keeps the order of the paths and reports a note that cannot be read', async () => {
        vault = await createTestVault({
            'a.md': 'one',
            'c.md': 'three',
        });
        const options = executionOptions();
        const result = await withCommandExecution(options, (execution) => readNotes({
            config: vault.config,
            paths: [
                'c.md',
                'missing.md',
                'a.md',
            ],
            processNote: (path, content) => `${path}: ${content}`,
            execution,
        }));

        expect(result).toEqual({
            results: [
                'c.md: three',
                'a.md: one',
            ],
            errors: [
                {
                    path: 'missing.md',
                    message: 'File does not exist',
                },
            ],
        });
    });

    it('processes notes while others are still unread, so it never holds the text of all of them', async () => {
        // More notes than are read at once.
        const notes = Array.from({ length: 100 }, (_, index): [string, string] => [
            `${index}.md`,
            'text',
        ]);
        const files = fromEntries(notes);

        vault = await createTestVault(files);
        const readText = vi.spyOn(vault.config.files, 'readText');
        const readsStartedBeforeProcessing: number[] = [];
        const options = executionOptions();

        await withCommandExecution(options, (execution) => readNotes({
            config: vault.config,
            paths: notes.map(([path]) => path),
            processNote: () => {
                readsStartedBeforeProcessing.push(readText.mock.calls.length);
            },
            execution,
        }));

        expect(readsStartedBeforeProcessing).toHaveLength(100);
        expect(readsStartedBeforeProcessing[0]).toBeLessThan(100);
    });

    it('does not report an error of processNote as an unreadable note', async () => {
        vault = await createTestVault({ 'a.md': 'one' });
        const options = executionOptions();
        const reading = withCommandExecution(options, (execution) => readNotes({
            config: vault.config,
            paths: ['a.md'],
            processNote: () => {
                throw new Error('processing failed');
            },
            execution,
        }));

        await expect(reading).rejects.toThrow('processing failed');
    });
});
