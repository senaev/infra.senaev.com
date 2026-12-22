import { join } from 'node:path';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { CommandError } from 'senaev-utils/src/commands/CommandError';
import { createFileDiffAsync } from 'senaev-utils/src/files/createFileDiffAsync';
import {
    assertWritableText, MAX_EDITABLE_TEXT_FILE_BYTES, readTextFile,
} from 'senaev-utils/src/files/readTextFile';
import { updateTextFileExclusively } from 'senaev-utils/src/files/updateTextFileExclusively';
import { withExclusiveFileWrites } from 'senaev-utils/src/files/withExclusiveFileWrite';
import { type ReminderSource } from 'senaev-utils/src/obsidianDailyNotes/dailyReminders';
import { dailyNotePath, initializeDailyNote } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import {
    DIARY_RECORD_END, DIARY_RECORD_MIC, formatDiaryRecordStart, insertDiaryRecords,
} from 'senaev-utils/src/obsidianDailyNotes/diaryRecord';
import { createFileIfNotExists } from 'senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite';
import { isAlreadyExistsError } from 'senaev-utils/src/utils/Error/isAlreadyExistsError/isAlreadyExistsError';

import { prepareNewNote } from '../access/vaultAccess';
import { readDailyContentSource, readTrackingItems } from '../diaryTracking/dailyContentSource';
import { findExistingNote } from '../diaryTracking/findExistingNote';
import { readOpenTracking } from '../diaryTracking/openTrackingItems';
import type { VaultToolsConfig } from '../vaultToolsConfig';

export type DiaryRecordInput = {
    /** The day the record belongs to, `YYYY-MM-DD`. */
    date: string;
    text: string;
};

export type DiaryAppendCommandInput = {
    records: readonly DiaryRecordInput[];
};

type PlannedNote = {
    path: string;
    /** `undefined` for a note that does not exist yet. */
    absolutePath: string | undefined;
    before: string;
    after: string;
    records: readonly string[];
};

/** Reads the daily note of the day, or starts it from the template when it is missing. */
async function planNote(
    config: VaultToolsConfig,
    [
        path,
        records]: [string, readonly string[]
    ],
    execution: CommandExecution,
    source: ReminderSource
): Promise<PlannedNote> {
    const existing = await findExistingNote(config, path, execution);
    const before = existing === undefined
        ? ''
        : await readTextFile({
            path: existing,
            execution,
            maxBytes: MAX_EDITABLE_TEXT_FILE_BYTES,
        });
    const initialized = initializeDailyNote(path, before, source);
    const after = insertDiaryRecords(initialized, records);

    // Checked while planning, so an invalid record fails the call before any note is written.
    assertWritableText(after);

    return {
        path,
        absolutePath: existing,
        before,
        after,
        records,
    };
}

/**
 * Writes the planned note. An existing note goes through `updateTextFileExclusively`: when Obsidian or
 * anything else changed it since the plan, the call fails with `conflict` and the note keeps
 * that change, and the note is read back after the write to check it.
 */
async function writeNote(config: VaultToolsConfig, note: PlannedNote, execution: CommandExecution) {
    const result = async () => {
        return {
            path: note.path,
            created: note.absolutePath === undefined,
            records: note.records.length,
            ...await createFileDiffAsync(note.path, note.before, note.after, execution),
        };
    };

    if (note.absolutePath !== undefined) {
        const diff = await result();

        await updateTextFileExclusively({
            absolutePath: note.absolutePath,
            update: (current) => {
                if (current !== note.before) {
                    throw new CommandError('conflict', `The daily note "${note.path}" changed while the diary records were written; nothing was written to it, retry`);
                }

                return note.after;
            },
            execution,
        });

        return diff;
    }

    const diff = await result();
    // The folders of a new note are created only now, after every note of the call is ready.
    const absolutePath = await prepareNewNote(config, note.path, execution);

    const created = createFileIfNotExists({
        absolutePath,
        content: note.after,
        signal: execution.signal,
    });

    await created.catch((error: unknown) => {
        execution.throwIfAborted();
        if (isAlreadyExistsError(error)) {
            throw new CommandError('conflict', `The daily note "${note.path}" was created by someone else meanwhile; nothing was written to it, retry`);
        }

        throw error;
    });
    execution.updateChangedFilesList(note.path);

    return diff;
}

/**
 * Writes each diary record straight into the daily note of its day: at the end, or right above the
 * `⬆️ Daily Note ⬆️` line of an older note that has it. A missing daily note is created from the same
 * template as the Obsidian plugin uses.
 *
 * Every note is prepared in memory first, so an expected error, e.g. a record that is not valid text,
 * fails the whole call before anything is written. A blind insert on
 * purpose, unlike obsidian-patch: a record never changes existing text, so it needs no hash.
 * When a note changed after it was read, or the call is cancelled while writing, the
 * records can be left in only some of the notes.
 */
export async function diaryAppendCommand(config: VaultToolsConfig, input: DiaryAppendCommandInput, execution: CommandExecution) {
    execution.throwIfAborted();
    const now = new Date();

    // Records of one day keep their order; days keep the order of their first record.
    // Every record starts with 🎙️; only the first record of the whole call has the timestamp
    // link, and only the last record of the whole call ends with ✍️.
    const recordsByPath = new Map<string, string[]>();
    let lastRecords: string[] | undefined;
    let isFirstRecord = true;

    for (const { date, text } of input.records) {
        const path = dailyNotePath(date);
        const records = recordsByPath.get(path) ?? [];
        const start = isFirstRecord ? formatDiaryRecordStart(date, now) : DIARY_RECORD_MIC;

        isFirstRecord = false;
        records.push(`${start}${text}`);
        recordsByPath.set(path, records);
        lastRecords = records;
    }

    if (lastRecords) {
        lastRecords[lastRecords.length - 1] += DIARY_RECORD_END;
    }

    const paths = [...recordsByPath.keys()];

    // It reads the whole vault. Both the template of a new daily note and the tracking items need it.
    const source = await readDailyContentSource(config, execution);
    // Every note is reserved before it is read for the plan, so no other write of this process
    // changes it between the plan and the write, and a note that another write holds fails the call
    // before any record is written: a retry does not add the records twice.
    const lockPaths = paths.map((path) => join(config.root, path));
    const written = await withExclusiveFileWrites({
        paths: lockPaths,
        execution,
        run: async () => {
            const notes: PlannedNote[] = [];

            for (const path of paths) {
                await execution.checkpoint();
                const plannedNote = await planNote(config, [
                    path,
                    recordsByPath.get(path) ?? [],
                ], execution, source);

                notes.push(plannedNote);
            }

            const writtenNotes = [];

            for (const note of notes) {
                const writtenNote = await writeNote(config, note, execution);

                writtenNotes.push(writtenNote);
            }

            return writtenNotes;
        },
    });

    const recordDates = input.records.map(({ date }) => date);
    const items = readTrackingItems(source);
    const tracking = await readOpenTracking(config, items, recordDates, execution);

    return {
        notes: written,
        tracking,
    };
}

export type DiaryAppendCommandResult = Awaited<ReturnType<typeof diaryAppendCommand>>;
