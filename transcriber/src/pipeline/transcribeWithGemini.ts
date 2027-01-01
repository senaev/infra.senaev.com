import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { ISOLang } from 'senaev-utils/src/types/ISOLang';
import { isFiniteNumber } from 'senaev-utils/src/types/Number/FiniteNumber';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';
import { abortableTimeout } from 'senaev-utils/src/utils/Abort/abortableTimeout/abortableTimeout';
import { isString } from 'senaev-utils/src/utils/String/isString';

import type { TimedText } from './timedText';

const INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
// When one model answers a server error, such as 503 "high demand", the next try uses the other:
// both take the same request.
const MODELS = [
    'gemini-transcribe-1',
    'gemini-3.5-transcribe',
] as const;
const REQUEST_TIMEOUT_MS: Milliseconds = 5 * 60 * 1000;
const DEFAULT_RATE_LIMIT_WAIT_SECONDS: Seconds = 60;
const MAX_RATE_LIMIT_WAITS = 20;
// Both models answer 503 "high demand" for minutes at a time: the retries wait about 6 minutes in
// all, at most a minute each.
const MAX_FAILURE_RETRIES = 8;
const MAX_FAILURE_WAIT_SECONDS: Seconds = 60;
const OFFSET_PATTERN = /^\d+(\.\d+)?s$/;
// The free tier answers 429 with "Please retry in 17s" in the message.
const RETRY_IN_PATTERN = /retry in (\d+(\.\d+)?)s/;

/** A voice as Gemini labels it, such as "spk:0": counted anew in each request. */
export type VoiceLabel = string;

/** A word with its punctuation, and the voice that Gemini heard in its part. */
export type SpeakerWord = TimedText & { speaker: VoiceLabel };

function readOffset(value: unknown): Seconds | undefined {
    if (isString(value) && OFFSET_PATTERN.test(value)) {
        return parseFloat(value);
    }

    return undefined;
}

function readWord(annotation: unknown): SpeakerWord[] {
    if (!isObject(annotation) || annotation.type !== 'word_info') {
        return [];
    }

    const start = readOffset(annotation.start_offset);
    const end = readOffset(annotation.end_offset);
    const { text, speaker } = annotation;

    if (start === undefined || end === undefined) {
        return [];
    }

    if (!isString(text) || !isString(speaker)) {
        return [];
    }

    return [
        {
            start,
            end,
            text,
            speaker,
        },
    ];
}

/** The words of a completed interaction: `steps[].content[].annotations[]` of type `word_info`. */
export function parseInteractionWords(body: unknown): SpeakerWord[] {
    if (!isObject(body) || body.status !== 'completed' || !Array.isArray(body.steps)) {
        const status = isObject(body) && isString(body.status) ? body.status : 'unknown';

        throw new CommandError('command_failed', `Gemini returned a transcription with status ${status}`);
    }

    const contents = body.steps.flatMap((step: unknown) => isObject(step) && Array.isArray(step.content) ? step.content : []);
    const annotations = contents.flatMap((content: unknown) => isObject(content) && Array.isArray(content.annotations) ? content.annotations : []);

    return annotations.flatMap(readWord);
}

/** The models take turns: each retry after a failure uses the other one. */
function modelOfTry(failureRetries: number): (typeof MODELS)[number] {
    if (failureRetries % 2 === 0) {
        return MODELS[0];
    }

    return MODELS[1];
}

/** 10, 20 and 40 seconds, then a minute for each further retry. */
function failureWaitSeconds(retry: number): Seconds {
    return Math.min(5 * 2 ** retry, MAX_FAILURE_WAIT_SECONDS);
}

function readRateLimitWaitSeconds(message: string): Seconds {
    const seconds = Number(RETRY_IN_PATTERN.exec(message)?.[1]);

    if (isFiniteNumber(seconds)) {
        return Math.ceil(seconds);
    }

    return DEFAULT_RATE_LIMIT_WAIT_SECONDS;
}

