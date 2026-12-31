import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import type { LlmProvider } from '../llm/llmProviders';

import { createJobSearchRound, createJobSearchRoundPrompt } from './jobSearchRound';
import { JOB_SEARCH_ROUND_ANSWER_FORMAT, JOB_SEARCH_ROUND_ANSWER_SCHEMA } from './jobSearchRoundAnswer';

vi.mock('../logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        },
    };
});

const ANSWER = JSON.stringify({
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

function createMessage(engine: string) {
    return [
        `**Job search round, 2026-12-04 (${engine})**`,
        '### Apply: nothing this round',
        'No new position fits.',
        '### Follow up',
        'Nothing is due in the next three days.',
        '### Improve the framework: nothing',
        'No change.',
        '### Improve my chances: practice live coding',
        'Company B asks for it.',
        'Details: LLM Work Log, 2026-12-04 04:00 UTC',
    ].join('\n\n');
}

/** Only the name: the error can quote the answer, so it goes only to the logs. */
const CLAUDE_FAILED = '**⚠️ Claude Code failed.** The error is in the cluster-helper logs.';

const PROMPT = createJobSearchRoundPrompt({
    date: '2026-12-04',
    time: '04:00',
});

const claude = {
    name: 'Claude Code',
    requestJson: vi.fn<LlmProvider['requestJson']>(),
};
const codex = {
    name: 'Codex',
    requestJson: vi.fn<LlmProvider['requestJson']>(),
};
const sendTelegramMessage = vi.fn<(text: string) => Promise<unknown>>();
const addToRecommendationsLog = vi.fn<(report: { date: string; time: string; text: string }) => Promise<void>>();
const notify = vi.fn<(text: string) => Promise<unknown>>();

function createRound() {
    return createJobSearchRound({
        providers: [
            claude,
            codex,
        ],
        targets: {
            sendTelegramMessage,
            addToRecommendationsLog,
        },
        notify,
    });
}

/** Starts a round and waits until it has ended and been reported. */
async function runRound() {
    const round = createRound();

    await round.start();
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-04T04:00:12Z'));
    claude.requestJson.mockReset().mockResolvedValue(ANSWER);
    codex.requestJson.mockReset().mockResolvedValue(ANSWER);
    sendTelegramMessage.mockReset().mockResolvedValue({ message_id: 1 });
    addToRecommendationsLog.mockReset().mockResolvedValue(undefined);
    notify.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('createJobSearchRoundPrompt', () => {
    it('gives the time of the round and the answer format, the same for every provider', () => {
        expect(PROMPT).toBe(`Read the note "LLM Job Search Playbook" in the Obsidian vault with the obsidian MCP tools, and do one round exactly as it says. It is now 2026-12-04 04:00 UTC.\n\n${JOB_SEARCH_ROUND_ANSWER_FORMAT}`);
    });
});

describe('createJobSearchRound', () => {
    it('runs the prompt with tools and the answer schema in the first provider and delivers the formatted answer', async () => {
        await runRound();

        const message = createMessage('Claude Code');
        const anySignal = expect.any(AbortSignal);

        expect(claude.requestJson).toHaveBeenCalledExactlyOnceWith({
            messages: [
                {
                    role: 'user',
                    content: PROMPT,
                },
            ],
            jsonSchema: {
                name: 'job_search_round_answer',
                schema: JOB_SEARCH_ROUND_ANSWER_SCHEMA,
            },
            timeoutMs: 61 * 60 * 1000,
            toolsEnabled: true,
            signal: anySignal,
        });
        expect(codex.requestJson).not.toHaveBeenCalled();
        expect(sendTelegramMessage).toHaveBeenCalledExactlyOnceWith(message);
        expect(addToRecommendationsLog).toHaveBeenCalledExactlyOnceWith({
            date: '2026-12-04',
            time: '04:00',
            text: message,
        });
        expect(notify).not.toHaveBeenCalled();
    });

    it('runs the round in the next provider on any failure, and puts the failure on top of the message', async () => {
        claude.requestJson.mockRejectedValue(new Error('not logged in'));

        await runRound();

        const codexMessage = createMessage('Codex');

        expect(sendTelegramMessage).toHaveBeenCalledExactlyOnceWith(`${CLAUDE_FAILED}\n\n${codexMessage}`);
        expect(notify).not.toHaveBeenCalled();
    });

    it('runs the round in the next provider when the answer does not match the schema', async () => {
        claude.requestJson.mockResolvedValue('{}');

        await runRound();

        const codexMessage = createMessage('Codex');

        expect(sendTelegramMessage).toHaveBeenCalledExactlyOnceWith(`${CLAUDE_FAILED}\n\n${codexMessage}`);
    });

    it('reports which providers failed, without their errors, when all of them fail', async () => {
        claude.requestJson.mockRejectedValue(new Error('Company A is not JSON'));
        codex.requestJson.mockRejectedValue(new Error('usage limit'));

        await runRound();

        expect(sendTelegramMessage).not.toHaveBeenCalled();
        expect(notify).toHaveBeenCalledExactlyOnceWith('⚠️ Failed to run the job search round: Claude Code, Codex failed; the errors are in the cluster-helper logs');
    });

    it('reports a partial delivery', async () => {
        addToRecommendationsLog.mockRejectedValue(new Error('obsidian-sync is down'));

        await runRound();

        expect(sendTelegramMessage).toHaveBeenCalledOnce();
        expect(notify).toHaveBeenCalledExactlyOnceWith('⚠️ Failed to run the job search round: delivered only in part: LLM Recommendations Log: obsidian-sync is down');
    });

    it('runs one round at a time', async () => {
        const run = Promise.withResolvers<string>();

        claude.requestJson.mockReturnValue(run.promise);

        const round = createRound();
        const first = round.start();
        const second = round.start();

        expect(first).toBeInstanceOf(Promise);
        expect(second).toBeUndefined();

        run.resolve(ANSWER);
        await first;
        expect(sendTelegramMessage).toHaveBeenCalledOnce();

        const next = round.start();

        expect(next).toBeInstanceOf(Promise);
        await next;
    });

    it('on stop, aborts the running round, asks no other provider and reports it once', async () => {
        claude.requestJson.mockImplementation(({ signal }) => new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(signal.reason));
        }));

        const round = createRound();

        round.start();
        await round.stop();

        expect(codex.requestJson).not.toHaveBeenCalled();
        expect(notify).toHaveBeenCalledExactlyOnceWith('⚠️ The job search round was stopped by a restart of cluster-helper. The next one starts on schedule, or start it in n8n.');
        expect(sendTelegramMessage).not.toHaveBeenCalled();
    });

    it('on stop without a round, does nothing', async () => {
        const round = createRound();

        await round.stop();

        expect(notify).not.toHaveBeenCalled();
    });
});
