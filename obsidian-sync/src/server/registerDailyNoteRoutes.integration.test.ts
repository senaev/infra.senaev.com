import { readFile } from 'node:fs/promises';

import Fastify, { type FastifyInstance } from 'fastify';
import {
    afterEach, describe, expect, it,
} from 'vitest';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { logger } from '../logger';
import { readDiaryTrackingItemsState } from '../diary-tracking-items/diaryTrackingItems';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';
import { TRACKING_DEFINITION_NOTES, dailyNoteWith } from '../vault-tools/diaryTracking/diaryTracking.test-util';

import { registerDailyNoteRoutes } from './registerDailyNoteRoutes';

const DATE = '2026-11-18';
const DAY = `periodic/day/${DATE}.md`;

let vault: TestVault | undefined;
let server: FastifyInstance | undefined;

async function serverWith(files: Record<string, string>) {
    const testVault = await createTestVault({
        ...TRACKING_DEFINITION_NOTES,
        ...files,
    });
    const app = Fastify({ loggerInstance: logger });

    vault = testVault;
    server = app;
    registerDailyNoteRoutes(app, testVault.config);
    await app.ready();

    return {
        app,
        testVault,
    };
}

function createNote(app: FastifyInstance, date: unknown) {
    return app.inject({
        method: 'POST',
        url: '/daily-notes',
        payload: { date },
    });
}

function readDayNote(testVault: TestVault): Promise<string> {
    const absolutePath = testVault.path(DAY);

    return readFile(absolutePath, 'utf8');
}

afterEach(async () => {
    await server?.close();
    await vault?.remove();
    server = undefined;
    vault = undefined;
});

describe('POST /daily-notes', () => {
    it('creates a missing daily note from the template, with the empty items of the day, once', async () => {
        const { app, testVault } = await serverWith({});

        const first = await createNote(app, DATE);
        const created = await readDayNote(testVault);
        const second = await createNote(app, DATE);
        const afterSecond = await readDayNote(testVault);
        const state = await readDiaryTrackingItemsState({
            config: testVault.config,
            date: DATE,
            person: 'senaev',
            execution: createCommandExecution(),
        });

        const firstBody: unknown = first.json();
        const secondBody: unknown = second.json();

        expect(firstBody).toEqual({ created: true });
        expect(secondBody).toEqual({ created: false });
        expect(afterSecond).toBe(created);
        expect(state.items).toEqual([
            {
                id: 'diary_check-senaev-shower',
                kind: 'check',
                name: 'Shower',
                value: null,
            },
            {
                id: 'diary_check-senaev-journal',
                kind: 'check',
                name: 'Write the journal',
                value: null,
            },
            {
                id: 'diary_score-senaev-mood',
                kind: 'score',
                name: 'Mood',
                value: null,
            },
        ]);
    });

    it('gives a new daily note a value of each person of a score, and each person only their items', async () => {
        const { app, testVault } = await serverWith({ 'habits/Mood.md': '---\ndiary_score: mood\ndiary_tracking-people: [senaev, wife]\n---\n# Mood\n' });

        await createNote(app, DATE);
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

        expect(created).toContain('\ndiary_score-senaev-mood:\ndiary_score-wife-mood:\n');
        expect(senaevIds).toEqual([
            'diary_check-senaev-shower',
            'diary_check-senaev-journal',
            'diary_score-senaev-mood',
        ]);
        expect(wifeIds).toEqual(['diary_score-wife-mood']);
    });

    it('keeps a daily note that has content as it is', async () => {
        const before = dailyNoteWith('diary_check-senaev-shower: true\n');
        const { app, testVault } = await serverWith({ [DAY]: before });

        const response = await createNote(app, DATE);
        const note = await readDayNote(testVault);

        const body: unknown = response.json();

        expect(body).toEqual({ created: false });
        expect(note).toBe(before);
    });

    it('requires the date', async () => {
        const { app } = await serverWith({});

        const response = await createNote(app, 'today');

        expect(response.statusCode).toBe(400);
    });
});
