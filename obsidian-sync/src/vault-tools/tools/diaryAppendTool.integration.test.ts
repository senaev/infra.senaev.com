import {
    appendFile, mkdir, readFile, symlink,
} from 'node:fs/promises';

import {
    afterEach, describe, expect, it, vi,
} from 'vitest';
import { renderDailyNote } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { withExclusiveFileWrite } from 'senaev-utils/src/files/withExclusiveFileWrite';

import { createTestVault, type TestVault } from '../createTestVault.test-util';
import {
    JOURNAL, SHOWER, TRACKING_DEFINITION_NOTES, dailyNoteWith,
} from '../diaryTracking/diaryTracking.test-util';

import { diaryAppendTool } from './diaryAppendTool';

const DAY = 'periodic/day/2026-11-18.md';
const OTHER_DAY = 'periodic/day/2026-11-17.md';
const MARKER = '⬆️ Daily Note ⬆️';
const LINK = (day: string) => `\\[\\[${day}\\|🎙️ \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}\\]\\]: `;
const record = (day: string, text: string) => new RegExp(`${LINK(day)}${text} ✍️`);
const firstRecord = (day: string, text: string) => new RegExp(`${LINK(day)}${text}`);

let vault: TestVault | undefined;

async function vaultWith(files: Record<string, string>): Promise<TestVault> {
    vault = await createTestVault(files);

    return vault;
}

afterEach(async () => {
    await vault?.remove();
    vault = undefined;
});

