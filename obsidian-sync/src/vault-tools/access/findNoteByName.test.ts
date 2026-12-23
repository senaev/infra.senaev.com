import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import {
    afterEach, describe, expect, it,
} from 'vitest';

import { createTestVault, type TestVault } from '../createTestVault.test-util';

import { findNoteByName } from './findNoteByName';

let vault: TestVault;

afterEach(() => vault.remove());

async function findMyLog(files: Record<string, string>): Promise<string> {
    vault = await createTestVault(files);

    return await findNoteByName({
        config: vault.config,
        name: 'My log',
        execution: createCommandExecution(),
    });
}

describe('findNoteByName', () => {
    it('finds the note in any folder, by its whole name', async () => {
        const path = await findMyLog({
            'work/logs/My log.md': '',
            'My log 2.md': '',
            'My log.png': '',
        });

        expect(path).toBe('work/logs/My log.md');
    });

    it('ignores a deleted copy in the trash', async () => {
        const path = await findMyLog({
            '.trash/My log.md': '',
            'My log.md': '',
        });

        expect(path).toBe('My log.md');
    });

    it('fails when there is no such note', async () => {
        const result = findMyLog({ 'Other.md': '' });

        await expect(result).rejects.toMatchObject({ code: 'not_found' });
    });

    it('fails when several notes have the name, instead of guessing', async () => {
        const result = findMyLog({
            'a/My log.md': '',
            'b/My log.md': '',
        });

        await expect(result).rejects.toMatchObject({ code: 'ambiguous' });
    });
});
