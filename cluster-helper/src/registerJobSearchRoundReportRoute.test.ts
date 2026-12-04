import Fastify from 'fastify';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { registerJobSearchRoundReportRoute } from './registerJobSearchRoundReportRoute';

vi.mock('./logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        },
    };
});

const sendTelegramMessage = vi.fn<(text: string) => Promise<unknown>>();
const addToRecommendationsLog = vi.fn<(report: { date: string; time: string; text: string }) => Promise<void>>();

let server: ReturnType<typeof Fastify>;

const answer = {
    apply: {
        title: 'nothing this round',
        text: 'No new position fits.',
    },
    followUps: [
        {
            title: '[[Career opportunities in Company B]]',
            text: 'Check your email.',
        },
    ],
    improveFramework: {
        title: 'nothing',
        text: 'No change.',
    },
    improveChances: {
        title: 'practice live coding',
        text: 'Company B asks for it.',
    },
};

const report = {
    date: '2026-11-25',
    time: '04:00',
    text: JSON.stringify(answer),
};

const formattedText = [
    '**Job search round, 2026-11-25**',
    '**1. Apply: nothing this round.** No new position fits.',
    '**2. Follow up: [[Career opportunities in Company B]].** Check your email.',
    '**3. Improve the framework: nothing.** No change.',
    '**4. Improve my chances: practice live coding.** Company B asks for it.',
    'Details: LLM Work Log, 2026-11-25 04:00 UTC',
].join('\n\n');

const formattedReport = {
    date: report.date,
    time: report.time,
    text: formattedText,
};

beforeEach(() => {
    sendTelegramMessage.mockReset().mockResolvedValue({ message_id: 1 });
    addToRecommendationsLog.mockReset().mockResolvedValue(undefined);
    server = Fastify();
    registerJobSearchRoundReportRoute(server, {
        sendTelegramMessage,
        addToRecommendationsLog,
    });
});

afterEach(async () => {
    await server.close();
});

function post(body: unknown) {
    return server.inject({
        method: 'POST',
        url: '/job-search/round-report',
        payload: body as Record<string, unknown>,
    });
}

describe('POST /job-search/round-report', () => {
    it('turns the JSON answer into a message, sends it with links as highlights and logs it with links unchanged', async () => {
        const response = await post(report);

        expect(response.statusCode).toBe(200);
        const body = response.json();

        expect(body).toEqual({ status: 'ok' });
        const telegramText = formattedText.replace('[[Career opportunities in Company B]]', '==Career opportunities in Company B==');

        expect(sendTelegramMessage).toHaveBeenCalledExactlyOnceWith(telegramText);
        expect(addToRecommendationsLog).toHaveBeenCalledExactlyOnceWith(formattedReport);
    });

    it('delivers an answer that is not the JSON as it came, after a warning', async () => {
        const response = await post({
            ...report,
            text: '**Job search round, 2026-11-25**',
        });

        expect(response.statusCode).toBe(200);
        const text = '⚠️ The round didn\'t answer with the structured JSON (the answer is not JSON), so this is its answer as it came.\n\n**Job search round, 2026-11-25**';

        expect(sendTelegramMessage).toHaveBeenCalledExactlyOnceWith(text);
        expect(addToRecommendationsLog).toHaveBeenCalledExactlyOnceWith({
            date: report.date,
            time: report.time,
            text,
        });
    });

    it('starts both deliveries without waiting for the other', async () => {
        const telegram = Promise.withResolvers<unknown>();

        sendTelegramMessage.mockReturnValue(telegram.promise);

        const pending = post(report);

        await vi.waitFor(() => {
            expect(addToRecommendationsLog).toHaveBeenCalledOnce();
        });
        expect(sendTelegramMessage).toHaveBeenCalledOnce();

        telegram.resolve({ message_id: 1 });
        expect((await pending).statusCode).toBe(200);
    });

    it('still sends the message when the log write fails, and answers 502 with the failed target', async () => {
        addToRecommendationsLog.mockRejectedValue(new Error('obsidian-sync is down'));

        const response = await post(report);

        expect(response.statusCode).toBe(502);
        const body = response.json();

        expect(body).toEqual({
            status: 'error',
            message: 'LLM Recommendations Log: obsidian-sync is down',
        });
        expect(sendTelegramMessage).toHaveBeenCalledOnce();
    });

    it('still writes the log when Telegram fails', async () => {
        sendTelegramMessage.mockRejectedValue(new Error('Telegram answered 500'));

        const response = await post(report);

        expect(response.statusCode).toBe(502);
        const body = response.json();

        expect(body).toEqual({
            status: 'error',
            message: 'Telegram: Telegram answered 500',
        });
        expect(addToRecommendationsLog).toHaveBeenCalledExactlyOnceWith(formattedReport);
    });

    it('names both targets when both fail', async () => {
        sendTelegramMessage.mockRejectedValue(new Error('a'));
        addToRecommendationsLog.mockRejectedValue(new Error('b'));

        const response = await post(report);

        expect(response.statusCode).toBe(502);
        const body = response.json();

        expect(body).toEqual({
            status: 'error',
            message: 'Telegram: a; LLM Recommendations Log: b',
        });
    });

    it('refuses a body without date, time and text, and delivers nothing', async () => {
        const response = await post({
            date: '2026-11-25',
            text: 'no time',
        });

        expect(response.statusCode).toBe(400);
        expect(sendTelegramMessage).not.toHaveBeenCalled();
        expect(addToRecommendationsLog).not.toHaveBeenCalled();
    });
});