describe('diaryAppendTool', () => {
    it('writes the records of several days above the marker of each daily note, in order', async () => {
        const { config, path } = await vaultWith({
            [DAY]: `Morning\n\n${MARKER}\nEnd\n`,
            [OTHER_DAY]: `Before\n${MARKER}\nAfter\n`,
        });

        const result = await diaryAppendTool(config, {
            records: [
                {
                    date: '2026-11-18',
                    text: '  Мы гуляли.  ',
                },
                {
                    date: '2026-11-17',
                    text: 'Yesterday.',
                },
                {
                    date: '2026-11-18',
                    text: 'Second.',
                },
            ],
        });
        const filePath = path(DAY);
        const day = await readFile(filePath, 'utf8');
        const filePath2 = path(OTHER_DAY);
        const other = await readFile(filePath2, 'utf8');

        expect(day).toMatch(new RegExp(`^Morning\\n\\n${firstRecord('2026-11-18', 'Мы гуляли\\.').source}\\n\\n🎙️ Second\\. ✍️\\n\\n${MARKER}\\nEnd\\n$`));
        expect(other).toMatch(new RegExp(`^Before\\n\\n🎙️ Yesterday\\.\\n\\n${MARKER}\\nAfter\\n$`));
        expect(result.notes).toMatchObject([
            {
                path: DAY,
                created: false,
                records: 2,
                diffTruncated: false,
            },
            {
                path: OTHER_DAY,
                created: false,
                records: 1,
            },
        ]);
        expect(result.notes[0]?.diff).toContain(`--- a/${DAY}\n+++ b/${DAY}\n`);
        expect(result.notes[0]?.diff).not.toMatch(/^-(?!-- a\/)/m);
    });

    it('creates a missing daily note with reminders from vault frontmatter', async () => {
        const { config, path } = await vaultWith({
            'habits/Reminder.md': '---\nday-reminder: Check the calendar\nday-reminder-schedule: FREQ=WEEKLY;BYDAY=WE\n---\n',
            'archive/Reminder.md': 'Archive copy\n',
            'habits/Read.md': '---\nmorning-reminder: Read\n---\n',
            'habits/Shower.md': '---\ndiary_check: shower\ndiary_check-section: morning\n---\n',
        });

        const result = await diaryAppendTool(config, {
            records: [
                {
                    date: '2026-11-18',
                    text: 'Мы гуляли.',
                },
            ],
        });
        const filePath = path(DAY);
        const content = await readFile(filePath, 'utf8');

        expect(result.notes[0]).toMatchObject({
            path: DAY,
            created: true,
        });
        const replaceResult = content.replace(/\n\[\[2026-11-18\|.*✍️\n/, '');
        const dailyNote = renderDailyNote('2026-11-18', {
            notePaths: [
                'habits/Reminder.md',
                'archive/Reminder.md',
                'habits/Read.md',
                'habits/Shower.md',
            ],
            notes: [
                {
                    path: 'habits/Read.md',
                    frontmatter: { 'morning-reminder': 'Read' },
                },
                {
                    path: 'habits/Shower.md',
                    frontmatter: {
                        diary_check: 'shower',
                        'diary_check-section': 'morning',
                    },
                },
                {
                    path: 'habits/Reminder.md',
                    frontmatter: {
                        'day-reminder': 'Check the calendar',
                        'day-reminder-schedule': 'FREQ=WEEKLY;BYDAY=WE',
                    },
                },
            ],
        });

        expect(replaceResult).toBe(dailyNote);
        expect(content).toMatch(/^---\ndiary_check-shower:\n---\n/);
        expect(content).toContain('- [ ] [[Read]]');
        expect(content).toContain('- [ ] [[habits/Reminder|Check the calendar]]');
        expect(content).toMatch(new RegExp(`---\\n\\n${record('2026-11-18', 'Мы гуляли\\.').source}\\n\\n${MARKER}\\n$`));
    });

    it('fills a blank existing daily note from the template', async () => {
        const { config, path } = await vaultWith({ [DAY]: '\n' });

        await diaryAppendTool(config, {
            records: [
                {
                    date: '2026-11-18',
                    text: 'x',
                },
            ],
        });

        const filePath = path(DAY);
        const fileContents = await readFile(filePath, 'utf8');

        const expectedRecord = firstRecord('2026-11-18', 'x');

        expect(fileContents).not.toContain('```tasks');
        expect(fileContents).toMatch(expectedRecord);
        expect(fileContents).toContain(MARKER);
    });

    it('fails without writing anything when a record would not be valid text', async () => {
        const { config, path } = await vaultWith({
            [DAY]: `Text\n${MARKER}\n`,
            [OTHER_DAY]: `Other\n${MARKER}\n`,
        });

        const diaryAppendResult = diaryAppendTool(config, {
            records: [
                {
                    date: '2026-11-18',
                    text: 'x',
                },
                {
                    date: '2026-11-17',
                    text: 'y\u0000',
                },
            ],
        });

        await expect(diaryAppendResult).rejects.toMatchObject({ code: 'binary_file' });
        const dayPath = path(DAY);
        const dayContents = await readFile(dayPath, 'utf8');

        expect(dayContents).toBe(`Text\n${MARKER}\n`);
    });

    it('fails without writing anything when another write holds one of the notes', async () => {
        const { config, path } = await vaultWith({
            [DAY]: `Text\n${MARKER}\n`,
            [OTHER_DAY]: `Other\n${MARKER}\n`,
        });
        const otherDayPath = path(OTHER_DAY);
        let release = () => {};
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const holder = createCommandExecution();
        const held = withExclusiveFileWrite({
            path: otherDayPath,
            execution: holder,
            run: () => gate,
        });

        const diaryAppendResult = diaryAppendTool(config, {
            records: [
                {
                    date: '2026-11-18',
                    text: 'x',
                },
                {
                    date: '2026-11-17',
                    text: 'y',
                },
            ],
        });

        await expect(diaryAppendResult).rejects.toMatchObject({ code: 'conflict' });
        release();
        await held;
        const dayPath = path(DAY);
        const dayContents = await readFile(dayPath, 'utf8');

        expect(dayContents).toBe(`Text\n${MARKER}\n`);
    });

    it('fails without writing anything when a note has no place for the record', async () => {
        const { config, path } = await vaultWith({
            [DAY]: `Text\n${MARKER}\n`,
            [OTHER_DAY]: 'No anchor here\n',
        });

        const diaryAppendResult = diaryAppendTool(config, {
            records: [
                {
                    date: '2026-11-18',
                    text: 'x',
                },
                {
                    date: '2026-11-17',
                    text: 'y',
                },
            ],
        });

        await expect(diaryAppendResult).rejects.toMatchObject({
            code: 'conflict',
            message: expect.stringContaining(OTHER_DAY) as unknown,
        });
        const filePath = path(DAY);
        const fileContents = await readFile(filePath, 'utf8');

        expect(fileContents).toBe(`Text\n${MARKER}\n`);
        const filePath2 = path(OTHER_DAY);
        const fileContents2 = await readFile(filePath2, 'utf8');

        expect(fileContents2).toBe('No anchor here\n');
    });

    it('rejects invalid records and unknown arguments without writing', async () => {
        const { config, path } = await vaultWith({ [DAY]: 'keep' });
        const invalid = [
            [
                {},
                '"records" must be an array',
            ],
            [
                { records: [] },
                '"records" must be an array',
            ],
            [
                { text: 'x' },
                'Unknown argument(s): text',
            ],
            [
                {
                    records: [
                        {
                            date: '2026-11-18',
                            text: '   ',
                        },
                    ],
                },
                '"records[0].text" must not be blank',
            ],
            [
                {
                    records: [
                        {
                            date: '2026-02-30',
                            text: 'x',
                        },
                    ],
                },
                '"records[0].date" must be a day',
            ],
            [
                {
                    records: [
                        {
                            date: '2026-11-18',
                            text: 'x',
                            path: 'Other.md',
                        },
                    ],
                },
                'Unknown argument(s): path',
            ],
        ] as const;

        for (const [
            input,
            message,
        ] of invalid) {
            const diaryAppendResult = diaryAppendTool(config, input);

            await expect(diaryAppendResult).rejects.toMatchObject({
                code: 'invalid_arguments',
                message: expect.stringContaining(message) as unknown,
            });
        }

        const filePath = path(DAY);
        const fileContents = await readFile(filePath, 'utf8');

        expect(fileContents).toBe('keep');
    });

    it('never loses an edit that another writer saves while the call runs', async () => {
        // The other writer appends a line at the k-th checkpoint of the call, so every gap
        // between the read of the plan and the write is covered. An edit before the plan is
        // read is kept with the record; a later one fails the call and keeps the note as edited.
        const original = `Morning\n${MARKER}\n`;
        const edit = 'Edited in Obsidian\n';
        const outcomes: string[] = [];

        // Until a call ends before its k-th checkpoint, so the edit lands in every gap, also after the write.
        for (let k = 1, edited = true; edited; k++) {
            const { config, path } = await vaultWith({ [DAY]: original });
            const execution = createCommandExecution();
            const { checkpoint } = execution;
            let calls = 0;

            execution.checkpoint = async () => {
                calls++;
                if (calls === k) {
                    const filePath = path(DAY);

                    await appendFile(filePath, edit);
                }

                await checkpoint();
            };

            const error = await diaryAppendTool(config, {
                records: [
                    {
                        date: '2026-11-18',
                        text: 'Record.',
                    },
                ],
            }, execution).then(() => undefined, (reason: unknown) => reason);
            const filePath = path(DAY);
            const content = await readFile(filePath, 'utf8');
            const withRecord = new RegExp(`^Morning\\n\\n${record('2026-11-18', 'Record\\.').source}\\n\\n${MARKER}\\n${calls >= k ? edit : ''}$`);

            edited = calls >= k;

            if (error === undefined) {
                outcomes.push('written');
                expect(content, `edit at checkpoint ${k}`).toMatch(withRecord);
            } else if (content === original + edit) {
                outcomes.push('conflict before the write');
                expect(error, `edit at checkpoint ${k}`).toMatchObject({ code: 'conflict' });
            } else {
                // The record was already written, and the check after the write found the edit: both stay.
                outcomes.push('conflict after the write');
                expect(error, `edit at checkpoint ${k}`).toMatchObject({ code: 'conflict' });
                expect(content, `edit at checkpoint ${k}`).toMatch(withRecord);
            }

            await vault?.remove();
            vault = undefined;
        }

        expect(outcomes).toContain('written');
        expect(outcomes).toContain('conflict before the write');
        expect(outcomes).toContain('conflict after the write');
    });

    it('returns the empty tracking items of the week before, of the record days and of today by the part of the day', async () => {
        // 10:30 in Madrid: the morning, so today lists only the morning items.
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-11-18T09:30:00Z'));

        try {
            const { config } = await vaultWith({
                ...TRACKING_DEFINITION_NOTES,
                [DAY]: dailyNoteWith('diary_check-shower:\ndiary_check-journal:\ndiary_score-mood:\n'),
                [OTHER_DAY]: dailyNoteWith('diary_check-shower: true\ndiary_check-journal:\ndiary_score-mood: 5\n'),
                'periodic/day/2026-11-10.md': dailyNoteWith('diary_check-journal:\n'),
                // Broken YAML in the week before is skipped and does not fail the append.
                'periodic/day/2026-11-15.md': dailyNoteWith('diary_check-journal: [\n'),
                'periodic/day/2026-11-01.md': dailyNoteWith('diary_check-journal:\n'),
                'periodic/day/2026-10-01.md': dailyNoteWith('diary_check-journal:\n'),
            });

            const result = await diaryAppendTool(config, {
                records: [
                    {
                        date: '2026-11-18',
                        text: 'Today.',
                    },
                    {
                        date: '2026-11-01',
                        text: 'Long ago.',
                    },
                ],
            });

            expect(result.tracking).toEqual({
                now: '2026-11-18T10:30',
                partOfDay: 'morning',
                days: [
                    {
                        date: '2026-11-01',
                        path: 'periodic/day/2026-11-01.md',
                        items: [JOURNAL],
                    },
                    {
                        date: '2026-11-17',
                        path: OTHER_DAY,
                        items: [JOURNAL],
                    },
                    {
                        date: '2026-11-18',
                        path: DAY,
                        items: [SHOWER],
                    },
                ],
            });
        } finally {
            vi.useRealTimers();
        }
    });

    it('rejects a record that contains an anchor line without writing', async () => {
        const { config, path } = await vaultWith({ [DAY]: `Text\n${MARKER}\n` });

        const diaryAppendResult = diaryAppendTool(config, {
            records: [
                {
                    date: '2026-11-18',
                    text: `First\n${MARKER}\nSecond`,
                },
            ],
        });

        await expect(diaryAppendResult).rejects.toMatchObject({ code: 'invalid_arguments' });
        const filePath = path(DAY);
        const fileContents = await readFile(filePath, 'utf8');

        expect(fileContents).toBe(`Text\n${MARKER}\n`);
    });

    it('refuses to write through a symlinked folder', async () => {
        const { config, path } = await vaultWith({ '.obsidian/day/2026-11-18.md': `${MARKER}\n` });

        const periodicPath = path('periodic');

        await mkdir(periodicPath);
        const dayPath = path('.obsidian/day');
        const dayPath2 = path('periodic/day');

        await symlink(dayPath, dayPath2);

        const diaryAppendResult = diaryAppendTool(config, {
            records: [
                {
                    date: '2026-11-18',
                    text: 'x',
                },
            ],
        });

        await expect(diaryAppendResult).rejects.toMatchObject({ code: 'forbidden_path' });
        const filePath = path('.obsidian/day/2026-11-18.md');
        const fileContents = await readFile(filePath, 'utf8');

        expect(fileContents).toBe(`${MARKER}\n`);
    });
});