/** The message of an error body shaped `{ error: { message } }`, as Gemini answers; '' otherwise. */
function readErrorMessage(body: unknown): string {
    if (isObject(body) && isObject(body.error) && isString(body.error.message)) {
        return body.error.message;
    }

    return '';
}

type Answer =
    | { kind: 'ok'; body: unknown }
    | { kind: 'error'; status: number; message: string }
    | { kind: 'unreachable'; reason: string };

async function sendRequest({
    model, data, language, apiKey, execution,
}: {
    model: string;
    /** The audio in base64. */
    data: string;
    language: ISOLang | undefined;
    apiKey: string;
    execution: CommandExecution;
}): Promise<Answer> {
    try {
        const response = await fetch(INTERACTIONS_URL, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                'x-goog-api-key': apiKey,
            },
            body: JSON.stringify({
                model,
                input: [
                    {
                        type: 'audio',
                        data,
                        mime_type: 'audio/ogg',
                    },
                ],
                generation_config: {
                    transcription_config: {
                        ...language !== undefined && { language_codes: [language] },
                        mode: {
                            type: 'verbatim',
                            diarization_mode: 'speaker',
                            timestamp_granularities: ['word'],
                        },
                    },
                },
            }),
            signal: AbortSignal.any([
                execution.signal,
                AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            ]),
        });

        // Read here too, so a connection that drops while the body arrives is retried.
        if (response.ok) {
            return {
                kind: 'ok',
                body: await response.json(),
            };
        }

        // The body of an error answer may be no JSON at all; its status is enough then.
        const body: unknown = await response.json().catch(() => undefined);

        return {
            kind: 'error',
            status: response.status,
            message: readErrorMessage(body),
        };
    } catch (error) {
        execution.throwIfAborted();

        return {
            kind: 'unreachable',
            reason: error instanceof Error ? error.name : 'error',
        };
    }
}

/**
 * Transcribes one part of a recording with the Gemini transcription models, with the time and the
 * voice of each word. Waits as long as Gemini asks when its rate limit is reached, and retries with
 * the other model after a server or network error.
 */
export async function transcribeWithGemini({
    audio, language, apiKey, execution,
}: {
    /** Ogg Opus, at most 15 minutes: the longest audio that Gemini gives speaker labels for. */
    audio: Buffer;
    language: ISOLang | undefined;
    apiKey: string;
    execution: CommandExecution;
}): Promise<SpeakerWord[]> {
    const data = audio.toString('base64');
    let rateLimitWaits = 0;
    let failureRetries = 0;
    const wait = async (seconds: Seconds) => {
        await abortableTimeout(seconds * 1000, execution.signal);
        execution.throwIfAborted();
    };

    for (;;) {
        const model = modelOfTry(failureRetries);
        const answer = await sendRequest({
            model,
            data,
            language,
            apiKey,
            execution,
        });

        if (answer.kind === 'ok') {
            return parseInteractionWords(answer.body);
        }

        if (answer.kind === 'error' && answer.status === 429 && rateLimitWaits < MAX_RATE_LIMIT_WAITS) {
            const seconds = readRateLimitWaitSeconds(answer.message);

            rateLimitWaits += 1;
            execution.log('stdout', `Waiting ${seconds} s for the free Gemini limit\n`);
            await wait(seconds);
            continue;
        }

        const problem = answer.kind === 'unreachable'
            ? `could not be reached (${answer.reason})`
            : `answered HTTP ${answer.status}`;
        const isRetried = answer.kind === 'unreachable' || answer.status >= 500;

        if (isRetried && failureRetries < MAX_FAILURE_RETRIES) {
            failureRetries += 1;
            execution.log('stderr', `${model} ${problem}; retrying with ${modelOfTry(failureRetries)}\n`);
            const backoffSeconds = failureWaitSeconds(failureRetries);

            await wait(backoffSeconds);
            continue;
        }

        const details = answer.kind === 'error' && answer.message !== '' ? `: ${answer.message}` : '';

        throw new CommandError('command_failed', `Gemini ${problem}${details}`);
    }
}
