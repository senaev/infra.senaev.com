import { readFile } from 'node:fs/promises';

import Fastify, { type FastifyInstance } from 'fastify';
import {
    afterEach, describe, expect, it,
} from 'vitest';

import { logger } from '../logger';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';
import { TRACKING_DEFINITION_NOTES, dailyNoteWith } from '../vault-tools/diaryTracking/diaryTracking.test-util';

import { registerDiaryTrackingItemsRoutes } from './registerDiaryTrackingItemsRoutes';

const DATE = '2026-11-18';
const DAY = `periodic/day/${DATE}.md`;

let vault: TestVault | undefined;
let server: FastifyInstance | undefined;

async function serverWith(files: Record<string, string>) {
    vault = await createTestVault({
        ...TRACKING_DEFINITION_NOTES,
        ...files,
    });
    server = Fastify({ loggerInstance: logger });
    registerDiaryTrackingItemsRoutes(server, vault.config);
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
});

describe('GET /diary-tracking-items', () => {
    it('lists the checks and then the scores of the daily note with their values, and the message id', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_check-senaev-shower: true\ndiary_score-senaev-mood:\ntelegram_diary_tracking_items_message-senaev: 77\n'),
        });

        const response = await app.inject({
            method: 'GET',
            url: `/diary-tracking-items?date=${DATE}&person=senaev`,
        });

        const body: unknown = response.json();

        expect(response.statusCode).toBe(200);
        expect(body).toEqual({
            date: DATE,
            messageId: 77,
            items: [
                {
                    id: 'diary_check-senaev-shower',
                    name: 'Shower',
                    kind: 'check',
                    value: true,
                },
                {
                    id: 'diary_score-senaev-mood',
                    name: 'Mood',
                    kind: 'score',
                    value: null,
                },
            ],
        });
    });

    it('gives no items for a day without a daily note, or a daily note without them', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('other: true\n'),
        });

        const noScore = await app.inject({
            method: 'GET',
            url: `/diary-tracking-items?date=${DATE}&person=senaev`,
        });
        const noNote = await app.inject({
            method: 'GET',
            url: '/diary-tracking-items?date=2026-11-19&person=senaev',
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

    it('requires the date and the person', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_score-senaev-mood:\n'),
        });

        const withoutDate = await app.inject({
            method: 'GET',
            url: '/diary-tracking-items?person=senaev',
        });
        const withoutPerson = await app.inject({
            method: 'GET',
            url: `/diary-tracking-items?date=${DATE}`,
        });

        expect(withoutDate.statusCode).toBe(400);
        expect(withoutPerson.statusCode).toBe(400);
    });

    it('gives the items and the message of the person only', async () => {
        const { server: app } = await serverWith({
            'habits/Mood.md': '---\ndiary_score: mood\ndiary_tracking-people: [senaev, wife]\n---\n# Mood\n',
            [DAY]: dailyNoteWith('diary_score-senaev-mood: 3\ndiary_score-wife-mood: 8\ntelegram_diary_tracking_items_message-senaev: 77\ntelegram_diary_tracking_items_message-wife: 78\n'),
        });

        const response = await app.inject({
            method: 'GET',
            url: `/diary-tracking-items?date=${DATE}&person=wife`,
        });

        const body: unknown = response.json();

        expect(body).toEqual({
            date: DATE,
            messageId: 78,
            items: [
                {
                    id: 'diary_score-wife-mood',
                    name: 'Mood',
                    kind: 'score',
                    value: 8,
                },
            ],
        });
    });
});

