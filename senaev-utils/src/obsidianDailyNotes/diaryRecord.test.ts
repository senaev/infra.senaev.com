import {
    describe, expect, it,
} from 'vitest';

import { renderDailyNote } from './dailyNoteTemplate';
import {
    DIARY_RECORD_MARKER,
    findDiaryRecordAnchor,
    formatDiaryRecords,
    formatRecordTimestamp,
    insertDiaryRecords,
} from './diaryRecord';

const PATH = 'periodic/day/2026-11-18.md';

describe('formatRecordTimestamp', () => {
    it('formats the time in Europe/Madrid with a colon', () => {
        const formattedRecordTimestamp = formatRecordTimestamp(new Date('2026-09-28T22:05:09Z'));

        expect(formattedRecordTimestamp).toBe('2026-09-29 00:05');
    });
});

describe('formatDiaryRecords', () => {
    const now = new Date('2026-09-28T22:05:09Z');

    it('links the day and marks the end of a single record, keeping multiline text', () => {
        const formatted = formatDiaryRecords('2026-09-27', ['First\n\nSecond'], now);

        expect(formatted).toEqual(['[[2026-09-27|🎙️ 2026-09-29 00:05]]: First\n\nSecond ✍️']);
    });

    it('puts the link only on the first record and ✍️ only on the last', () => {
        const formatted = formatDiaryRecords('2026-09-27', [
            'A',
            'B',
            'C',
        ], now);

        expect(formatted).toEqual([
            '[[2026-09-27|🎙️ 2026-09-29 00:05]]: A',
            'B',
            'C ✍️',
        ]);
    });
});

describe('insertDiaryRecords', () => {
    it('puts records above the marker, in the order they are added', () => {
        const note = `Morning\n${DIARY_RECORD_MARKER}\nEnd\n`;
        const once = insertDiaryRecords(note, ['A ✍️'], PATH);
        const twice = insertDiaryRecords(once, ['B ✍️'], PATH);

        expect(once).toBe(`Morning\n\nA ✍️\n\n${DIARY_RECORD_MARKER}\nEnd\n`);
        expect(twice).toBe(`Morning\n\nA ✍️\n\nB ✍️\n\n${DIARY_RECORD_MARKER}\nEnd\n`);
    });

    it('accepts the marker without the emoji variation selector and with spaces around', () => {
        const note = 'Text\n\n  ⬆ Daily Note ⬆ \n';

        const insertDiaryRecordsResult = insertDiaryRecords(note, ['A ✍️'], PATH);

        expect(insertDiaryRecordsResult).toBe('Text\n\nA ✍️\n\n  ⬆ Daily Note ⬆ \n');
    });

    it('puts the records of a new daily note at the end of the diary block, above the marker', () => {
        const note = renderDailyNote('2026-11-18');
        const insertDiaryRecordsResult = insertDiaryRecords(note, ['A ✍️'], PATH);
        const result = insertDiaryRecords(insertDiaryRecordsResult, ['B ✍️'], PATH);

        expect(result).toContain(`\n---\n\nA ✍️\n\nB ✍️\n\n${DIARY_RECORD_MARKER}\n\n---\n`);
        const updatedText = result.replace('\nA ✍️\n\nB ✍️\n', '');

        expect(updatedText).toBe(note);
    });

    it('works when the marker starts the note', () => {
        const insertDiaryRecordsResult = insertDiaryRecords(DIARY_RECORD_MARKER, ['\nA ✍️\n'], PATH);

        expect(insertDiaryRecordsResult).toBe(`A ✍️\n\n${DIARY_RECORD_MARKER}`);
    });

    it('fails when the note has no marker, also when only the old stream embed is there', () => {
        for (const note of [
            'Text\n',
            'Before\n---\n![[daily_note_stream]]\nAfter\n',
        ]) {
            const expectedObject = expect.objectContaining({
                code: 'conflict',
                message: expect.stringContaining(PATH) as unknown,
            });

            expect(() => insertDiaryRecords(note, ['A ✍️'], PATH)).toThrow(expectedObject);
        }
    });

    it('ignores markers inside code blocks and inside prose', () => {
        const note = `\`\`\`\n${DIARY_RECORD_MARKER}\n\`\`\`\nSee ${DIARY_RECORD_MARKER} here\n`;

        const findDiaryRecordAnchorResult = findDiaryRecordAnchor(note);

        expect(findDiaryRecordAnchorResult).toBeUndefined();
    });

    it('inserts several records of one call in order at one anchor', () => {
        const note = `Text\n${DIARY_RECORD_MARKER}\n`;

        const insertDiaryRecordsResult = insertDiaryRecords(note, [
            'A ✍️',
            'B ✍️',
        ], PATH);

        expect(insertDiaryRecordsResult).toBe(`Text\n\nA ✍️\n\nB ✍️\n\n${DIARY_RECORD_MARKER}\n`);
    });

    it('rejects a record that contains the marker line, so later records never split it', () => {
        const note = `Text\n${DIARY_RECORD_MARKER}\n`;

        for (const record of [
            `A\n${DIARY_RECORD_MARKER}\nB ✍️`,
            'A\n⬆ Daily Note ⬆\nB',
        ]) {
            const expectedObject = expect.objectContaining({ code: 'invalid_arguments' });

            expect(() => insertDiaryRecords(note, [
                'ok ✍️',
                record,
            ], PATH)).toThrow(expectedObject);
        }

        const insertDiaryRecordsResult = insertDiaryRecords(note, [`Mention ${DIARY_RECORD_MARKER} inside a line ✍️`], PATH);

        expect(insertDiaryRecordsResult).toContain('Mention');
    });

    it('does not close a fence with a line that has text after the fence', () => {
        const note = `\`\`\`text\n\`\`\`example\n${DIARY_RECORD_MARKER}\n\`\`\`\n`;

        const findDiaryRecordAnchorResult = findDiaryRecordAnchor(note);

        expect(findDiaryRecordAnchorResult).toBeUndefined();
        const findDiaryRecordAnchorResult2 = findDiaryRecordAnchor(`${note}${DIARY_RECORD_MARKER}\n`);

        expect(findDiaryRecordAnchorResult2).toBe(note.length);
    });

    it('skips markers indented as code by four spaces or a tab', () => {
        const findDiaryRecordAnchorResult2 = findDiaryRecordAnchor(`Text\n\n    ${DIARY_RECORD_MARKER}\n`);

        expect(findDiaryRecordAnchorResult2).toBeUndefined();
        const findDiaryRecordAnchorResult = findDiaryRecordAnchor(`\t${DIARY_RECORD_MARKER}\n`);

        expect(findDiaryRecordAnchorResult).toBeUndefined();

        const note = `    ${DIARY_RECORD_MARKER}\n${DIARY_RECORD_MARKER}\n`;

        const insertDiaryRecordsResult = insertDiaryRecords(note, ['A ✍️'], PATH);

        expect(insertDiaryRecordsResult).toBe(`    ${DIARY_RECORD_MARKER}\n\nA ✍️\n\n${DIARY_RECORD_MARKER}\n`);
    });
});
