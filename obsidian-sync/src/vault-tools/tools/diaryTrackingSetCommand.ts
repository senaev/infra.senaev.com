import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import { createFileDiffAsync } from 'senaev-utils/src/files/createFileDiffAsync';
import { assertWritableText } from 'senaev-utils/src/files/readTextFile';
import { dailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import {
    type DiaryTrackingItem,
    type DiaryTrackingValue,
    invalidDiaryTrackingValue,
    readDiaryTrackingValue,
} from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';

import { parseNoteFrontmatter } from '../../markdown/parseNoteFrontmatter';
import { readDailyContentSource, readTrackingItems } from '../diaryTracking/dailyContentSource';
import { readDailyNote } from '../diaryTracking/readDailyNote';
import { setFrontmatterValues } from '../markdown/frontmatter';
import type { VaultToolsConfig } from '../vaultToolsConfig';

export type DiaryTrackingValueInput = {
    /** The day, `YYYY-MM-DD`. */
    date: string;
    /** The frontmatter property of the item, e.g. `diary_tracking-senaev-cold_shower`. */
    id: string;
    value: DiaryTrackingValue;
};

export type DiaryTrackingSetCommandInput = {
    values: readonly DiaryTrackingValueInput[];
};

type Change = {
    id: string;
    name: string;
    before: DiaryTrackingValue;
    after: DiaryTrackingValue;
};

type PlannedNote = {
    date: string;
    path: string;
    before: string;
    after: string;
    changes: Change[];
};

function findItem(items: readonly DiaryTrackingItem[], {
    date, id, value,
}: DiaryTrackingValueInput): DiaryTrackingItem {
    const item = items.find((candidate) => candidate.id === id);

    if (item === undefined) {
        throw invalidArguments(`"${id}" of ${date} is not a diary check or score`);
    }

    const invalid = invalidDiaryTrackingValue(item, value);

    if (invalid !== null) {
        throw invalidArguments(`"${id}" of ${date}: ${invalid}`);
    }

    return item;
}

async function planNote(
    config: VaultToolsConfig,
    date: string,
    values: readonly { item: DiaryTrackingItem; value: DiaryTrackingValue }[],
    execution: CommandExecution
): Promise<PlannedNote> {
    const path = dailyNotePath(date);
    const before = await readDailyNote({
        config,
        path,
        execution,
    });

    if (before === undefined) {
        throw new CommandError('not_found', `There is no daily note for ${date}: nothing was expected that day`);
    }

    const frontmatter = parseNoteFrontmatter(before) ?? undefined;
    const changes: Change[] = [];

    for (const { item, value } of values) {
        const current = readDiaryTrackingValue(item, frontmatter);

        if (current === undefined) {
            throw invalidArguments(`The daily note of ${date} has no "${item.id}": it was not expected that day`);
        }

        if (current !== value) {
            changes.push({
                id: item.id,
                name: item.name,
                before: current,
                after: value,
            });
        }
    }

    const newValues: Record<string, DiaryTrackingValue> = {};

    for (const change of changes) {
        newValues[change.id] = change.after;
    }

    const after = changes.length === 0 ? before : setFrontmatterValues(before, newValues);

    // Checked while planning, so an invalid note fails the call before any note is written.
    assertWritableText(after);

    return {
        date,
        path,
        before,
        after,
        changes,
    };
}

/**
 * Sets the values of diary tracking items (checks and scores) in daily notes: `true`, `false`, a
 * score, or `null` to leave the property empty. Only an item that the daily note already has can be
 * set, so a day keeps the items that were expected on it.
 *
 * Every value is checked and every note is prepared in memory first, and all of them are written in
 * one `write`. So nothing is written when a value is invalid, or when a note changed after it was
 * read, which fails with `conflict`.
 */
export async function diaryTrackingSetCommand(config: VaultToolsConfig, input: DiaryTrackingSetCommandInput, execution: CommandExecution) {
    execution.throwIfAborted();
    const source = await readDailyContentSource(config, execution);
    const items = readTrackingItems(source);
    const valuesByDate = new Map<string, { item: DiaryTrackingItem; value: DiaryTrackingValue }[]>();

    for (const value of input.values) {
        const item = findItem(items, value);
        const values = valuesByDate.get(value.date) ?? [];

        if (values.some((existing) => existing.item.id === item.id)) {
            throw invalidArguments(`"${item.id}" of ${value.date} is given twice`);
        }

        values.push({
            item,
            value: value.value,
        });
        valuesByDate.set(value.date, values);
    }

    const notes: PlannedNote[] = [];
    const results = [];

    for (const [
        date,
        values,
    ] of valuesByDate) {
        await execution.checkpoint();
        const note = await planNote(config, date, values, execution);
        const diff = await createFileDiffAsync(note.path, note.before, note.after, execution);

        notes.push(note);
        results.push({
            date,
            path: note.path,
            changes: note.changes,
            ...diff,
        });
    }

    await config.files.write({
        writes: notes
            .filter(({ changes }) => changes.length > 0)
            .map(({
                path, before, after,
            }) => {
                return {
                    operation: 'replace',
                    path,
                    content: Buffer.from(after),
                    expectedHash: hashContent(before),
                };
            }),
        execution,
    });

    return { notes: results };
}

export type DiaryTrackingSetCommandResult = Awaited<ReturnType<typeof diaryTrackingSetCommand>>;
