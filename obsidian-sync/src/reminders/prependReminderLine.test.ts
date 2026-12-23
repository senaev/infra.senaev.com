import { readFile, writeFile } from 'node:fs/promises';

import { DEFAULT_REMINDERS_NOTE_NAME } from 'senaev-utils/src/obsidianVaultTools/vaultToolLimits';
import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { prependReminderLine } from './prependReminderLine';

const PATH = `some folder/${DEFAULT_REMINDERS_NOTE_NAME}.md`;

let vault: TestVault;

function readReminders(): Promise<string> {
    const absolutePath = vault.path(PATH);

    return readFile(absolutePath, 'utf8');
}

afterEach(() => vault.remove());

describe('prependReminderLine', () => {
    it('puts the line above the earlier reminders, with a blank line between', async () => {
        vault = await createTestVault({ [PATH]: '- [ ] Old\n' });

        await prependReminderLine(vault.config, '- [ ] New');
        const reminders = await readReminders();

        expect(reminders).toBe('- [ ] New\n\n- [ ] Old\n');
    });

    it('keeps an edit made after the note was read', async () => {
        vault = await createTestVault({ [PATH]: '- [ ] Old\n' });
        const { files } = vault.config;
        const absolutePath = vault.path(PATH);

        vi.spyOn(files, 'readText').mockImplementationOnce(async () => {
            await writeFile(absolutePath, '- [x] Old\n');

            return '- [ ] Old\n';
        });

        const result = prependReminderLine(vault.config, '- [ ] New');

        await expect(result).rejects.toMatchObject({ code: 'conflict' });
        const reminders = await readReminders();

        expect(reminders).toBe('- [x] Old\n');
    });
});
