import { readFile } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { OperationManager } from 'senaev-utils/src/operations/OperationManager';
import { withCommandExecution } from 'senaev-utils/src/commands/testing/withCommandExecution';
import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { readVaultNotes } from './access/readVaultNotes';
import { createTestVault, type TestVault } from './createTestVault';
import { moveTool } from './tools/moveTool';

const hooks = vi.hoisted(() => {
    return {
        afterPublish: undefined as (() => void) | undefined,
        afterRead: undefined as (() => void) | undefined,
    };
});

vi.mock('senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite', async (original) => {
    const actual = await original<typeof import('senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite')>();

    return {
        ...actual,
        createFileExclusively: async (...args: Parameters<typeof actual.createFileExclusively>) => {
            await actual.createFileExclusively(...args);
            hooks.afterPublish?.();
        },
    };
});

vi.mock('node:fs/promises', async (original) => {
    const actual = await original<typeof import('node:fs/promises')>();

    return {
        ...actual,
        readFile: vi.fn(async (...args: Parameters<typeof actual.readFile>) => {
            const result = await actual.readFile(...args);

            hooks.afterRead?.();

            return result;
        }),
    };
});

let vault: TestVault;

afterEach(async () => {
    hooks.afterPublish = undefined;
    hooks.afterRead = undefined;
    vi.clearAllMocks();
    await vault?.remove();
});

describe('vault cooperative cleanup', { timeout: 30000 }, () => {
    it('stops a real whole-vault read after cancellation without swallowing it as a path error', async () => {
        vault = await createTestVault({
            'A.md': 'one',
            'B.md': 'two',
        });
        const controller = new AbortController();

        hooks.afterRead = () => {
            return setImmediate(() => {
                return controller.abort(new Error('cancelled'));
            });
        };

        const withCommandExecutionResult = withCommandExecution({
            signal: controller.signal,
            changedPaths: new Set(),
            log: () => {},
        }, (execution) => {
            return readVaultNotes(vault.config, execution);
        });

        await expect(withCommandExecutionResult).rejects.toThrow('cancelled');
        expect(readFile).toHaveBeenCalledTimes(1);
    });

    it('preserves a source edited by an external writer after the target was published', async () => {
        vault = await createTestVault({ 'Source.md': 'original' });
        hooks.afterPublish = () => {
            const sourcePath = vault.path('Source.md');

            return writeFileSync(sourcePath, 'external edit');
        };

        const moveResult = moveTool(vault.config, {
            path: 'Source.md',
            newPath: 'Target.md',
        });

        await expect(moveResult).rejects.toMatchObject({ code: 'conflict' });
        const sourcePath = vault.path('Source.md');
        const sourceContents = await readFile(sourcePath, 'utf8');

        expect(sourceContents).toBe('external edit');
        const targetPath = vault.path('Target.md');
        const targetContents = await readFile(targetPath, 'utf8');

        expect(targetContents).toBe('original');
    });

    it('preserves a backlink edited externally after target publication and reports the partial move', async () => {
        vault = await createTestVault({
            'Source.md': 'original',
            'Backlink.md': '[[Source]]',
        });
        const changedPaths = new Set<string>();

        hooks.afterPublish = () => {
            const backlinkPath = vault.path('Backlink.md');

            return writeFileSync(backlinkPath, '[[Source]]\nexternal edit');
        };

        const withCommandExecutionResult = withCommandExecution({
            signal: new AbortController().signal,
            changedPaths,
            log: () => {},
        }, (execution: CommandExecution) => {
            return moveTool(vault.config, {
                path: 'Source.md',
                newPath: 'Target.md',
            }, execution);
        });

        await expect(withCommandExecutionResult).rejects.toMatchObject({ code: 'conflict' });
        const backlinkPath = vault.path('Backlink.md');
        const backlinkContents = await readFile(backlinkPath, 'utf8');

        expect(backlinkContents).toBe('[[Source]]\nexternal edit');
        const sourcePath = vault.path('Source.md');
        const sourceContents = await readFile(sourcePath, 'utf8');

        expect(sourceContents).toBe('original');
        const targetPath = vault.path('Target.md');
        const targetContents = await readFile(targetPath, 'utf8');

        expect(targetContents).toBe('original');
        expect([...changedPaths]).toEqual(['Target.md']);
    });

    it('reports an atomically published move target after cancellation and preserves the source and backlinks', async () => {
        vault = await createTestVault({
            'Source.md': 'original',
            'Backlink.md': '[[Source]]',
        });
        const controller = new AbortController();
        const changedPaths = new Set<string>();

        hooks.afterPublish = () => {
            return controller.abort(new Error('cancelled after publication'));
        };

        const withCommandExecutionResult = withCommandExecution({
            signal: controller.signal,
            changedPaths,
            log: () => {},
        }, (execution: CommandExecution) => {
            return moveTool(vault.config, {
                path: 'Source.md',
                newPath: 'Target.md',
            }, execution);
        });

        await expect(withCommandExecutionResult).rejects.toThrow('cancelled after publication');
        expect([...changedPaths]).toEqual(['Target.md']);
        const sourcePath = vault.path('Source.md');
        const sourceContents = await readFile(sourcePath, 'utf8');

        expect(sourceContents).toBe('original');
        const targetPath = vault.path('Target.md');
        const targetContents = await readFile(targetPath, 'utf8');

        expect(targetContents).toBe('original');
        const backlinkPath = vault.path('Backlink.md');
        const backlinkContents = await readFile(backlinkPath, 'utf8');

        expect(backlinkContents).toBe('[[Source]]');
        hooks.afterPublish = undefined;
        const manager = new OperationManager('obsidian');

        try {
            const result = await manager.launch({
                tool: 'move',
                args: {},
                run: (execution: CommandExecution) => {
                    return moveTool(vault.config, {
                        path: 'Source.md',
                        newPath: 'Other.md',
                    }, execution);
                },
            });

            expect(result.operation).toMatchObject({ state: 'completed' });
        } finally {
            await manager.close();
        }
    });
});
