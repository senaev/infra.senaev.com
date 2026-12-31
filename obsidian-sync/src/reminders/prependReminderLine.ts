import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import { assertWritableText, MAX_EDITABLE_TEXT_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import { DEFAULT_REMINDERS_NOTE_NAME } from 'senaev-utils/src/obsidianVaultTools/vaultToolLimits';

import { findNoteByName } from '../vault-tools/access/findNoteByName';
import { insertLines } from '../vault-tools/reminders/reminderFileEdits';
import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

/**
 * Puts `line` at the very top of the default reminders note, separated from the rest by a blank line.
 * The note must exist. Fails with `conflict`, and writes nothing, when something else changes the note
 * at the same time.
 */
export async function prependReminderLine(config: VaultToolsConfig, line: string): Promise<void> {
    const execution = createCommandExecution();
    const path = await findNoteByName({
        config,
        name: DEFAULT_REMINDERS_NOTE_NAME,
        execution,
    });
    const existingText = await config.files.readText({
        path,
        maxBytes: MAX_EDITABLE_TEXT_FILE_BYTES,
        execution,
    });
    const { content: newText } = insertLines(existingText, {
        afterLine: 0,
        blankLinesBefore: 0,
        blankLinesAfter: 1,
        lines: [line],
    });

    assertWritableText(newText);

    await config.files.write({
        writes: [
            {
                operation: 'replace',
                path,
                content: Buffer.from(newText),
                expectedHash: hashContent(existingText),
            },
        ],
        execution,
    });
}
