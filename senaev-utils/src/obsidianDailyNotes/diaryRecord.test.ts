import {
    describe, expect, it,
} from 'vitest';

import { renderDailyNote } from './dailyNoteTemplate';
import {
    appendDiaryRecords,
    DIARY_RECORD_MIC,
    formatDiaryRecordStart,
    formatRecordTimestamp,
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

describe('appendDiaryRecords', () => {
    it('puts the records of a new daily note under its properties, in the order they are added', () => {
        const note = renderDailyNote('2026-11-18', {
            notes: [
                {
                    path: 'Mood.md',
                    frontmatter: {
                        'diary_tracking-score': 'mood',
                        'diary_tracking-people': ['senaev'],
                    },
                },
            ],
        });
        const once = appendDiaryRecords(note, ['A ✍️']);
        const twice = appendDiaryRecords(once, ['B ✍️']);

        expect(once).toBe('---\ndiary_tracking-senaev-mood:\n---\n\nA ✍️\n');
        expect(twice).toBe('---\ndiary_tracking-senaev-mood:\n---\n\nA ✍️\n\nB ✍️\n');
    });

    it('adds a record at the end of a note and keeps its text', () => {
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
            const updated = appendDiaryRecords(note, ['A ✍️']);

            expect(updated).toBe(expected);
        }
    });

    it('adds several records of one call in order and keeps their paragraphs', () => {
        const updated = appendDiaryRecords('Text\n', [
            '\nA\n\nmore\n',
            'B ✍️',
        ]);

        expect(updated).toBe('Text\n\nA\n\nmore\n\nB ✍️\n');
    });
});
