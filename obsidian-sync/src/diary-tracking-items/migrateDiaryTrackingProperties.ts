import { type CommandExecution, createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import { assertWritableText } from 'senaev-utils/src/files/readTextFile';
import { isDiaryName } from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import { diaryTrackingItemsMessageProperty } from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage';
import {
    DIARY_TRACKING_DEFAULT_PERSON, diaryTrackingValueProperty,
} from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingSettings';
import { wrapError } from 'senaev-utils/src/utils/Error/wrapError';
import { getObjectKeys } from 'senaev-utils/src/utils/Object/getObjectKeys/getObjectKeys';

import { logger } from '../logger';
import type { VaultFileManager } from '../vault-store/VaultFileManager';
import type { VaultStore } from '../vault-store/VaultStore';
import { readFrontmatters } from '../vault-store/readFrontmatters';
import { listVisibleNotes } from '../vault-tools/access/walkVault';
import { readDailyNote } from '../vault-tools/diaryTracking/readDailyNote';
import { renameFrontmatterProperties } from '../vault-tools/markdown/frontmatter';
import { createVaultToolsConfig } from '../vault-tools/vaultToolsConfig';

/*
 * A one-off migration of the daily notes to the property names with a person: `diary_check-cold_shower`
 * becomes `diary_check-senaev-cold_shower`, and `telegram_diary_tracking_items_message` becomes
 * `telegram_diary_tracking_items_message-senaev`. It runs at each start and writes only the notes that
 * still have an old name, so a note that a device with an older plugin wrote is renamed at the next
 * start. It is removed when every device has the new plugin.
 */

const OLD_MESSAGE_PROPERTY = 'telegram_diary_tracking_items_message';
const OLD_VALUE_PROPERTY = /^(diary_check|diary_score)-(.+)$/;

/** The new name of an old property of a daily note, or `undefined` for any other property. */
export function newDiaryTrackingPropertyName(key: string): string | undefined {
    if (key === OLD_MESSAGE_PROPERTY) {
        return diaryTrackingItemsMessageProperty(DIARY_TRACKING_DEFAULT_PERSON);
    }

    const [
        ,
        kind,
        name,
    ] = OLD_VALUE_PROPERTY.exec(key) ?? [];

    // A new name has a `-` in the middle part too, which no name of an item has.
    if (kind === undefined || !isDiaryName(name)) {
        return undefined;
    }

    return diaryTrackingValueProperty({
        kind,
        person: DIARY_TRACKING_DEFAULT_PERSON,
        name,
    });
}

/** Renames the old properties in every daily note; a note that fails is logged and left for the next start. */
export async function migrateDiaryTrackingProperties({ files, execution }: {
    files: VaultFileManager;
    execution: CommandExecution;
}): Promise<{ migrated: number; failed: number }> {
    const config = createVaultToolsConfig(files);
    const paths = await listVisibleNotes({
        config,
        folder: config.diaryFolder,
        execution,
    });
    const notes = await readFrontmatters({
        files,
        paths,
        execution,
    });
    const oldNotes = notes.filter(({ frontmatter }) => getObjectKeys(frontmatter).some((key) => newDiaryTrackingPropertyName(key) !== undefined));
    let migrated = 0;
    let failed = 0;

    for (const { path } of oldNotes) {
        try {
            const before = await readDailyNote({
                config,
                path,
                execution,
            });

            if (before === undefined) {
                continue;
            }

            const after = renameFrontmatterProperties(before, newDiaryTrackingPropertyName);

            assertWritableText(after);
            await files.write({
                writes: [
                    {
                        operation: 'replace',
                        path,
                        content: Buffer.from(after),
                        expectedHash: hashContent(before),
                    },
                ],
                execution,
            });
            migrated++;
        } catch (error) {
            execution.throwIfAborted();
            failed++;
            logger.warn({
                err: wrapError(error),
                path,
            }, '⚠️ Could not rename the diary tracking properties of a daily note');
        }
    }

    return {
        migrated,
        failed,
    };
}

/** Starts the migration in the background and logs its result. */
export function startDiaryTrackingPropertiesMigration(store: Pick<VaultStore, 'createFileManagerForSource'>): void {
    void migrateDiaryTrackingProperties({
        files: store.createFileManagerForSource('diary'),
        execution: createCommandExecution(),
    }).then(
        (result) => logger.info(result, '✅ Diary tracking properties of the daily notes renamed'),
        (error: unknown) => logger.error({ err: wrapError(error) }, '❌ Failed to rename the diary tracking properties of the daily notes')
    );
}
