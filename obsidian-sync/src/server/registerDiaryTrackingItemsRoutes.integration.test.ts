import { readFile } from 'node:fs/promises';

import Fastify, { type FastifyInstance } from 'fastify';
import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { logger } from '../logger';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';
import { TRACKING_DEFINITION_NOTES, dailyNoteWith } from '../vault-tools/diaryTracking/diaryTracking.test-util';
import type { DiaryTrackingItemsMessageWatch } from '../diary-tracking-items/watchDiaryTrackingItemsMessages';

import { registerDiaryTrackingItemsRoutes } from './registerDiaryTrackingItemsRoutes';

const DATE = '2026-11-18';
const DAY = `periodic/day/${DATE}.md`;

let vault: TestVault | undefined;
let server: FastifyInstance | undefined;
const watch = {
    track: vi.fn<DiaryTrackingItemsMessageWatch['track']>(),
};

async function serverWith(files: Record<string, string>) {
    vault = await createTestVault({
        ...TRACKING_DEFINITION_NOTES,
        ...files,
    });
    server = Fastify({ loggerInstance: logger });
    registerDiaryTrackingItemsRoutes(server, {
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

describe('GET /diary-tracking-items', () => {
    it('lists the scores of the daily note with their values and the message id, without the checks', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_check-shower: true\ndiary_score-mood:\ntelegram_diary_tracking_items_message: 77\n'),
        });

        const response = await app.inject({
            method: 'GET',
            url: `/diary-tracking-items?date=${DATE}`,
        });

        const body: unknown = response.json();

        expect(response.statusCode).toBe(200);
        expect(body).toEqual({
            date: DATE,
            messageId: 77,
            items: [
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
            url: `/diary-tracking-items?date=${DATE}`,
        });
        const noNote = await app.inject({
            method: 'GET',
            url: '/diary-tracking-items?date=2026-11-19',
        });

        const noScoreBody: unknown = noScore.json();
        const noNoteBody: unknown = noNote.json();

        expect(noScoreBody).toEqual({
            date: DATE,
            messageId: null,
            items: [],
        });
        expect(noNoteBody).toEqual({
            date: '2026-11-19',
            messageId: null,
            items: [],
        });
    });

    it('requires the date', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_score-mood:\n'),
        });

        const response = await app.inject({
            method: 'GET',
            url: '/diary-tracking-items',
        });

        expect(response.statusCode).toBe(400);
    });
});

describe('GET /diary-tracking-items/explanation', () => {
    it('returns the definition including the full rating scale and excludes its frontmatter', async () => {
        const scale = Array.from({ length: 11 }, (_, value) => `| ${value} | Meaning of ${value}. |`);
        const explanation = [
            '# Mood',
            '',
            'Rate your overall mood throughout the day.',
            '',
            '| Score | Meaning |',
            '| --- | --- |',
            ...scale,
        ].join('\n');
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_score-mood: 5\n'),
            'habits/Mood.md': `---\ndiary_score: mood\n---\n\n${explanation}\n`.replaceAll('\n', '\r\n'),
        });

        const response = await app.inject({
            method: 'GET',
            url: `/diary-tracking-items/explanation?date=${DATE}&id=diary_score-mood`,
        });
        const body: unknown = response.json();

        expect(response.statusCode).toBe(200);
        expect(body).toEqual({ markdown: explanation });
    });

    it.each([
        {
            id: 'diary_check-shower',
            frontmatter: 'diary_check-shower: true\n',
        },
        {
            id: 'diary_score-mood',
            frontmatter: 'diary_score-other:\n',
        },
    ])('does not return an explanation for $id with daily frontmatter $frontmatter', async ({ id, frontmatter }) => {
        const { server: app } = await serverWith({ [DAY]: dailyNoteWith(frontmatter) });

        const response = await app.inject({
            method: 'GET',
            url: `/diary-tracking-items/explanation?date=${DATE}&id=${id}`,
        });

        expect(response.statusCode).toBe(404);
    });
});

describe('POST /diary-tracking-items/value', () => {
    it('sets a score of the daily note', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_score-mood:\n'),
        });

        const response = await app.inject({
            method: 'POST',
            url: '/diary-tracking-items/value',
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
            url: '/diary-tracking-items/value',
            payload: {
                date: DATE,
                id: 'diary_check-shower',
                value: 1,
            },
        });
        const missing = await app.inject({
            method: 'POST',
            url: '/diary-tracking-items/value',
            payload: {
                date: DATE,
                id: 'diary_score-mood',
                value: 5,
            },
        });
        const outOfRange = await app.inject({
            method: 'POST',
            url: '/diary-tracking-items/value',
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

describe('PUT /diary-tracking-items/message', () => {
    it('keeps the message id in the daily note and starts watching it', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_score-mood:\n'),
        });

        const response = await app.inject({
            method: 'PUT',
            url: '/diary-tracking-items/message',
            payload: {
                date: DATE,
                messageId: 77,
            },
        });
        const note = await readDayNote();

        expect(response.statusCode).toBe(204);
        const expected = dailyNoteWith('diary_score-mood:\ntelegram_diary_tracking_items_message: 77\n');

        expect(note).toBe(expected);
        expect(watch.track).toHaveBeenCalledExactlyOnceWith(DATE);
    });

    it('refuses to remove the message id: the message of a day is kept for good', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_score-mood: 4\ntelegram_diary_tracking_items_message: 77\n'),
        });

        const response = await app.inject({
            method: 'PUT',
            url: '/diary-tracking-items/message',
            payload: {
                date: DATE,
                messageId: null,
            },
        });
        const note = await readDayNote();

        expect(response.statusCode).toBe(400);
        const expected = dailyNoteWith('diary_score-mood: 4\ntelegram_diary_tracking_items_message: 77\n');

        expect(note).toBe(expected);
    });

    it('answers 404 for a day without a daily note', async () => {
        const { server: app } = await serverWith({});

        const response = await app.inject({
            method: 'PUT',
            url: '/diary-tracking-items/message',
            payload: {
                date: DATE,
                messageId: 77,
            },
        });

        expect(response.statusCode).toBe(404);
        expect(watch.track).not.toHaveBeenCalled();
    });
});
