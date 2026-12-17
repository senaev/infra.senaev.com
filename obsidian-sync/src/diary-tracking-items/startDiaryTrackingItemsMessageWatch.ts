import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { dailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { todayDateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { REMINDERS_TIME_ZONE } from 'senaev-utils/src/obsidianVaultTools/vaultToolLimits';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import { readStatusResponse } from 'senaev-utils/src/utils/http/readStatusResponse/readStatusResponse';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';

import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import { readDiaryTrackingItemsMessageIdOfDay } from './diaryTrackingItems';
import { type DiaryTrackingItemsMessageWatch, watchDiaryTrackingItemsMessages } from './watchDiaryTrackingItemsMessages';

/** How often the watched daily notes are checked: a stat of one or two files. */
const POLL_INTERVAL_MS = 5_000;

/** Watches the daily notes with a diary tracking items message and reports their changes to cluster-helper. */
export function startDiaryTrackingItemsMessageWatch({ config, clusterHelper }: {
    config: VaultToolsConfig;
    clusterHelper: Pick<MtlsClient, 'fetch'>;
}): DiaryTrackingItemsMessageWatch {
    return watchDiaryTrackingItemsMessages({
        today: () => todayDateString(REMINDERS_TIME_ZONE),
        hasMessage: async (date) => {
            const execution = createCommandExecution();
            const messageId = await readDiaryTrackingItemsMessageIdOfDay(config, date, execution);

            return messageId !== null;
        },
        readModifiedAt: async (date) => {
            try {
                const path = dailyNotePath(date);
                const absolutePath = join(config.root, path);
                const stats = await stat(absolutePath);

                return stats.mtimeMs;
            } catch (error) {
                if (isNotFoundError(error)) {
                    return undefined;
                }

                throw error;
            }
        },
        notifyChanged: async (date) => {
            const response = await clusterHelper.fetch('/diary-tracking-items/changed', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ date }),
            });

            await readStatusResponse(response);
        },
        intervalMs: POLL_INTERVAL_MS,
    });
}
