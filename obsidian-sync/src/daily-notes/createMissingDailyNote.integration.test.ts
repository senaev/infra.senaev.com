import { readFile } from 'node:fs/promises';

import {
    afterEach, describe, expect, it,
} from 'vitest';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { createMissingDailyNote } from '../daily-notes/createMissingDailyNote';
import { readDiaryTrackingItemsState } from '../diary-tracking-items/diaryTrackingItems';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';
import { TRACKING_DEFINITION_NOTES, dailyNoteWith } from '../vault-tools/diaryTracking/diaryTracking.test-util';

const DATE = '2026-11-18';
const DAY = `periodic/day/${DATE}.md`;

let vault: TestVault | undefined;

async function vaultWith(files: Record<string, string>) {
    vault = await createTestVault({
        ...TRACKING_DEFINITION_NOTES,
        ...files,
    });

    return vault;
}

function createNote(testVault: TestVault) {
    return createMissingDailyNote({
        config: testVault.config,
        date: DATE,
        execution: createCommandExecution(),
    });
}

function readDayNote(testVault: TestVault): Promise<string> {
    const absolutePath = testVault.path(DAY);

    return readFile(absolutePath, 'utf8');
}

afterEach(async () => {
    await vault?.remove();
    vault = undefined;
});

describe('createMissingDailyNote', () => {
    it('creates a missing daily note from the template, with the empty items of the day, once', async () => {
        const testVault = await vaultWith({});

        const first = await createNote(testVault);
        const created = await readDayNote(testVault);
        const second = await createNote(testVault);
        const afterSecond = await readDayNote(testVault);
        const state = await readDiaryTrackingItemsState({
            config: testVault.config,
            date: DATE,
            person: 'senaev',
            execution: createCommandExecution(),
        });

        expect(first).toBe(true);
        expect(second).toBe(false);
        expect(afterSecond).toBe(created);
        expect(state.items).toEqual([
            {
                id: 'diary_tracking-senaev-shower',
                kind: 'check',
                name: 'Shower',
                value: null,
            },
            {
                id: 'diary_tracking-senaev-journal',
                kind: 'check',
                name: 'Write the journal',
                value: null,
            },
            {
                id: 'diary_tracking-senaev-mood',
                kind: 'score',
                name: 'Mood',
                value: null,
            },
        ]);
    });

    it('gives a new daily note a value of each person of a score, and each person only their items', async () => {
        const testVault = await vaultWith({ 'habits/Mood.md': '---\ndiary_tracking-score: mood\ndiary_tracking-people: [senaev, wife]\n---\n# Mood\n' });

        await createNote(testVault);
        const created = await readDayNote(testVault);
        const readState = (person: string) => readDiaryTrackingItemsState({
            config: testVault.config,
            date: DATE,
            person,
            execution: createCommandExecution(),
        });
        const senaev = await readState('senaev');
        const wife = await readState('wife');
        const senaevIds = senaev.items.map(({ id }) => id);
        const wifeIds = wife.items.map(({ id }) => id);

        expect(created).toContain('\ndiary_tracking-senaev-mood:\ndiary_tracking-wife-mood:\n');
        expect(senaevIds).toEqual([
            'diary_tracking-senaev-shower',
            'diary_tracking-senaev-journal',
            'diary_tracking-senaev-mood',
        ]);
        expect(wifeIds).toEqual(['diary_tracking-wife-mood']);
    });

    it('keeps a daily note that has content as it is', async () => {
        const before = dailyNoteWith('diary_tracking-senaev-shower: true\n');
        const testVault = await vaultWith({ [DAY]: before });

        const response = await createNote(testVault);
        const note = await readDayNote(testVault);

        expect(response).toBe(false);
        expect(note).toBe(before);
    });
});
