import { readFile, writeFile } from 'node:fs/promises';

import {
    afterEach, describe, expect, it,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';
import { REMINDERS_FILE_PATH } from '../vaultPaths';

import { prependReminderLine } from './prependReminderLine';

let vault: TestVault;

function readReminders(): Promise<string> {
    const absolutePath = vault.path(REMINDERS_FILE_PATH);

    return readFile(absolutePath, 'utf8');
}

afterEach(() => vault.remove());

describe('prependReminderLine', () => {
    it('creates the missing file with its folders', async () => {
        vault = await createTestVault({});

        await prependReminderLine(vault.config.files, '- [ ] New');
        const reminders = await readReminders();

        expect(reminders).toBe('- [ ] New\n');
    });

    it('puts the line above the earlier reminders, with a blank line between', async () => {
        vault = await createTestVault({ [REMINDERS_FILE_PATH]: '- [ ] Old\n' });

        await prependReminderLine(vault.config.files, '- [ ] New');
        const reminders = await readReminders();

        expect(reminders).toBe('- [ ] New\n\n- [ ] Old\n');
    });

    it('keeps an edit made after the file was read', async () => {
        vault = await createTestVault({ [REMINDERS_FILE_PATH]: '- [ ] Old\n' });
        const { files } = vault.config;
        const absolutePath = vault.path(REMINDERS_FILE_PATH);

        const result = prependReminderLine({
            readText: async (options) => {
                const content = await files.readText(options);

                await writeFile(absolutePath, '- [x] Old\n');

                return content;
            },
            write: (options) => files.write(options),
        }, '- [ ] New');

        await expect(result).rejects.toMatchObject({ code: 'conflict' });
        const reminders = await readReminders();

        expect(reminders).toBe('- [x] Old\n');
    });
});
