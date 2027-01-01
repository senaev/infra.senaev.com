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
    type DiaryTrackingItemExplanation, type DiaryTrackingItemState, type DiaryTrackingItemsState,
    diaryTrackingItemsMessageProperty, readDiaryTrackingItemsMessageId, readDiaryTrackingItemsMessagePeople,
} from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage';
import {
    type DiaryTrackingItem, type DiaryTrackingValue, readDiaryTrackingValue,
} from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';
import { isNumber } from 'senaev-utils/src/types/Number/Number';

import { readTextIfExists } from '../vault-store/readTextIfExists';
import { readDailyContentSource, readTrackingItems } from '../vault-tools/diaryTracking/dailyContentSource';
import { readDailyNote } from '../vault-tools/diaryTracking/readDailyNote';
import { readDailyNoteFrontmatter } from '../vault-tools/diaryTracking/readDailyNoteFrontmatter';
import { setFrontmatterProperties } from '../vault-tools/markdown/frontmatter';
import { diaryTrackingSetCommand } from '../vault-tools/tools/diaryTrackingSetCommand';
import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

type DayItems = {
    frontmatter: Awaited<ReturnType<typeof readDailyNoteFrontmatter>>;
    /** Every item that the daily note has, of every person. */
    items: (DiaryTrackingItemState & { person: string })[];
};

async function readDayItems({
    config, date, execution,
}: {
    config: VaultToolsConfig;
    date: DateString;
    execution: CommandExecution;
}): Promise<DayItems> {
    const frontmatter = await readDailyNoteFrontmatter({
        config,
        path: dailyNotePath(date),
        execution,
    });

    // Without frontmatter the note has no items and no message, the same as a missing note.
    if (!frontmatter) {
        return {
            frontmatter,
            items: [],
        };
    }

    const source = await readDailyContentSource(config, execution);
    const items: DayItems['items'] = [];

    for (const item of readTrackingItems(source)) {
        const value = readDiaryTrackingValue(item, frontmatter);

        // `undefined`: the item was not expected that day.
        if (value === undefined) {
            continue;
        }

        const {
            id, name, person,
        } = item;

        items.push(item.kind === 'check'
            ? {
                id,
                name,
                person,
                kind: 'check',
                value: isBoolean(value) ? value : null,
            }
            : {
                id,
                name,
                person,
                kind: 'score',
                value: isNumber(value) ? value : null,
            });
    }

    return {
        frontmatter,
        items,
    };
}

/** The checks and scores of `person` that the daily note of `date` has, with their values, and the id of their message. */
export async function readDiaryTrackingItemsState({
    config, date, person, execution,
}: {
    config: VaultToolsConfig;
    date: DateString;
    person: string;
    execution: CommandExecution;
}): Promise<DiaryTrackingItemsState> {
    const { frontmatter, items } = await readDayItems({
        config,
        date,
        execution,
    });

    return {
        date,
        messageId: readDiaryTrackingItemsMessageId(frontmatter ?? undefined, person),
        items: items
            .filter((item) => item.person === person)
            .map(({ person: _, ...item }) => item),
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

/** The people whose message of `date` the daily note keeps, none when there is no daily note. */
export async function readDiaryTrackingItemsMessagePeopleOfDay({
    config, date, execution,
}: {
    config: VaultToolsConfig;
    date: DateString;
    execution: CommandExecution;
}): Promise<string[]> {
    const frontmatter = await readDailyNoteFrontmatter({
        config,
        path: dailyNotePath(date),
        execution,
    });

    return readDiaryTrackingItemsMessagePeople(frontmatter ?? undefined);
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
    const { items } = await readDayItems({
        config,
        date,
        execution,
    });

    if (!items.some((item) => item.id === id)) {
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

/** Keeps `messageId` of `person` in the daily note of `date`, for good: the message of a day is sent once. */
export async function setDiaryTrackingItemsMessageId({
    config, date, person, messageId, execution,
}: {
    config: VaultToolsConfig;
    date: DateString;
    person: string;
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

    const after = setFrontmatterProperties(before, { [diaryTrackingItemsMessageProperty(person)]: messageId });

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
