import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { transcribeWithGroq } from './transcribeWithGroq';

const WHISPER_BODY = {
    language: 'english',
    segments: [
        {
            start: 0,
            end: 1,
            text: 'Hi.',
        },
    ],
    words: [
        {
            start: 0,
            end: 1,
            word: 'Hi',
        },
        { word: 'without times' },
    ],
};

function jsonResponse({
    status, body, headers,
}: { status: number; body: unknown; headers: Record<string, string> }): Response {
    const json = JSON.stringify(body);

    return new Response(json, {
        status,
        headers,
    });
}

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
    vi.useFakeTimers();
    fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
    vi.useRealTimers();
});

function transcribe(signal: AbortSignal | undefined) {
    const log = vi.fn();

    return {
        log,
        result: transcribeWithGroq({
            audio: Buffer.from('audio'),
            language: 'en',
            apiKey: 'test-key',
            execution: createCommandExecution({
                log,
                ...signal !== undefined && { signal },
            }),
        }),
    };
}

describe('transcribeWithGroq', () => {
    it('asks for word times and returns the valid words and sentences', async () => {
        const response = jsonResponse({
            status: 200,
            body: WHISPER_BODY,
            headers: {},
        });

        fetchMock.mockResolvedValue(response);

        const { result } = transcribe(undefined);

        await expect(result).resolves.toEqual({
            language: 'english',
            segments: [
                {
                    start: 0,
                    end: 1,
                    text: 'Hi.',
                },
            ],
            words: [
                {
                    start: 0,
                    end: 1,
                    text: 'Hi',
                },
            ],
        });

        const [
            url,
            init,
        ] = fetchMock.mock.calls[0] ?? [];
        const form = init?.body as FormData;

        expect(url).toBe('https://api.groq.com/openai/v1/audio/transcriptions');
        expect(init?.headers).toEqual({ Authorization: 'Bearer test-key' });
        const responseFormat = form.get('response_format');
        const granularities = form.getAll('timestamp_granularities[]');
        const language = form.get('language');

        expect(responseFormat).toBe('verbose_json');
        expect(granularities).toEqual([
            'word',
            'segment',
        ]);
        expect(language).toBe('en');
    });

    it('waits as long as Groq asks when the rate limit is reached', async () => {
        const limited = jsonResponse({
            status: 429,
            body: {},
            headers: { 'retry-after': '90' },
        });
        const answered = jsonResponse({
            status: 200,
            body: WHISPER_BODY,
            headers: {},
        });

        fetchMock
            .mockResolvedValueOnce(limited)
            .mockResolvedValueOnce(answered);

        const { result, log } = transcribe(undefined);

        await vi.advanceTimersByTimeAsync(89_000);
        expect(fetchMock).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(1000);
        await expect(result).resolves.toMatchObject({ language: 'english' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(log).toHaveBeenCalledWith('stdout', 'Waiting 90 s for the free Groq speech-to-text limit\n');
    });

    it('retries when the connection drops while a successful answer arrives', async () => {
        const dropped = new Response(new ReadableStream({
            start(controller) {
                controller.error(new TypeError('terminated'));
            },
        }), { status: 200 });
        const answered = jsonResponse({
            status: 200,
            body: WHISPER_BODY,
            headers: {},
        });

        fetchMock
            .mockResolvedValueOnce(dropped)
            .mockResolvedValueOnce(answered);

        const { result, log } = transcribe(undefined);

        await vi.advanceTimersByTimeAsync(10_000);
        await expect(result).resolves.toMatchObject({ language: 'english' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(log).toHaveBeenCalledWith('stderr', 'Groq could not be reached (TypeError); retrying\n');
    });

    it('fails with the message of a client error', async () => {
        const response = jsonResponse({
            status: 400,
            body: { error: { message: 'file is not audio' } },
            headers: {},
        });

        fetchMock.mockResolvedValue(response);

        const { result } = transcribe(undefined);

        await expect(result).rejects.toMatchObject({
            code: 'command_failed',
            message: 'Groq answered HTTP 400: file is not audio',
        });
    });

    it('stops waiting when the operation is cancelled', async () => {
        const response = jsonResponse({
            status: 429,
            body: {},
            headers: { 'retry-after': '600' },
        });

        fetchMock.mockResolvedValue(response);

        const controller = new AbortController();
        const { result } = transcribe(controller.signal);
        const assertion = expect(result).rejects.toThrow('cancelled');

        await vi.advanceTimersByTimeAsync(0);
        controller.abort(new Error('cancelled'));
        await assertion;
    });
});
