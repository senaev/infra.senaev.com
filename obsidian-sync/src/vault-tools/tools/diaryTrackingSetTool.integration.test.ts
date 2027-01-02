import { readFile } from 'node:fs/promises';

import {
    afterEach, describe, expect, it,
} from 'vitest';

import { createTestVault, type TestVault } from '../createTestVault.test-util';
import { TRACKING_DEFINITION_NOTES, dailyNoteWith } from '../diaryTracking/diaryTracking.test-util';

import { diaryTrackingSetTool } from './diaryTrackingSetTool';

const DAY = 'periodic/day/2026-11-18.md';
const OTHER_DAY = 'periodic/day/2026-11-17.md';

let vault: TestVault | undefined;

async function vaultWith(files: Record<string, string>): Promise<TestVault> {
    vault = await createTestVault({
        ...TRACKING_DEFINITION_NOTES,
        ...files,
    });

    return vault;
}

afterEach(async () => {
    await vault?.remove();
    vault = undefined;
});

describe('diaryTrackingSetTool', () => {
    it('sets checks and scores of several days, empties with null and lists only real changes', async () => {
        const { config, path } = await vaultWith({
            [DAY]: dailyNoteWith('diary_tracking-senaev-shower:\ndiary_tracking-senaev-journal: true\ndiary_tracking-senaev-mood:\n'),
            [OTHER_DAY]: dailyNoteWith('diary_tracking-senaev-shower: true\n'),
        });

        const result = await diaryTrackingSetTool(config, {
            values: [
                {
                    date: '2026-11-18',
                    id: 'diary_tracking-senaev-shower',
                    value: false,
                },
                {
                    date: '2026-11-18',
                    id: 'diary_tracking-senaev-journal',
                    value: null,
                },
                {
                    date: '2026-11-18',
                    id: 'diary_tracking-senaev-mood',
                    value: 7,
                },
                {
                    date: '2026-11-17',
                    id: 'diary_tracking-senaev-shower',
                    value: true,
                },
            ],
        });

        const dayPath = path(DAY);
        const otherDayPath = path(OTHER_DAY);
        const day = await readFile(dayPath, 'utf8');
        const otherDay = await readFile(otherDayPath, 'utf8');
        const [first] = result.notes;

        const expectedDay = dailyNoteWith('diary_tracking-senaev-shower: false\ndiary_tracking-senaev-journal:\ndiary_tracking-senaev-mood: 7\n');
        const expectedOtherDay = dailyNoteWith('diary_tracking-senaev-shower: true\n');

        expect(day).toBe(expectedDay);
        expect(otherDay).toBe(expectedOtherDay);
        expect(first?.diff).toContain('+diary_tracking-senaev-mood: 7');
        expect(result.notes).toMatchObject([
            {
                date: '2026-11-18',
                path: DAY,
                changes: [
                    {
                        id: 'diary_tracking-senaev-shower',
                        name: 'Shower',
                        before: null,
                        after: false,
                    },
                    {
                        id: 'diary_tracking-senaev-journal',
                        name: 'Write the journal',
                        before: true,
                        after: null,
                    },
                    {
                        id: 'diary_tracking-senaev-mood',
                        name: 'Mood',
                        before: null,
                        after: 7,
                    },
                ],
            },
            {
                date: '2026-11-17',
                path: OTHER_DAY,
                changes: [],
                diff: `--- a/${OTHER_DAY}\n+++ b/${OTHER_DAY}\n`,
            },
        ]);
    });

    it('sets a repeated property to the new value and keeps it once', async () => {
        const { config, path } = await vaultWith({ [DAY]: dailyNoteWith('diary_tracking-senaev-shower: false\ndiary_tracking-senaev-mood:\ndiary_tracking-senaev-shower: true\n') });

        const result = await diaryTrackingSetTool(config, {
            values: [
                {
                    date: '2026-11-18',
                    id: 'diary_tracking-senaev-shower',
                    value: false,
                },
            ],
        });

        const dayPath = path(DAY);
        const day = await readFile(dayPath, 'utf8');
        const expectedDay = dailyNoteWith('diary_tracking-senaev-mood:\ndiary_tracking-senaev-shower: false\n');

        expect(day).toBe(expectedDay);
        expect(result.notes[0]?.changes).toEqual([
            {
                id: 'diary_tracking-senaev-shower',
                name: 'Shower',
                before: true,
                after: false,
            },
        ]);
    });

    it('writes nothing when one value cannot be set', async () => {
        const content = dailyNoteWith('diary_tracking-senaev-shower:\ndiary_tracking-senaev-mood:\n');
        const { config, path } = await vaultWith({ [DAY]: content });
        const cases: [string, boolean | number | null, string][] = [
            [
                'diary_tracking-senaev-mood',
                11,
                '2026-11-18',
            ],
            [
                'diary_tracking-senaev-journal',
                true,
                '2026-11-18',
            ],
            [
                'diary_tracking-senaev-unknown',
                true,
                '2026-11-18',
            ],
            [
                'diary_tracking-senaev-shower',
                false,
                '2026-11-16',
            ],
            [
                'diary_tracking-senaev-shower',
                false,
                '2026-11-18',
            ],
        ];
        const errors: unknown[] = [];

        for (const [
            id,
            value,
            date,
        ] of cases) {
            const call = diaryTrackingSetTool(config, {
                values: [
                    {
                        date: '2026-11-18',
                        id: 'diary_tracking-senaev-shower',
                        value: true,
                    },
                    {
                        date,
                        id,
                        value,
                    },
                ],
            });

            const error = await call.then(() => null, (reason: unknown) => reason);

            errors.push(error);
        }

        const dayPath = path(DAY);
        const day = await readFile(dayPath, 'utf8');

        expect(errors).toMatchObject([
            {
                code: 'invalid_arguments',
                message: '"diary_tracking-senaev-mood" of 2026-11-18: a score takes a whole number from 0 to 10, or null',
            },
            { message: 'The daily note of 2026-11-18 has no "diary_tracking-senaev-journal": it was not expected that day' },
            { message: '"diary_tracking-senaev-unknown" of 2026-11-18 is not a diary check or score' },
            { code: 'not_found' },
            { message: '"diary_tracking-senaev-shower" of 2026-11-18 is given twice' },
        ]);
        expect(day).toBe(content);
    });
});
