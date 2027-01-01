import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { logger } from '../logger';

import { callLlmJson } from './callLlmJson';
import type { LlmProvider, LlmRequest } from './llmProviders';

vi.mock('../logger', () => {
    return {
        logger: {
            info: vi.fn(),
            error: vi.fn(),
        },
    };
});

/** The answer of each provider by its name; a missing one fails. */
let contentByProvider: Record<string, string | Error> = {};

function buildProvider(name: string) {
    return {
        name,
        requestJson: vi.fn<LlmProvider['requestJson']>(() => {
            const content = contentByProvider[name];

            if (content instanceof Error || content === undefined) {
                return Promise.reject(content ?? new Error('no answer'));
            }

            return Promise.resolve(content);
        }),
    };
}

const LOCAL = buildProvider('local');
const REMOTE = buildProvider('remote');

function parseAnswer(value: unknown): string {
    const { answer } = value as { answer?: unknown };

    if (!isString(answer)) {
        throw new Error('answer is not a string');
    }

    return answer;
}

const REQUEST: LlmRequest = {
    messages: [
        {
            role: 'user',
            content: 'hi',
        },
    ],
    jsonSchema: {
        name: 'answer',
        schema: {},
    },
    timeoutMs: 1000,
    toolsEnabled: true,
    signal: undefined,
};

function call(request: LlmRequest) {
    return callLlmJson({
        providers: [
            LOCAL,
            REMOTE,
        ],
        request,
        parse: parseAnswer,
    });
}

function answerBy(contents: Record<string, string | Error>): void {
    contentByProvider = contents;
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe('callLlmJson', () => {
    it('never logs the answer, which can hold personal data', async () => {
        answerBy({ local: '{"answer":"Company A, Staff Engineer"}' });

        await call(REQUEST);

        const logged = JSON.stringify(vi.mocked(logger.info).mock.calls);

        expect(logged).not.toContain('Company A');
    });

    it('tells where an answer is not JSON, without quoting it', async () => {
        answerBy({
            local: 'Company A is hiring a Staff Engineer.',
            remote: '{"answer": "Company B",\n  }',
        });

        const result = await call(REQUEST);
        const errors = result.attempts.map(({ error }) => error);
        const logged = JSON.stringify(vi.mocked(logger.error).mock.calls);

        expect(errors).toEqual([
            'the answer is not JSON',
            'the answer is not JSON at position 26 (line 2 column 3)',
        ]);
        expect(logged).not.toContain('Company');
    });

    it('returns the answer of the first provider and does not call the next one', async () => {
        answerBy({ local: '{"answer":"from local"}' });

        const result = await call(REQUEST);

        expect(result.value).toBe('from local');
        expect(result.provider).toBe('local');
        expect(result.attempts).toEqual([
            expect.objectContaining({
                provider: 'local',
                error: null,
            }),
        ]);
        expect(LOCAL.requestJson).toHaveBeenCalledExactlyOnceWith(REQUEST);
        expect(REMOTE.requestJson).not.toHaveBeenCalled();
    });

    it('falls back to the next provider when a request fails', async () => {
        answerBy({
            local: new Error('local request timed out after 1000ms'),
            remote: '{"answer":"from remote"}',
        });

        const result = await call(REQUEST);

        expect(result.value).toBe('from remote');
        expect(result.provider).toBe('remote');
        const mappedItems = result.attempts.map(({ provider, error }) => [
            provider,
            error,
        ]);

        expect(mappedItems).toEqual([
            [
                'local',
                expect.stringContaining('timed out'),
            ],
            [
                'remote',
                null,
            ],
        ]);
    });

    it('falls back when the answer is not JSON', async () => {
        answerBy({
            local: 'ис ис ис',
            remote: '{"answer":"from remote"}',
        });

        expect((await call(REQUEST)).provider).toBe('remote');
    });

    it('falls back when parse rejects the answer', async () => {
        answerBy({
            local: '{"answer":42}',
            remote: '{"answer":"from remote"}',
        });

        const result = await call(REQUEST);

        expect(result.provider).toBe('remote');
        expect(result.attempts[0]?.error).toContain('answer is not a string');
    });

    it('returns no value and every attempt when all providers fail', async () => {
        answerBy({});

        const result = await call(REQUEST);

        expect(result.value).toBeNull();
        expect(result.provider).toBeNull();
        const mappedItems = result.attempts.map(({ provider }) => provider);

        expect(mappedItems).toEqual([
            'local',
            'remote',
        ]);
    });

    it('asks no other provider once the request is stopped', async () => {
        const controller = new AbortController();
        const stopReason = new Error('stopped');

        LOCAL.requestJson.mockImplementationOnce(() => {
            controller.abort(stopReason);

            return Promise.reject(stopReason);
        });

        const result = call({
            ...REQUEST,
            signal: controller.signal,
        });

        await expect(result).rejects.toBe(stopReason);
        expect(REMOTE.requestJson).not.toHaveBeenCalled();
    });

    it('throws the stop, not a failed result, when the last provider is stopped', async () => {
        answerBy({ local: new Error('local failed') });
        const controller = new AbortController();
        const stopReason = new Error('stopped');

        REMOTE.requestJson.mockImplementationOnce(() => {
            controller.abort(stopReason);

            return Promise.reject(stopReason);
        });

        const result = call({
            ...REQUEST,
            signal: controller.signal,
        });

        await expect(result).rejects.toBe(stopReason);
    });
});
