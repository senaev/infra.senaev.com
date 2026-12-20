import { join } from 'node:path';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import { createFileDiffAsync } from 'senaev-utils/src/files/createFileDiffAsync';
import {
    assertWritableText, MAX_EDITABLE_TEXT_FILE_BYTES, readTextFile,
} from 'senaev-utils/src/files/readTextFile';
import { updateTextFileExclusively } from 'senaev-utils/src/files/updateTextFileExclusively';
import { withExclusiveFileWrites } from 'senaev-utils/src/files/withExclusiveFileWrite';
import { dailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import {
    type DiaryTrackingItem,
    type DiaryTrackingValue,
    invalidDiaryTrackingValue,
    readDiaryTrackingValue,
} from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';

import { parseNoteFrontmatter } from '../../markdown/parseNoteFrontmatter';
import { readDailyContentSource, readTrackingItems } from '../diaryTracking/dailyContentSource';
import { findExistingNote } from '../diaryTracking/findExistingNote';
import { setFrontmatterValues } from '../markdown/frontmatter';
import type { VaultToolsConfig } from '../vaultToolsConfig';

export type DiaryTrackingValueInput = {
    /** The day, `YYYY-MM-DD`. */
    date: string;
    /** The frontmatter property of the item, e.g. `diary_check-cold_shower`. */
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
    absolutePath: string;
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
    const absolutePath = await findExistingNote(config, path, execution);

    if (absolutePath === undefined) {
        throw new CommandError('not_found', `There is no daily note for ${date}: nothing was expected that day`);
    }

    const before = await readTextFile({
        path: absolutePath,
        execution,
        maxBytes: MAX_EDITABLE_TEXT_FILE_BYTES,
    });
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
        absolutePath,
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
 * Every value is checked and every note is prepared in memory first, so an invalid value fails the
 * whole call before anything is written. A note that changed after it was read fails with `conflict`.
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

    const dates = [...valuesByDate.keys()];
    // Every note is reserved before it is read for the plan, so no other write of this process
    // changes it between the plan and the write, and a note that another write holds fails the call
    // before any value is written.
    const lockPaths = dates.map((date) => {
        const path = dailyNotePath(date);

        return join(config.root, path);
    });
    const results = await withExclusiveFileWrites({
        paths: lockPaths,
        execution,
        run: async () => {
            const notes: PlannedNote[] = [];

            for (const date of dates) {
                await execution.checkpoint();
                const values = valuesByDate.get(date) ?? [];
                const note = await planNote(config, date, values, execution);

                notes.push(note);
            }

            const writtenNotes = [];

            for (const note of notes) {
                const diff = await createFileDiffAsync(note.path, note.before, note.after, execution);

                if (note.changes.length > 0) {
                    await updateTextFileExclusively({
                        absolutePath: note.absolutePath,
                        update: (current) => {
                            if (current !== note.before) {
                                throw new CommandError('conflict', `The daily note "${note.path}" changed while the values were written; nothing was written to it, retry`);
                            }

                            return note.after;
                        },
                        execution,
                    });
                }

                writtenNotes.push({
                    date: note.date,
                    path: note.path,
                    changes: note.changes,
                    ...diff,
                });
            }

            return writtenNotes;
        },
    });

    return { notes: results };
}

export type DiaryTrackingSetCommandResult = Awaited<ReturnType<typeof diaryTrackingSetCommand>>;
