import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { assertWritableText } from 'senaev-utils/src/files/readTextFile';
import {
    dailyNotePath, initializeDailyNote, isBlankDailyNote,
} from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';

import { createOrReplaceFile } from '../vault-store/createOrReplaceFile';
import { readDailyContentSource } from '../vault-tools/diaryTracking/dailyContentSource';
import { readDailyNote } from '../vault-tools/diaryTracking/readDailyNote';
import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

/**
 * Creates the daily note of `date` when it is missing or blank, from the same template as the Obsidian
 * plugin and `obsidian-diary_append`: only the empty tracking items expected that day. Returns whether it
 * wrote the note; a note with any content stays as it is.
 */
export async function createMissingDailyNote({
    config, date, execution,
}: {
    config: VaultToolsConfig;
    date: DateString;
    execution: CommandExecution;
}): Promise<boolean> {
    const path = dailyNotePath(date);
    const existing = await readDailyNote({
        config,
        path,
        execution,
    });

    if (existing !== undefined && !isBlankDailyNote(path, existing)) {
        return false;
    }

    // It reads the whole vault: the template takes the tracking items expected that day.
    const source = await readDailyContentSource(config, execution);
    const content = initializeDailyNote(path, existing ?? '', source);

    assertWritableText(content);
    await config.files.write({
        writes: [
            createOrReplaceFile({
                path,
                existingText: existing,
                newText: content,
            }),
        ],
        execution,
    });

    return true;
}
