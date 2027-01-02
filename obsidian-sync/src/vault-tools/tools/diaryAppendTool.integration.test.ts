import {
    mkdir, readFile, symlink, writeFile,
} from 'node:fs/promises';

import {
    afterEach, describe, expect, it, vi,
} from 'vitest';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import { withExclusiveFileWrite } from 'senaev-utils/src/files/withExclusiveFileWrite';

import { createTestVault, type TestVault } from '../createTestVault.test-util';
import {
    JOURNAL, SHOWER, TRACKING_DEFINITION_NOTES, dailyNoteWith,
} from '../diaryTracking/diaryTracking.test-util';

import { diaryAppendTool } from './diaryAppendTool';

const DAY = 'periodic/day/2026-11-18.md';
const OTHER_DAY = 'periodic/day/2026-11-17.md';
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
    it('writes the records of several days at the end of each daily note, in order', async () => {
        const { config, path } = await vaultWith({
            [DAY]: 'Morning\n',
            [OTHER_DAY]: 'Before\n',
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

        expect(day).toMatch(new RegExp(`^Morning\\n\\n${firstRecord('2026-11-18', 'Мы гуляли\\.').source}\\n\\n🎙️ Second\\. ✍️\\n$`));
        expect(other).toBe('Before\n\n🎙️ Yesterday.\n');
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

    it('creates a missing daily note with the properties from vault frontmatter and the record', async () => {
        const { config, path } = await vaultWith({ 'habits/Shower.md': '---\ndiary_tracking-check: shower\ndiary_tracking-people: [senaev]\ndiary_tracking-section: morning\n---\n' });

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
        expect(content).toMatch(new RegExp(`^---\\ndiary_tracking-senaev-shower:\\n---\\n\\n${record('2026-11-18', 'Мы гуляли\\.').source}\\n$`));
    });

    it('fills a blank existing daily note from the template', async () => {
        const { config, path } = await vaultWith({
            [DAY]: '\n',
            'scores/Mood.md': '---\ndiary_tracking-score: mood\ndiary_tracking-people: [senaev]\n---\n',
        });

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

        expect(fileContents).toMatch(new RegExp(`^---\\ndiary_tracking-senaev-mood:\\n---\\n\\n${record('2026-11-18', 'x').source}\\n$`));
    });

    it('fails without writing anything when a record would not be valid text', async () => {
        const { config, path } = await vaultWith({
            [DAY]: 'Text\n',
            [OTHER_DAY]: 'Other\n',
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

        expect(dayContents).toBe('Text\n');
    });

    it('waits for another write of the note, and keeps its text', async () => {
        const { config, path } = await vaultWith({ [DAY]: 'Text\n' });
        const dayPath = path(DAY);
        const gate = Promise.withResolvers<void>();
        const otherWrite = withExclusiveFileWrite({
            path: dayPath,
            execution: createCommandExecution(),
            run: async () => {
                await gate.promise;
                await writeFile(dayPath, 'Edited\n');
            },
        });
        const appending = diaryAppendTool(config, {
            records: [
                {
                    date: '2026-11-18',
                    text: 'x',
                },
            ],
        });

        gate.resolve();
        await otherWrite;
        await appending;
        const dayContents = await readFile(dayPath, 'utf8');
        const newRecord = record('2026-11-18', 'x');

        expect(dayContents).toMatch(/^Edited\n/);
        expect(dayContents).toMatch(newRecord);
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
        // The other writer saves its edit at the k-th checkpoint of the call, so every gap between
        // the read of the plan and the write is covered. An edit before the plan is read is kept with
        // the record; after it, one of the two writers gets a conflict.
        const original = 'Morning\n';
        const edit = 'Edited in Obsidian\n';
        const recordPattern = `\\n${record('2026-11-18', 'Record\\.').source}\\n`;
        const outcomes = new Set<string>();

        // Until a call ends before its k-th checkpoint, so the edit lands in every gap, also after the write.
        for (let k = 1, edited = true; edited; k++) {
            const { config, path } = await vaultWith({ [DAY]: original });
            const execution = createCommandExecution();
            const { checkpoint } = execution;
            const edits: Promise<string>[] = [];
            let calls = 0;

            execution.checkpoint = async () => {
                calls++;
                if (calls === k) {
                    const saving = config.files.write({
                        writes: [
                            {
                                operation: 'replace',
                                path: DAY,
                                content: Buffer.from(original + edit),
                                expectedHash: hashContent(original),
                            },
                        ],
                        execution: createCommandExecution(),
                    }).then(() => 'saved', () => 'conflict');

                    // Not awaited here: the edit waits until the call has read the note.
                    edits.push(saving);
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
            const [editOutcome] = await Promise.all(edits);
            const filePath = path(DAY);
            const content = await readFile(filePath, 'utf8');

            edited = calls >= k;

            if (error === undefined) {
                const savedEdit = editOutcome === 'saved' ? edit : '';

                outcomes.add(`record saved, edit ${editOutcome}`);
                expect(content, `edit at checkpoint ${k}`).toMatch(new RegExp(`^Morning\\n${savedEdit}${recordPattern}$`));
            } else {
                outcomes.add(`record conflict, edit ${editOutcome}`);
                expect(error, `edit at checkpoint ${k}`).toMatchObject({ code: 'conflict' });
                expect(content, `edit at checkpoint ${k}`).toBe(original + edit);
            }

            await vault?.remove();
            vault = undefined;
        }

        const sortedOutcomes = [...outcomes].sort();

        expect(sortedOutcomes).toEqual([
            'record conflict, edit saved',
            'record saved, edit conflict',
            'record saved, edit saved',
            'record saved, edit undefined',
        ]);
    });

    it('writes no note when one of them changed after it was read', async () => {
        const { config, path } = await vaultWith({
            [DAY]: 'Text\n',
            [OTHER_DAY]: 'Other\n',
        });
        const dayPath = path(DAY);
        const otherDayPath = path(OTHER_DAY);
        const write = config.files.write.bind(config.files);

        vi.spyOn(config.files, 'write').mockImplementation(async (options) => {
            await write({
                writes: [
                    {
                        operation: 'replace',
                        path: OTHER_DAY,
                        content: Buffer.from('Other\nEdited in Obsidian\n'),
                        expectedHash: hashContent('Other\n'),
                    },
                ],
                execution: createCommandExecution(),
            });
            await write(options);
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
        const dayContents = await readFile(dayPath, 'utf8');
        const otherDayContents = await readFile(otherDayPath, 'utf8');

        expect(dayContents).toBe('Text\n');
        expect(otherDayContents).toBe('Other\nEdited in Obsidian\n');
    });

    it('returns the empty tracking items of the week before, of the record days and of today by the part of the day', async () => {
        // 10:30 in Madrid: the morning, so today lists only the morning items.
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-11-18T09:30:00Z'));

        try {
            const { config } = await vaultWith({
                ...TRACKING_DEFINITION_NOTES,
                [DAY]: dailyNoteWith('diary_tracking-senaev-shower:\ndiary_tracking-senaev-journal:\ndiary_tracking-senaev-mood:\n'),
                [OTHER_DAY]: dailyNoteWith('diary_tracking-senaev-shower: true\ndiary_tracking-senaev-journal:\ndiary_tracking-senaev-mood: 5\n'),
                'periodic/day/2026-11-10.md': dailyNoteWith('diary_tracking-senaev-journal:\n'),
                // Broken YAML in the week before is skipped and does not fail the append.
                'periodic/day/2026-11-15.md': dailyNoteWith('diary_tracking-senaev-journal: [\n'),
                'periodic/day/2026-11-01.md': dailyNoteWith('diary_tracking-senaev-journal:\n'),
                'periodic/day/2026-10-01.md': dailyNoteWith('diary_tracking-senaev-journal:\n'),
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

    it('refuses to write through a symlinked folder', async () => {
        const { config, path } = await vaultWith({ '.obsidian/day/2026-11-18.md': 'Text\n' });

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

        expect(fileContents).toBe('Text\n');
    });
});
