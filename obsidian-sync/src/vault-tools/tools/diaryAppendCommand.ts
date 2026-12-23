import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import { createFileDiffAsync } from 'senaev-utils/src/files/createFileDiffAsync';
import { assertWritableText } from 'senaev-utils/src/files/readTextFile';
import { type ReminderSource } from 'senaev-utils/src/obsidianDailyNotes/dailyReminders';
import { dailyNotePath, initializeDailyNote } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import {
    appendDiaryRecords, DIARY_RECORD_END, DIARY_RECORD_MIC, formatDiaryRecordStart,
} from 'senaev-utils/src/obsidianDailyNotes/diaryRecord';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import type { VaultWrite } from '../../vault-store/VaultFileManager';
import { readDailyContentSource, readTrackingItems } from '../diaryTracking/dailyContentSource';
import { readOpenTracking } from '../diaryTracking/openTrackingItems';
import { readDailyNote } from '../diaryTracking/readDailyNote';
import type { VaultToolsConfig } from '../vaultToolsConfig';

export type DiaryRecordInput = {
    /** The day the record belongs to, `YYYY-MM-DD`. */
    date: string;
    text: string;
};

export type DiaryAppendCommandInput = {
    records: readonly DiaryRecordInput[];
};

/** Plans the new text of one daily note, which starts from the template when it is missing. */
async function planNote({
    config, path, records, source, execution,
}: {
    config: VaultToolsConfig;
    path: RelativePath;
    records: readonly string[];
    source: ReminderSource;
    execution: CommandExecution;
}) {
    const existing = await readDailyNote({
        config,
        path,
        execution,
    });
    const before = existing ?? '';
    const initialized = initializeDailyNote(path, before, source);
    const after = appendDiaryRecords(initialized, records);

    // Checked while planning, so an invalid record fails the call before any note is written.
    assertWritableText(after);

    const content = Buffer.from(after);
    const write: VaultWrite = existing === undefined
        ? {
            operation: 'create',
            path,
            content,
        }
        : {
            operation: 'replace',
            path,
            content,
            expectedHash: hashContent(existing),
        };

    return {
        write,
        result: {
            path,
            created: existing === undefined,
            records: records.length,
            ...await createFileDiffAsync(path, before, after, execution),
        },
    };
}

/**
 * Writes each diary record straight at the end of the daily note of its day. A missing daily note
 * is created from the same template as the Obsidian plugin uses.
 *
 * Every note is prepared in memory first, and all of them are written in one `write`. So nothing is
 * written when a record is not valid text, or when a note changed after it was read, and a retry does
 * not add the records twice. A blind insert on purpose, unlike obsidian-patch: a record never changes
 * existing text, so the caller gives no hash. When the call is cancelled while writing, the records
 * can be left in only some of the notes.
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

    // It reads the whole vault. Both the template of a new daily note and the tracking items need it.
    const source = await readDailyContentSource(config, execution);
    const notes = [];

    for (const [
        path,
        records,
    ] of recordsByPath) {
        await execution.checkpoint();
        const note = await planNote({
            config,
            path,
            records,
            source,
            execution,
        });

        notes.push(note);
    }

    await config.files.write({
        writes: notes.map(({ write }) => write),
        execution,
    });

    const recordDates = input.records.map(({ date }) => date);
    const items = readTrackingItems(source);
    const tracking = await readOpenTracking(config, items, recordDates, execution);

    return {
        notes: notes.map(({ result }) => result),
        tracking,
    };
}

export type DiaryAppendCommandResult = Awaited<ReturnType<typeof diaryAppendCommand>>;