describe('GET /diary-tracking-items/explanation', () => {
    const notePath = 'metrics/Daily focus.md';
    const description = 'Rate how focused you felt throughout the day.';
    const keyQuestion = 'Which tasks held your [attention](https://example.com/focus)?';
    const guidance = '- Rate the whole day.';
    const ratings = Array.from({ length: 11 }, (_, value) => value === 0 ? '**No focus** \\| easily distracted.' : `Meaning of ${value}.`);
    const note = [
        '---',
        'diary_score: focus',
        '---',
        '',
        '# Daily focus',
        '',
        '## Description',
        '',
        description,
        '',
        '## Key question',
        '',
        keyQuestion,
        '',
        '## Ratings',
        '',
        'Score | Meaning',
        '--- | ---',
        ...ratings.map((meaning, value) => `${value} | ${meaning}`).reverse(),
        '',
        '## Guidance',
        '',
        guidance,
        '',
    ].join('\n');

    it.each([
        {
            format: 'plain Markdown',
            input: note,
            name: 'Daily focus',
        },
        {
            format: 'formatted headings and rating values',
            input: note.replace('# Daily focus', '# **Daily focus**')
                .replace('## Description', '## **Description**')
                .replace('## Key question', '## *Key* question')
                .replace('## Ratings', '## `Ratings`')
                .replace('Score | Meaning', '**Score** | Mean&#105;ng')
                .replace('7 | Meaning of 7.', '**7** | Meaning of 7.')
                .replace('5 | Meaning of 5.', '`5` | Meaning of 5.'),
            name: '**Daily focus**',
        },
    ])('finds the note by score id and returns the explanation for $format', async ({ input, name }) => {
        const { server: app } = await serverWith({
            [notePath]: input.replaceAll('\n', '\r\n'),
        });

        const response = await app.inject({
            method: 'GET',
            url: '/diary-tracking-items/explanation?id=diary_score-senaev-focus',
        });
        const body: unknown = response.json();

        expect(response.statusCode).toBe(200);
        expect(body).toEqual({
            kind: 'score',
            name,
            description,
            keyQuestion,
            ratings,
            guidance,
        });
    });

    it('returns 422 with only the first validation error and its location', async () => {
        const { server: app } = await serverWith({
            [notePath]: note.replace('4 | Meaning of 4.', '7 | Duplicate meaning.')
                .replace('6 | Meaning of 6.', '| 6 | |')
                .replace(guidance, 'Rate the whole day.'),
        });

        const response = await app.inject({
            method: 'GET',
            url: '/diary-tracking-items/explanation?id=diary_score-senaev-focus',
        });
        const body: unknown = response.json();

        expect(response.statusCode).toBe(422);
        expect(body).toEqual({
            status: 'error',
            code: 'invalid_item_note',
            message: 'Rating 6 has no meaning',
            notePath,
            line: 23,
        });
    });

    it.each([
        {
            find: '# Daily focus',
            replace: 'Daily focus',
            message: 'The note must start with a level-one title',
        },
        {
            find: description,
            replace: '',
            message: 'Description must contain a paragraph',
        },
        {
            find: '## Key question',
            replace: '## Prompt',
            message: 'The Key question section is missing',
        },
        {
            find: '## Ratings',
            replace: '## Ratings\n\n## Ratings',
            message: 'The Ratings section appears more than once',
        },
        {
            find: 'Score | Meaning',
            replace: 'Score | Description',
            message: 'The ratings table must have Score and Meaning columns',
        },
        {
            find: '10 | Meaning of 10.',
            replace: '**11** | Out of range.',
            message: 'A rating must be a whole number from 0 to 10',
        },
        {
            find: '10 | Meaning of 10.',
            replace: '10 | <!-- TODO: describe this rating -->',
            message: 'Rating 10 has no meaning',
        },
        {
            find: '4 | Meaning of 4.',
            replace: '7 | Duplicate meaning.',
            message: 'Rating 7 appears more than once',
        },
        {
            find: '4 | Meaning of 4.\n',
            replace: '',
            message: 'Rating 4 is missing',
        },
        {
            find: guidance,
            replace: 'Rate the whole day.',
            message: 'Guidance must contain at least one nonempty bullet',
        },
    ])('rejects a note when $message', async ({
        find, replace, message,
    }) => {
        const { server: app } = await serverWith({ [notePath]: note.replace(find, replace) });
        const response = await app.inject({
            method: 'GET',
            url: '/diary-tracking-items/explanation?id=diary_score-senaev-focus',
        });
        const body: unknown = response.json();

        expect(response.statusCode).toBe(422);
        expect(body).toMatchObject({
            notePath,
            message,
        });
    });

    it('finds the note by check id and returns its key question and criteria', async () => {
        const { server: app } = await serverWith({
            'habits/Shower.md': [
                '---\ndiary_check: shower\ndiary_tracking-section: morning\n---',
                '# 🚿 Shower',
                '## Key question\n\nDid I take a cold shower?',
                '## Criteria\n\n- Done: a shower that is **not hot**.',
            ].join('\n\n'),
        });

        const response = await app.inject({
            method: 'GET',
            url: '/diary-tracking-items/explanation?id=diary_check-senaev-shower',
        });
        const body: unknown = response.json();

        expect(response.statusCode).toBe(200);
        expect(body).toEqual({
            kind: 'check',
            name: '🚿 Shower',
            keyQuestion: 'Did I take a cold shower?',
            criteria: '- Done: a shower that is **not hot**.',
        });
    });

    it('returns 422 for a check note without the key question', async () => {
        const { server: app } = await serverWith({});

        const response = await app.inject({
            method: 'GET',
            url: '/diary-tracking-items/explanation?id=diary_check-senaev-shower',
        });
        const body: unknown = response.json();

        expect(response.statusCode).toBe(422);
        expect(body).toMatchObject({
            code: 'invalid_item_note',
            notePath: 'habits/Shower.md',
            message: 'The Key question section is missing',
        });
    });

    it.each([
        'diary_check-senaev-missing',
        'diary_score-senaev-missing',
    ])('returns 404 when %s does not identify a defined item', async (id) => {
        const { server: app } = await serverWith({});

        const response = await app.inject({
            method: 'GET',
            url: `/diary-tracking-items/explanation?id=${id}`,
        });

        expect(response.statusCode).toBe(404);
    });
});

