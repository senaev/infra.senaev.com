import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { isBoolean } from 'senaev-utils/src/types/Boolean';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import { assertWritableText } from 'senaev-utils/src/files/readTextFile';
import { dailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { parseDiaryCheckExplanation } from 'senaev-utils/src/obsidianDailyNotes/diaryCheckNote';
import { parseDiaryScoreExplanation } from 'senaev-utils/src/obsidianDailyNotes/diaryScoreNote';
import { DiaryTrackingNoteError } from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingNote';
import {
    DIARY_TRACKING_ITEMS_MESSAGE_PROPERTY, type DiaryTrackingItemExplanation, type DiaryTrackingItemState,
    type DiaryTrackingItemsState, readDiaryTrackingItemsMessageId,
} from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage';
import {
    type DiaryTrackingItem, type DiaryTrackingValue, readDiaryTrackingValue,
} from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';
import { isNumber } from 'senaev-utils/src/types/Number/Number';

import { parseNoteFrontmatter } from '../markdown/parseNoteFrontmatter';
import { readTextIfExists } from '../vault-store/readTextIfExists';
import { readDailyContentSource, readTrackingItems } from '../vault-tools/diaryTracking/dailyContentSource';
import { readDailyNote } from '../vault-tools/diaryTracking/readDailyNote';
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
    const content = await readDailyNote({
        config,
        path: dailyNotePath(date),
        execution,
    });

    if (content === undefined) {
        return undefined;
    }

    return parseNoteFrontmatter(content) ?? {};
}

/** The checks and scores that the daily note of `date` has, with their values, and the id of its message. */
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
    const items: DiaryTrackingItemState[] = [];

    for (const item of readTrackingItems(source)) {
        const value = readDiaryTrackingValue(item, frontmatter);

        // `undefined`: the item was not expected that day.
        if (value === undefined) {
            continue;
        }

        const { id, name } = item;

        items.push(item.kind === 'check'
            ? {
                id,
                name,
                kind: 'check',
                value: isBoolean(value) ? value : null,
            }
            : {
                id,
                name,
                kind: 'score',
                value: isNumber(value) ? value : null,
            });
    }

    return {
        date,
        messageId: readDiaryTrackingItemsMessageId(frontmatter),
        items,
    };
}

function parseExplanation(kind: DiaryTrackingItem['kind'], content: string): DiaryTrackingItemExplanation {
    if (kind === 'check') {
        return {
            kind,
            ...parseDiaryCheckExplanation(content),
        };
    }

    return {
        kind,
        ...parseDiaryScoreExplanation(content),
    };
}

/** The explanation in the note that defines the check or score with this id. */
export async function readDiaryTrackingItemExplanation({
    config, id, execution,
}: {
    config: VaultToolsConfig;
    id: string;
    execution: CommandExecution;
}) {
    const source = await readDailyContentSource(config, execution);
    const item = readTrackingItems(source).find((candidate) => candidate.id === id);

    if (item === undefined) {
        return undefined;
    }

    const content = await readTextIfExists({
        files: config.files,
        path: item.notePath,
        execution,
    });

    if (content === undefined) {
        return undefined;
    }

    try {
        return { explanation: parseExplanation(item.kind, content) };
    } catch (error) {
        if (error instanceof DiaryTrackingNoteError) {
            return {
                error,
                notePath: item.notePath,
            };
        }

        throw error;
    }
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

/**
 * Sets a check or score of the daily note of `date`, or clears it with `null`. Only an item that the
 * daily note has can be set, and only to a value of its kind.
 */
export async function setDiaryTrackingItem({
    config, date, id, value, execution,
}: {
    config: VaultToolsConfig;
    date: DateString;
    id: string;
    value: DiaryTrackingValue;
    execution: CommandExecution;
}): Promise<void> {
    const state = await readDiaryTrackingItemsState({
        config,
        date,
        execution,
    });

    if (!state.items.some((item) => item.id === id)) {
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
    const before = await readDailyNote({
        config,
        path,
        execution,
    });

    if (before === undefined) {
        throw new CommandError('not_found', `There is no daily note for ${date}`);
    }

    const after = setFrontmatterProperties(before, { [DIARY_TRACKING_ITEMS_MESSAGE_PROPERTY]: messageId });

    assertWritableText(after);

    await config.files.write({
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
}
