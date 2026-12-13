import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createJobSearchRoundMessage, deliverJobSearchRoundReport } from './deliverJobSearchRoundReport';

vi.mock('../logger', () => {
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

const targets = {
    sendTelegramMessage,
    addToRecommendationsLog,
};

const report = {
    date: '2026-11-25',
    time: '04:00',
    text: '**2. Follow up: [[Career opportunities in Company B]].** Check your email.',
};

beforeEach(() => {
    sendTelegramMessage.mockReset().mockResolvedValue({ message_id: 1 });
    addToRecommendationsLog.mockReset().mockResolvedValue(undefined);
});

const RUN = {
    date: '2026-11-25',
    time: '04:00',
    engine: 'Claude Code',
} as const;

describe('createJobSearchRoundMessage', () => {
    it('formats the JSON answer', () => {
        const answer = JSON.stringify({
            apply: {
                title: 'nothing this round',
                text: 'No new position fits.',
            },
            improveFramework: {
                title: 'nothing',
                text: 'No change.',
            },
            improveChances: {
                title: 'practice live coding',
                text: 'Company B asks for it.',
            },
        });
        const message = createJobSearchRoundMessage(answer, RUN);
        const paragraphs = message.split('\n\n');

        expect(paragraphs).toEqual([
            '**Job search round, 2026-11-25 (Claude Code)**',
            '### Apply: nothing this round',
            'No new position fits.',
            '### Follow up',
            'Nothing is due in the next three days.',
            '### Improve the framework: nothing',
            'No change.',
            '### Improve my chances: practice live coding',
            'Company B asks for it.',
            'Details: LLM Work Log, 2026-11-25 04:00 UTC',
        ]);
    });

    it('keeps an answer that is not the JSON, after a warning', () => {
        const message = createJobSearchRoundMessage('**Job search round, 2026-11-25**', RUN);

        expect(message).toBe('⚠️ The round in Claude Code didn\'t answer with the structured JSON (the answer is not JSON), so this is its answer as it came.\n\n**Job search round, 2026-11-25**');
    });
});

describe('deliverJobSearchRoundReport', () => {
    it('sends the message with links as highlights and logs it with links unchanged', async () => {
        const failures = await deliverJobSearchRoundReport(report, targets);

        expect(failures).toEqual([]);
        expect(sendTelegramMessage).toHaveBeenCalledExactlyOnceWith('**2. Follow up: ==Career opportunities in Company B==.** Check your email.');
        expect(addToRecommendationsLog).toHaveBeenCalledExactlyOnceWith(report);
    });

    it('starts both deliveries without waiting for the other', async () => {
        const telegram = Promise.withResolvers<unknown>();

        sendTelegramMessage.mockReturnValue(telegram.promise);

        const pending = deliverJobSearchRoundReport(report, targets);

        await vi.waitFor(() => {
            expect(addToRecommendationsLog).toHaveBeenCalledOnce();
        });
        expect(sendTelegramMessage).toHaveBeenCalledOnce();

        telegram.resolve({ message_id: 1 });
        expect(await pending).toEqual([]);
    });

    it('still sends the message when the log write fails, and names the failed target', async () => {
        addToRecommendationsLog.mockRejectedValue(new Error('obsidian-sync is down'));

        const failures = await deliverJobSearchRoundReport(report, targets);

        expect(failures).toEqual(['LLM Recommendations Log: obsidian-sync is down']);
        expect(sendTelegramMessage).toHaveBeenCalledOnce();
    });

    it('still writes the log when Telegram fails, and names both targets when both fail', async () => {
        sendTelegramMessage.mockRejectedValue(new Error('a'));

        const telegramFailures = await deliverJobSearchRoundReport(report, targets);

        expect(telegramFailures).toEqual(['Telegram: a']);
        expect(addToRecommendationsLog).toHaveBeenCalledExactlyOnceWith(report);

        addToRecommendationsLog.mockRejectedValue(new Error('b'));

        const bothFailures = await deliverJobSearchRoundReport(report, targets);

        expect(bothFailures).toEqual([
            'Telegram: a',
            'LLM Recommendations Log: b',
        ]);
    });
});
