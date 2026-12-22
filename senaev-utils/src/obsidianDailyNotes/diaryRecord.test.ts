import {
    describe, expect, it,
} from 'vitest';

import { renderDailyNote } from './dailyNoteTemplate';
import {
    DIARY_RECORD_MARKER,
    DIARY_RECORD_MIC,
    findDiaryRecordAnchor,
    formatDiaryRecordStart,
    formatRecordTimestamp,
    insertDiaryRecords,
} from './diaryRecord';

describe('formatRecordTimestamp', () => {
    it('formats the time in Europe/Madrid with a colon', () => {
        const formattedRecordTimestamp = formatRecordTimestamp(new Date('2026-09-28T22:05:09Z'));

        expect(formattedRecordTimestamp).toBe('2026-09-29 00:05');
    });
});

describe('formatDiaryRecordStart', () => {
    it('links the day with the time of writing', () => {
        const start = formatDiaryRecordStart('2026-09-27', new Date('2026-09-28T22:05:09Z'));

        expect(start).toBe('[[2026-09-27|🎙️ 2026-09-29 00:05]]: ');
    });
});

describe('DIARY_RECORD_MIC', () => {
    it('is the microphone that starts a record without the timestamp link', () => {
        expect(DIARY_RECORD_MIC).toBe('🎙️ ');
    });
});

describe('insertDiaryRecords', () => {
    it('puts records above the marker, in the order they are added', () => {
        const note = `Morning\n${DIARY_RECORD_MARKER}\nEnd\n`;
        const once = insertDiaryRecords(note, ['A ✍️']);
        const twice = insertDiaryRecords(once, ['B ✍️']);

        expect(once).toBe(`Morning\n\nA ✍️\n\n${DIARY_RECORD_MARKER}\nEnd\n`);
        expect(twice).toBe(`Morning\n\nA ✍️\n\nB ✍️\n\n${DIARY_RECORD_MARKER}\nEnd\n`);
    });

    it('accepts the marker without the emoji variation selector and with spaces around', () => {
        const note = 'Text\n\n  ⬆ Daily Note ⬆ \n';

        const insertDiaryRecordsResult = insertDiaryRecords(note, ['A ✍️']);

        expect(insertDiaryRecordsResult).toBe('Text\n\nA ✍️\n\n  ⬆ Daily Note ⬆ \n');
    });

    it('puts the records of a new daily note under its properties, in the order they are added', () => {
        const note = renderDailyNote('2026-11-18', {
            notes: [
                {
                    path: 'Mood.md',
                    frontmatter: { diary_score: 'mood' },
                },
            ],
        });
        const once = insertDiaryRecords(note, ['A ✍️']);
        const twice = insertDiaryRecords(once, ['B ✍️']);

        expect(once).toBe('---\ndiary_score-mood:\n---\n\nA ✍️\n');
        expect(twice).toBe('---\ndiary_score-mood:\n---\n\nA ✍️\n\nB ✍️\n');
    });

    it('adds a record at the end of a note without the marker and keeps its text', () => {
        for (const [
            note,
            expected,
        ] of [
                [
                    '',
                    'A ✍️\n',
                ],
                [
                    'Text',
                    'Text\n\nA ✍️\n',
                ],
                [
                    'Text\n',
                    'Text\n\nA ✍️\n',
                ],
                [
                    'Text\n\n',
                    'Text\n\nA ✍️\n',
                ],
            ] as const) {
            const updated = insertDiaryRecords(note, ['A ✍️']);

            expect(updated).toBe(expected);
        }
    });

    it('works when the marker starts the note', () => {
        const insertDiaryRecordsResult = insertDiaryRecords(DIARY_RECORD_MARKER, ['\nA ✍️\n']);

        expect(insertDiaryRecordsResult).toBe(`A ✍️\n\n${DIARY_RECORD_MARKER}`);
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
        ]);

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
            ])).toThrow(expectedObject);
        }

        const insertDiaryRecordsResult = insertDiaryRecords(note, [`Mention ${DIARY_RECORD_MARKER} inside a line ✍️`]);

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

        const insertDiaryRecordsResult = insertDiaryRecords(note, ['A ✍️']);

        expect(insertDiaryRecordsResult).toBe(`    ${DIARY_RECORD_MARKER}\n\nA ✍️\n\n${DIARY_RECORD_MARKER}\n`);
    });
});
