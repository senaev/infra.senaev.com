import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { parseInteractionWords, transcribeWithGemini } from './transcribeWithGemini';

function word({
    text, start, end, speaker,
}: { text: string; start: string; end: string; speaker: string }) {
    return {
        type: 'word_info',
        text,
        start_offset: start,
        end_offset: end,
        speaker,
    };
}

const INTERACTION = {
    status: 'completed',
    steps: [
        {
            type: 'model_output',
            content: [
                {
                    type: 'text',
                    text: 'Hi, Rhys. Hello.',
                    annotations: [
                        word({
                            text: 'Hi,',
                            start: '4.940s',
                            end: '5.460s',
                            speaker: 'spk:0',
                        }),
                        word({
                            text: 'Rhys.',
                            start: '5.5s',
                            end: '6s',
                            speaker: 'spk:0',
                        }),
                        word({
                            text: 'Hello.',
                            start: '7s',
                            end: '7.4s',
                            speaker: 'spk:1',
                        }),
                        {
                            type: 'word_info',
                            text: 'without times',
                            speaker: 'spk:1',
                        },
                    ],
                },
            ],
        },
    ],
};

function jsonResponse(status: number, body: unknown): Response {
    const json = JSON.stringify(body);

    return new Response(json, { status });
}

function errorResponse(status: number, message: string): Response {
    return jsonResponse(status, { error: { message } });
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

function transcribe() {
    const log = vi.fn();

    return {
        log,
        result: transcribeWithGemini({
            audio: Buffer.from('audio'),
            language: 'en',
            apiKey: 'test-key',
            execution: createCommandExecution({ log }),
        }),
    };
}

function sentBody(index: number): Record<string, unknown> {
    const init = fetchMock.mock.calls[index]?.[1];
    const body = String(init?.body);

    return JSON.parse(body);
}

describe('transcribeWithGemini', () => {
    it('asks for speakers and word times and returns the valid words', async () => {
        const response = jsonResponse(200, INTERACTION);

        fetchMock.mockResolvedValue(response);

        const { result } = transcribe();

        await expect(result).resolves.toEqual([
            {
                text: 'Hi,',
                start: 4.94,
                end: 5.46,
                speaker: 'spk:0',
            },
            {
                text: 'Rhys.',
                start: 5.5,
                end: 6,
                speaker: 'spk:0',
            },
            {
                text: 'Hello.',
                start: 7,
                end: 7.4,
                speaker: 'spk:1',
            },
        ]);

        const [
            url,
            init,
        ] = fetchMock.mock.calls[0] ?? [];
        const audio = Buffer.from('audio');
        const body = sentBody(0);

        expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
        expect(init?.headers).toMatchObject({ 'x-goog-api-key': 'test-key' });
        expect(body).toMatchObject({
            model: 'gemini-transcribe-1',
            input: [
                {
                    type: 'audio',
                    data: audio.toString('base64'),
                    mime_type: 'audio/ogg',
                },
            ],
            generation_config: {
                transcription_config: {
                    language_codes: ['en'],
                    mode: {
                        type: 'verbatim',
                        diarization_mode: 'speaker',
                        timestamp_granularities: ['word'],
                    },
                },
            },
        });
    });

    it('waits as long as the rate limit message asks', async () => {
        const rateLimited = errorResponse(429, 'Rate limit exceeded. Please retry in 17.5s or upgrade your tier.');
        const completed = jsonResponse(200, INTERACTION);

        fetchMock.mockResolvedValueOnce(rateLimited).mockResolvedValueOnce(completed);

        const { log, result } = transcribe();

        await vi.advanceTimersByTimeAsync(17_999);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        await expect(result).resolves.toHaveLength(3);
        expect(log).toHaveBeenCalledWith('stdout', 'Waiting 18 s for the free Gemini limit\n');
    });

    it('retries a server error with the other model', async () => {
        const unavailable = errorResponse(503, 'gemini-transcribe-1 is currently experiencing high demand');
        const completed = jsonResponse(200, INTERACTION);

        fetchMock.mockResolvedValueOnce(unavailable).mockResolvedValueOnce(completed);

        const { result } = transcribe();

        await vi.advanceTimersByTimeAsync(10_000);
        await expect(result).resolves.toHaveLength(3);
        expect(sentBody(0).model).toBe('gemini-transcribe-1');
        expect(sentBody(1).model).toBe('gemini-3.5-transcribe');
    });

    it('retries when the body of a successful answer breaks off', async () => {
        const brokenOff = new Response('{"status":', { status: 200 });
        const completed = jsonResponse(200, INTERACTION);

        fetchMock.mockResolvedValueOnce(brokenOff).mockResolvedValueOnce(completed);

        const { result } = transcribe();

        await vi.advanceTimersByTimeAsync(10_000);
        await expect(result).resolves.toHaveLength(3);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('fails with the message of a client error, without retrying', async () => {
        const invalid = errorResponse(400, 'Unable to process input');

        fetchMock.mockResolvedValue(invalid);

        const { result } = transcribe();

        await expect(result).rejects.toThrow('Gemini answered HTTP 400: Unable to process input');
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('gives up after the last retry of a network error', async () => {
        fetchMock.mockRejectedValue(new TypeError('fetch failed'));

        const { result } = transcribe();
        const assertion = expect(result).rejects.toThrow('Gemini could not be reached');

        // 10, 20 and 40 seconds, then at most a minute for each of the other 5 retries.
        await vi.advanceTimersByTimeAsync(10_000 + 20_000 + 40_000 + 5 * 60_000);
        await assertion;
        expect(fetchMock).toHaveBeenCalledTimes(9);
    });
});

describe('parseInteractionWords', () => {
    it('rejects an interaction that is not completed', () => {
        expect(() => parseInteractionWords({ status: 'failed' })).toThrow('Gemini returned a transcription with status failed');
    });
});
