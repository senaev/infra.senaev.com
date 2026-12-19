import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { Integer } from 'senaev-utils/src/types/Number/Integer';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import { readTextFile } from 'senaev-utils/src/files/readTextFile';
import { updateTextFileExclusively } from 'senaev-utils/src/files/updateTextFileExclusively';
import { dailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import {
    DIARY_TRACKING_ITEMS_MESSAGE_PROPERTY, type DiaryTrackingItemState, type DiaryTrackingItemsState, readDiaryTrackingItemsMessageId,
} from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage';
import { readDiaryTrackingValue } from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';
import { stripFrontmatter } from 'senaev-utils/src/obsidianNotes/stripFrontmatter';
import { isNumber } from 'senaev-utils/src/types/Number/Number';
import { hasOwnProperty } from 'senaev-utils/src/utils/Object/hasOwnProperty/hasOwnProperty';

import { parseNoteFrontmatter } from '../markdown/parseNoteFrontmatter';
import { MAX_FILE_BYTES } from '../vault-tools/access/vaultFiles';
import { readDailyContentSource, readTrackingItems } from '../vault-tools/diaryTracking/dailyContentSource';
import { findExistingNote } from '../vault-tools/diaryTracking/findExistingNote';
import { setFrontmatterProperties } from '../vault-tools/markdown/frontmatter';
import { diaryTrackingSetCommand } from '../vault-tools/tools/diaryTrackingSetCommand';
import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

/** The frontmatter of the daily note of `date`, or `undefined` when there is no daily note. */
async function readDailyNoteFrontmatter({
    config, date, execution,
}: {
    config: VaultToolsConfig;
    date: DateString;
    execution: CommandExecution;
}) {
    const path = dailyNotePath(date);
    const absolutePath = await findExistingNote(config, path, execution);

    if (absolutePath === undefined) {
        return undefined;
    }

    const content = await readTextFile({
        path: absolutePath,
        execution,
        maxBytes: MAX_FILE_BYTES,
    });

    return parseNoteFrontmatter(content) ?? {};
}

/** The scores that the daily note of `date` has, with their values, and the id of its message. */
export async function readDiaryTrackingItemsState({
    config, date, execution,
}: {
    config: VaultToolsConfig;
    date: DateString;
    execution: CommandExecution;
}): Promise<DiaryTrackingItemsState> {
    const frontmatter = await readDailyNoteFrontmatter({
        config,
        date,
        execution,
    });

    if (frontmatter === undefined) {
        return {
            date,
            messageId: null,
            items: [],
        };
    }

    const source = await readDailyContentSource(config, execution);
    const items = readTrackingItems(source);
    const scores: DiaryTrackingItemState[] = [];

    for (const item of items) {
        if (item.kind !== 'score') {
            continue;
        }

        const value = readDiaryTrackingValue(item, frontmatter);

        // `undefined`: the score was not expected that day.
        if (value !== undefined) {
            scores.push({
                id: item.id,
                name: item.name,
                value: isNumber(value) ? value : null,
            });
        }
    }

    return {
        date,
        messageId: readDiaryTrackingItemsMessageId(frontmatter),
        items: scores,
    };
}

/** The defining note's explanation for a score on the day's diary. */
export async function readDiaryTrackingItemExplanation({
    config, date, id, execution,
}: {
    config: VaultToolsConfig;
    date: DateString;
    id: string;
    execution: CommandExecution;
}): Promise<string | undefined> {
    const frontmatter = await readDailyNoteFrontmatter({
        config,
        date,
        execution,
    });

    if (frontmatter === undefined || !hasOwnProperty(frontmatter, id)) {
        return undefined;
    }

    const source = await readDailyContentSource(config, execution);
    const score = readTrackingItems(source).find((item) => item.kind === 'score' && item.id === id);

    if (score === undefined) {
        return undefined;
    }

    const path = await findExistingNote(config, score.notePath, execution);

    if (path === undefined) {
        return undefined;
    }

    const content = await readTextFile({
        path,
        execution,
        maxBytes: MAX_FILE_BYTES,
    });
    const normalizedContent = content.replaceAll('\r\n', '\n');
    const { body } = stripFrontmatter(normalizedContent);

    return body.trim() || undefined;
}

/** The id of the message of `date`, or `null` when there is none or no daily note. */
export async function readDiaryTrackingItemsMessageIdOfDay({
    config, date, execution,
}: {
    config: VaultToolsConfig;
    date: DateString;
    execution: CommandExecution;
}): Promise<PositiveInteger | null> {
    const frontmatter = await readDailyNoteFrontmatter({
        config,
        date,
        execution,
    });

    return readDiaryTrackingItemsMessageId(frontmatter);
}

/** Sets a score of the daily note of `date`. Only a score that the daily note has can be set. */
export async function setDiaryTrackingItem({
    config, date, id, value, execution,
}: {
    config: VaultToolsConfig;
    date: DateString;
    id: string;
    value: Integer;
    execution: CommandExecution;
}): Promise<void> {
    const state = await readDiaryTrackingItemsState({
        config,
        date,
        execution,
    });

    if (!state.items.some((score) => score.id === id)) {
        throw invalidArguments(`"${id}" is not a diary tracking item of ${date}`);
    }

    await diaryTrackingSetCommand(config, {
        values: [
            {
                date,
                id,
                value,
            },
        ],
    }, execution);
}

/** Keeps `messageId` in the daily note of `date`, for good: the message of a day is sent once. */
export async function setDiaryTrackingItemsMessageId({
    config, date, messageId, execution,
}: {
    config: VaultToolsConfig;
    date: DateString;
    messageId: PositiveInteger;
    execution: CommandExecution;
}): Promise<void> {
    const path = dailyNotePath(date);
    const absolutePath = await findExistingNote(config, path, execution);

    if (absolutePath === undefined) {
        throw new CommandError('not_found', `There is no daily note for ${date}`);
    }

    await updateTextFileExclusively({
        absolutePath,
        update: (content) => setFrontmatterProperties(content, { [DIARY_TRACKING_ITEMS_MESSAGE_PROPERTY]: messageId }),
        execution,
    });
}
