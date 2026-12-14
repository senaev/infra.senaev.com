import { readFile } from 'node:fs/promises';

import Fastify, { type FastifyInstance } from 'fastify';
import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { logger } from '../logger';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';
import { TRACKING_DEFINITION_NOTES, dailyNoteWith } from '../vault-tools/diaryTracking/diaryTracking.test-util';

import { registerDiaryScoresRoutes } from './registerDiaryScoresRoutes';

const DATE = '2026-11-18';
const DAY = `periodic/day/${DATE}.md`;

let vault: TestVault | undefined;
let server: FastifyInstance | undefined;
const watch = {
    track: vi.fn((_date: string) => Promise.resolve()),
    untrack: vi.fn((_date: string) => undefined),
};

async function serverWith(files: Record<string, string>) {
    vault = await createTestVault({
        ...TRACKING_DEFINITION_NOTES,
        ...files,
    });
    server = Fastify({ loggerInstance: logger });
    registerDiaryScoresRoutes(server, {
        config: vault.config,
        watch,
    });
    await server.ready();

    return { server };
}

function readDayNote(): Promise<string> {
    const absolutePath = vault?.path(DAY) ?? '';

    return readFile(absolutePath, 'utf8');
}

afterEach(async () => {
    await server?.close();
    await vault?.remove();
    server = undefined;
    vault = undefined;
    vi.clearAllMocks();
});

describe('GET /diary-scores', () => {
    it('lists the scores of the daily note with their values and the open message id, without the checks', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_check-shower: true\ndiary_score-mood:\ntelegram_diary_scores_message: 77\n'),
        });

        const response = await app.inject({
            method: 'GET',
            url: `/diary-scores?date=${DATE}`,
        });

        const body: unknown = response.json();

        expect(response.statusCode).toBe(200);
        expect(body).toEqual({
            date: DATE,
            messageId: 77,
            scores: [
                {
                    id: 'diary_score-mood',
                    name: 'Mood',
                    value: null,
                },
            ],
        });
    });

    it('gives no scores for a day without a daily note, or a daily note without the score', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_check-shower: true\n'),
        });

        const noScore = await app.inject({
            method: 'GET',
            url: `/diary-scores?date=${DATE}`,
        });
        const noNote = await app.inject({
            method: 'GET',
            url: '/diary-scores?date=2026-11-19',
        });

        const noScoreBody: unknown = noScore.json();
        const noNoteBody: unknown = noNote.json();

        expect(noScoreBody).toEqual({
            date: DATE,
            messageId: null,
            scores: [],
        });
        expect(noNoteBody).toEqual({
            date: '2026-11-19',
            messageId: null,
            scores: [],
        });
    });
});

describe('POST /diary-scores/value', () => {
    it('sets a score of the daily note', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_score-mood:\n'),
        });

        const response = await app.inject({
            method: 'POST',
            url: '/diary-scores/value',
            payload: {
                date: DATE,
                id: 'diary_score-mood',
                value: 8,
            },
        });
        const note = await readDayNote();

        expect(response.statusCode).toBe(204);
        expect(note).toContain('diary_score-mood: 8\n');
    });

    it('refuses a check, a score the day does not have and a value out of range, and writes nothing', async () => {
        const before = dailyNoteWith('diary_check-shower:\n');
        const { server: app } = await serverWith({ [DAY]: before });

        const check = await app.inject({
            method: 'POST',
            url: '/diary-scores/value',
            payload: {
                date: DATE,
                id: 'diary_check-shower',
                value: 1,
            },
        });
        const missing = await app.inject({
            method: 'POST',
            url: '/diary-scores/value',
            payload: {
                date: DATE,
                id: 'diary_score-mood',
                value: 5,
            },
        });
        const outOfRange = await app.inject({
            method: 'POST',
            url: '/diary-scores/value',
            payload: {
                date: DATE,
                id: 'diary_score-mood',
                value: 11,
            },
        });
        const note = await readDayNote();

        expect([
            check.statusCode,
            missing.statusCode,
            outOfRange.statusCode,
        ]).toEqual([
            400,
            400,
            400,
        ]);
        expect(note).toBe(before);
    });
});

describe('PUT /diary-scores/message', () => {
    it('keeps the message id in the daily note and starts watching it', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_score-mood:\n'),
        });

        const response = await app.inject({
            method: 'PUT',
            url: '/diary-scores/message',
            payload: {
                date: DATE,
                messageId: 77,
            },
        });
        const note = await readDayNote();

        expect(response.statusCode).toBe(204);
        const expected = dailyNoteWith('diary_score-mood:\ntelegram_diary_scores_message: 77\n');

        expect(note).toBe(expected);
        expect(watch.track).toHaveBeenCalledExactlyOnceWith(DATE);
    });

    it('removes the message id with null and stops watching the note', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_score-mood: 4\ntelegram_diary_scores_message: 77\n'),
        });

        const response = await app.inject({
            method: 'PUT',
            url: '/diary-scores/message',
            payload: {
                date: DATE,
                messageId: null,
            },
        });
        const note = await readDayNote();

        expect(response.statusCode).toBe(204);
        const expected = dailyNoteWith('diary_score-mood: 4\n');

        expect(note).toBe(expected);
        expect(watch.untrack).toHaveBeenCalledExactlyOnceWith(DATE);
    });

    it('answers 404 for a day without a daily note', async () => {
        const { server: app } = await serverWith({});

        const response = await app.inject({
            method: 'PUT',
            url: '/diary-scores/message',
            payload: {
                date: DATE,
                messageId: 77,
            },
        });

        expect(response.statusCode).toBe(404);
        expect(watch.track).not.toHaveBeenCalled();
    });
});
