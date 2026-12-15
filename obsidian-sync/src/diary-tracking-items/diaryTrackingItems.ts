import { readFile } from 'node:fs/promises';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import { readTextFile } from 'senaev-utils/src/files/readTextFile';
import { withFileMutation } from 'senaev-utils/src/files/withFileMutation';
import { dailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import {
    DIARY_TRACKING_ITEMS_MESSAGE_PROPERTY, type DiaryTrackingItemState, type DiaryTrackingItemsState, readDiaryTrackingItemsMessageId,
} from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage';
import { readDiaryTrackingValue } from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';
import { isNumber } from 'senaev-utils/src/types/Number/Number';
import { replaceFileAtomically } from 'senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite';

import { parseNoteFrontmatter } from '../markdown/parseNoteFrontmatter';
import { readDailyContentSource, readTrackingItems } from '../vault-tools/diaryTracking/dailyContentSource';
import { findExistingNote } from '../vault-tools/diaryTracking/findExistingNote';
import { setFrontmatterProperties } from '../vault-tools/markdown/frontmatter';
import { diaryTrackingSetCommand } from '../vault-tools/tools/diaryTrackingSetCommand';
import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

/** The frontmatter of the daily note of `date`, or `undefined` when there is no daily note. */
async function readDailyNoteFrontmatter(config: VaultToolsConfig, date: string, execution: CommandExecution) {
    const path = dailyNotePath(date);
    const absolutePath = await findExistingNote(config, path, execution);

    if (absolutePath === undefined) {
        return undefined;
    }

    const content = await readTextFile(absolutePath, execution);

    return parseNoteFrontmatter(content) ?? {};
}

/** The scores that the daily note of `date` has, with their values, and the id of its message. */
export async function readDiaryTrackingItemsState(config: VaultToolsConfig, date: string, execution: CommandExecution): Promise<DiaryTrackingItemsState> {
    const frontmatter = await readDailyNoteFrontmatter(config, date, execution);

    if (frontmatter === undefined) {
        return {
            date,
            messageId: null,
            items: [],
        };
    }

    const source = await readDailyContentSource(config, execution);

    // A note that cannot be read may define an item that is still empty: answering without it
    // would let cluster-helper take the day as complete and delete its message for good.
    if (source.unreadPaths.length > 0) {
        throw new Error(`Could not read ${source.unreadPaths.length} note(s) that may define diary tracking items, retry later`);
    }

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

/** The id of the message of `date`, or `null` when there is none or no daily note. */
export async function readDiaryTrackingItemsMessageIdOfDay(config: VaultToolsConfig, date: string, execution: CommandExecution): Promise<number | null> {
    const frontmatter = await readDailyNoteFrontmatter(config, date, execution);

    return readDiaryTrackingItemsMessageId(frontmatter);
}

/** Sets a score of the daily note of `date`. Only a score that the daily note has can be set. */
export async function setDiaryTrackingItem(
    config: VaultToolsConfig,
    {
        date, id, value,
    }: { date: string; id: string; value: number },
    execution: CommandExecution
): Promise<void> {
    const state = await readDiaryTrackingItemsState(config, date, execution);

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
export async function setDiaryTrackingItemsMessageId(
    config: VaultToolsConfig,
    { date, messageId }: { date: string; messageId: number },
    execution: CommandExecution
): Promise<void> {
    const path = dailyNotePath(date);
    const absolutePath = await findExistingNote(config, path, execution);

    if (absolutePath === undefined) {
        throw new CommandError('not_found', `There is no daily note for ${date}`);
    }

    await withFileMutation(absolutePath, async () => {
        const before = await readTextFile(absolutePath, execution);
        const after = setFrontmatterProperties(before, { [DIARY_TRACKING_ITEMS_MESSAGE_PROPERTY]: messageId });

        if (after === before) {
            return;
        }

        await execution.checkpoint();
        const current = await readFile(absolutePath, {
            encoding: 'utf8',
            signal: execution.signal,
        });

        if (current !== before) {
            throw new CommandError('conflict', `The daily note "${path}" changed while the message id was written; nothing was written to it, retry`);
        }

        await replaceFileAtomically(absolutePath, after, execution.signal, () => execution.changedPath(path));
    }, execution);
}
