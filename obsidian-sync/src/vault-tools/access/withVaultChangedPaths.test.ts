import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import {
    describe, expect, it,
} from 'vitest';

import { withVaultChangedPaths } from './withVaultChangedPaths';

describe('withVaultChangedPaths', () => {
    it('reports an absolute path inside the vault by its vault path and keeps any other path', () => {
        const changedPaths: string[] = [];
        const execution = createCommandExecution({ changedPath: (path) => changedPaths.push(path) });
        const vaultExecution = withVaultChangedPaths('/vault', execution);

        vaultExecution.changedPath('/vault/periodic/day/2026-12-17.md');
        vaultExecution.changedPath('Notes/Idea.md');
        vaultExecution.changedPath('/elsewhere/file.md');
        vaultExecution.changedPath('/vault');

        expect(changedPaths).toEqual([
            'periodic/day/2026-12-17.md',
            'Notes/Idea.md',
            '/elsewhere/file.md',
            '/vault',
        ]);
    });

    it('keeps the cancellation of the execution it wraps', () => {
        const controller = new AbortController();
        const execution = createCommandExecution({ signal: controller.signal });
        const vaultExecution = withVaultChangedPaths('/vault', execution);

        controller.abort(new Error('cancelled'));

        expect(() => vaultExecution.throwIfAborted()).toThrow('cancelled');
    });
});
