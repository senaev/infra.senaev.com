import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createJobSearchRound, createJobSearchRoundPrompt } from './jobSearchRound';
import {
    JOB_SEARCH_ROUND_ANSWER_FORMAT, JOB_SEARCH_ROUND_ANSWER_SCHEMA, type JobSearchRoundEngine,
} from './jobSearchRoundAnswer';
import type { PromptApi, PromptApiResult } from './promptApi';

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

const MESSAGE = createMessage('Claude Code');

function createRequest(engine: JobSearchRoundEngine) {
    return {
        prompt: createJobSearchRoundPrompt({
            date: '2026-12-04',
            time: '04:00',
            engine,
        }),
        jsonSchema: JOB_SEARCH_ROUND_ANSWER_SCHEMA,
        withoutTools: false,
    };
}

const REQUEST = createRequest('Claude Code');

const claude = vi.fn<PromptApi>();
const codex = vi.fn<PromptApi>();
const sendTelegramMessage = vi.fn<(text: string) => Promise<unknown>>();
const addToRecommendationsLog = vi.fn<(report: { date: string; time: string; text: string }) => Promise<void>>();
const notify = vi.fn<(text: string) => Promise<unknown>>();

function createRound() {
    return createJobSearchRound({
        claude,
        codex,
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

const OK: PromptApiResult = {
    ok: true,
    result: ANSWER,
};

const ANY_SIGNAL = expect.any(AbortSignal);

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-04T04:00:12Z'));
    claude.mockReset().mockResolvedValue(OK);
    codex.mockReset().mockResolvedValue(OK);
    sendTelegramMessage.mockReset().mockResolvedValue({ message_id: 1 });
    addToRecommendationsLog.mockReset().mockResolvedValue(undefined);
    notify.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('createJobSearchRoundPrompt', () => {
    it('gives the time and the engine of the round and the answer format', () => {
        expect(REQUEST.prompt).toBe(`Read the note "LLM Job Search Playbook" in the Obsidian vault with the obsidian MCP tools, and do one round exactly as it says. It is now 2026-12-04 04:00 UTC. This round runs in Claude Code.\n\n${JOB_SEARCH_ROUND_ANSWER_FORMAT}`);
    });
});

describe('createJobSearchRound', () => {
    it('runs the prompt with the answer schema in Claude Code and delivers the formatted answer', async () => {
        await runRound();

        expect(claude).toHaveBeenCalledExactlyOnceWith(REQUEST, ANY_SIGNAL);
        expect(codex).not.toHaveBeenCalled();
        expect(sendTelegramMessage).toHaveBeenCalledExactlyOnceWith(MESSAGE);
        expect(addToRecommendationsLog).toHaveBeenCalledExactlyOnceWith({
            date: '2026-12-04',
            time: '04:00',
            text: MESSAGE,
        });
        expect(notify).not.toHaveBeenCalled();
    });

    it('runs the prompt in Codex when the Claude limit is used up', async () => {
        claude.mockResolvedValue({
            ok: false,
            message: 'You\'ve hit your weekly limit',
            limitReached: true,
        });

        await runRound();

        const codexRequest = createRequest('Codex');
        const codexMessage = createMessage('Codex');

        expect(codex).toHaveBeenCalledExactlyOnceWith(codexRequest, ANY_SIGNAL);
        expect(sendTelegramMessage).toHaveBeenCalledExactlyOnceWith(codexMessage);
    });

    it('does not switch to Codex on another Claude error, and reports it', async () => {
        claude.mockResolvedValue({
            ok: false,
            message: 'not logged in',
            limitReached: false,
        });

        await runRound();

        expect(codex).not.toHaveBeenCalled();
        expect(sendTelegramMessage).not.toHaveBeenCalled();
        expect(notify).toHaveBeenCalledExactlyOnceWith('⚠️ Failed to run the job search round: Claude Code: not logged in');
    });

    it('reports a Codex failure after the Claude limit', async () => {
        claude.mockResolvedValue({
            ok: false,
            message: 'usage limit',
            limitReached: true,
        });
        codex.mockResolvedValue({
            ok: false,
            message: 'You\'ve hit your usage limit',
            limitReached: true,
        });

        await runRound();

        expect(notify).toHaveBeenCalledExactlyOnceWith('⚠️ Failed to run the job search round: Claude Code: the limit is used up. Codex: You\'ve hit your usage limit');
    });

    it('reports a failed request and a partial delivery', async () => {
        claude.mockRejectedValue(new Error('connect ECONNREFUSED'));

        await runRound();

        expect(notify).toHaveBeenCalledExactlyOnceWith('⚠️ Failed to run the job search round: connect ECONNREFUSED');

        claude.mockResolvedValue(OK);
        addToRecommendationsLog.mockRejectedValue(new Error('obsidian-sync is down'));
        notify.mockClear();

        await runRound();

        expect(sendTelegramMessage).toHaveBeenCalledOnce();
        expect(notify).toHaveBeenCalledExactlyOnceWith('⚠️ Failed to run the job search round: delivered only in part: LLM Recommendations Log: obsidian-sync is down');
    });

    it('runs one round at a time', async () => {
        const run = Promise.withResolvers<PromptApiResult>();

        claude.mockReturnValue(run.promise);

        const round = createRound();
        const first = round.start();
        const second = round.start();

        expect(first).toBeInstanceOf(Promise);
        expect(second).toBeUndefined();

        run.resolve(OK);
        await first;
        expect(sendTelegramMessage).toHaveBeenCalledOnce();

        const next = round.start();

        expect(next).toBeInstanceOf(Promise);
        await next;
    });

    it('on stop, aborts the running round and reports it once', async () => {
        claude.mockImplementation((_prompt, signal) => new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason));
        }));

        const round = createRound();

        round.start();
        await round.stop();

        expect(notify).toHaveBeenCalledExactlyOnceWith('⚠️ The job search round was stopped by a restart of cluster-helper. The next one starts on schedule, or start it in n8n.');
        expect(sendTelegramMessage).not.toHaveBeenCalled();
    });

    it('on stop without a round, does nothing', async () => {
        const round = createRound();

        await round.stop();

        expect(notify).not.toHaveBeenCalled();
    });
});