describe('POST /diary-tracking-items/value', () => {
    it('sets a score of the daily note', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_score-senaev-mood:\n'),
        });

        const response = await app.inject({
            method: 'POST',
            url: '/diary-tracking-items/value',
            payload: {
                date: DATE,
                id: 'diary_score-senaev-mood',
                value: 8,
            },
        });
        const note = await readDayNote();

        expect(response.statusCode).toBe(204);
        expect(note).toContain('diary_score-senaev-mood: 8\n');
    });

    it('clears a score with null and keeps its property', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_score-senaev-mood: 8\n'),
        });

        const response = await app.inject({
            method: 'POST',
            url: '/diary-tracking-items/value',
            payload: {
                date: DATE,
                id: 'diary_score-senaev-mood',
                value: null,
            },
        });
        const note = await readDayNote();

        expect(response.statusCode).toBe(204);
        expect(note).toMatch(/^diary_score-senaev-mood:\s*$/m);
    });

    it.each([
        true,
        false,
    ])('sets a check of the daily note to %s', async (value) => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_check-senaev-shower:\n'),
        });

        const response = await app.inject({
            method: 'POST',
            url: '/diary-tracking-items/value',
            payload: {
                date: DATE,
                id: 'diary_check-senaev-shower',
                value,
            },
        });
        const note = await readDayNote();

        expect(response.statusCode).toBe(204);
        expect(note).toContain(`diary_check-senaev-shower: ${value}\n`);
    });

    it('refuses a number for a check, a score the day does not have and a value out of range, and writes nothing', async () => {
        const before = dailyNoteWith('diary_check-senaev-shower:\n');
        const { server: app } = await serverWith({ [DAY]: before });

        const check = await app.inject({
            method: 'POST',
            url: '/diary-tracking-items/value',
            payload: {
                date: DATE,
                id: 'diary_check-senaev-shower',
                value: 1,
            },
        });
        const missing = await app.inject({
            method: 'POST',
            url: '/diary-tracking-items/value',
            payload: {
                date: DATE,
                id: 'diary_score-senaev-mood',
                value: 5,
            },
        });
        const outOfRange = await app.inject({
            method: 'POST',
            url: '/diary-tracking-items/value',
            payload: {
                date: DATE,
                id: 'diary_score-senaev-mood',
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
    it('keeps the message id in the daily note', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_score-senaev-mood:\n'),
        });

        const response = await app.inject({
            method: 'PUT',
            url: '/diary-tracking-items/message',
            payload: {
                date: DATE,
                person: 'senaev',
                messageId: 77,
            },
        });
        const note = await readDayNote();

        expect(response.statusCode).toBe(204);
        const expected = dailyNoteWith('diary_score-senaev-mood:\ntelegram_diary_tracking_items_message-senaev: 77\n');

        expect(note).toBe(expected);
    });

    it('refuses to remove the message id: the message of a day is kept for good', async () => {
        const { server: app } = await serverWith({
            [DAY]: dailyNoteWith('diary_score-senaev-mood: 4\ntelegram_diary_tracking_items_message-senaev: 77\n'),
        });

        const response = await app.inject({
            method: 'PUT',
            url: '/diary-tracking-items/message',
            payload: {
                date: DATE,
                person: 'senaev',
                messageId: null,
            },
        });
        const note = await readDayNote();

        expect(response.statusCode).toBe(400);
        const expected = dailyNoteWith('diary_score-senaev-mood: 4\ntelegram_diary_tracking_items_message-senaev: 77\n');

        expect(note).toBe(expected);
    });

    it('answers 404 for a day without a daily note', async () => {
        const { server: app } = await serverWith({});

        const response = await app.inject({
            method: 'PUT',
            url: '/diary-tracking-items/message',
            payload: {
                date: DATE,
                person: 'senaev',
                messageId: 77,
            },
        });

        expect(response.statusCode).toBe(404);
    });
});
