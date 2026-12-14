import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { dailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { todayIsoDay } from 'senaev-utils/src/obsidianReminders/isoDay';
import { REMINDERS_TIME_ZONE } from 'senaev-utils/src/obsidianVaultTools/vaultToolLimits';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import { readStatusResponse } from 'senaev-utils/src/utils/http/readStatusResponse/readStatusResponse';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';

import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import { readDiaryScoresMessageIdOfDay } from './diaryScores';
import { type DiaryScoresMessageWatch, watchDiaryScoresMessages } from './watchDiaryScoresMessages';

/** How often the watched daily notes are checked: a stat of one or two files. */
const POLL_INTERVAL_MS = 5_000;

/** Watches the daily notes with an open diary scores message and reports their changes to cluster-helper. */
export function startDiaryScoresMessageWatch({ config, clusterHelper }: {
    config: VaultToolsConfig;
    clusterHelper: Pick<MtlsClient, 'fetch'>;
}): DiaryScoresMessageWatch {
    return watchDiaryScoresMessages({
        today: () => todayIsoDay(REMINDERS_TIME_ZONE),
        hasOpenMessage: async (date) => {
            const execution = createCommandExecution();
            const messageId = await readDiaryScoresMessageIdOfDay(config, date, execution);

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
            const response = await clusterHelper.fetch('/diary-scores/changed', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ date }),
            });

            await readStatusResponse(response);
        },
        intervalMs: POLL_INTERVAL_MS,
    });
}
