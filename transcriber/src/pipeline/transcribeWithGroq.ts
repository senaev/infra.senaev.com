import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isFiniteNumber } from 'senaev-utils/src/types/Number/FiniteNumber';
import { GROQ_TRANSCRIPTION_URL } from 'senaev-utils/src/groq/GROQ_TRANSCRIPTION_URL';
import type { ISOLang } from 'senaev-utils/src/types/ISOLang';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';
import { abortableTimeout } from 'senaev-utils/src/utils/Abort/abortableTimeout/abortableTimeout';
import { isString } from 'senaev-utils/src/utils/String/isString';

import type { TimedText } from './timedText';

// More accurate than whisper-large-v3-turbo, with the same free-tier limits.
const GROQ_MODEL = 'whisper-large-v3';
const REQUEST_TIMEOUT_MS: Milliseconds = 5 * 60 * 1000;
// The free tier allows about 2 hours of audio per hour, so a long recording waits for it.
const DEFAULT_RATE_LIMIT_WAIT_SECONDS: Seconds = 60;
const MAX_RATE_LIMIT_WAIT_SECONDS: Seconds = 20 * 60;
const MAX_RATE_LIMIT_WAITS = 10;
const MAX_FAILURE_RETRIES = 4;
const MAX_ERROR_MESSAGE_CHARACTERS = 300;

export type WhisperResult = {
    /** The language that Whisper detected, such as "english". */
    language: string | undefined;
    segments: TimedText[];
    words: TimedText[];
};

function readTimedTexts(value: unknown, textKey: 'text' | 'word'): TimedText[] {
    if (!Array.isArray(value)) {
        return [];
    }

    return value.flatMap((item: unknown) => {
        if (!isObject(item) || !isString(item[textKey])) {
            return [];
        }

        if (!isFiniteNumber(item.start) || !isFiniteNumber(item.end)) {
            return [];
        }

        return [
            {
                start: item.start,
                end: item.end,
                text: item[textKey],
            },
        ];
    });
}

export function parseWhisperResult(body: unknown): WhisperResult {
    if (!isObject(body)) {
        throw new CommandError('command_failed', 'Groq returned a transcription that is not a JSON object');
    }

    return {
        language: isString(body.language) ? body.language : undefined,
        segments: readTimedTexts(body.segments, 'text'),
        words: readTimedTexts(body.words, 'word'),
    };
}

/** Seconds to wait after a 429: `retry-after` is in seconds. */
function readRetryAfterSeconds(response: Response): Seconds {
    const header = response.headers.get('retry-after');
    const retryAfter = Number(header);

    if (!isFiniteNumber(retryAfter) || retryAfter <= 0) {
        return DEFAULT_RATE_LIMIT_WAIT_SECONDS;
    }

    const seconds = Math.ceil(retryAfter);

    return Math.min(seconds, MAX_RATE_LIMIT_WAIT_SECONDS);
}

async function readErrorMessage(response: Response): Promise<string> {
    const body: unknown = await response.json().catch(() => undefined);
    const message = isObject(body) && isObject(body.error) && isString(body.error.message) ? body.error.message : '';

    return message.slice(0, MAX_ERROR_MESSAGE_CHARACTERS);
}

async function wait(seconds: Seconds, execution: CommandExecution): Promise<void> {
    await abortableTimeout(seconds * 1000, execution.signal);
    execution.throwIfAborted();
}

/**
 * Transcribes one part of a recording with Whisper on Groq, with the time of each word. Waits
 * as long as Groq asks when its rate limit is reached, and retries a few times after a server
 * or network error.
 */
export async function transcribeWithGroq({
    audio, language, apiKey, execution,
}: {
    /** Ogg Opus, at most 25 MB. */
    audio: Buffer;
    language: ISOLang | undefined;
    apiKey: string;
    execution: CommandExecution;
}): Promise<WhisperResult> {
    let rateLimitWaits = 0;
    let failureRetries = 0;

    for (;;) {
        const form = new FormData();

        form.append('file', new Blob([new Uint8Array(audio)], { type: 'audio/ogg' }), 'audio.ogg');
        form.append('model', GROQ_MODEL);
        form.append('response_format', 'verbose_json');
        form.append('timestamp_granularities[]', 'word');
        form.append('timestamp_granularities[]', 'segment');
        form.append('temperature', '0');
        if (language !== undefined) {
            form.append('language', language);
        }

        let response: Response;
        // A successful answer is read here too: the connection can drop while its body arrives.
        let okBody: unknown;

        try {
            response = await fetch(GROQ_TRANSCRIPTION_URL, {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiKey}` },
                body: form,
                signal: AbortSignal.any([
                    execution.signal,
                    AbortSignal.timeout(REQUEST_TIMEOUT_MS),
                ]),
            });
            if (response.ok) {
                okBody = await response.json();
            }
        } catch (error) {
            execution.throwIfAborted();
            if (failureRetries >= MAX_FAILURE_RETRIES) {
                throw new CommandError('command_failed', 'Groq could not be reached');
            }

            failureRetries += 1;
            execution.log('stderr', `Groq could not be reached (${error instanceof Error ? error.name : 'error'}); retrying\n`);
            await wait(5 * 2 ** failureRetries, execution);
            continue;
        }

        if (response.ok) {
            return parseWhisperResult(okBody);
        }

        if (response.status === 429 && rateLimitWaits < MAX_RATE_LIMIT_WAITS) {
            const seconds = readRetryAfterSeconds(response);

            await response.body?.cancel();
            rateLimitWaits += 1;
            execution.log('stdout', `Waiting ${seconds} s for the free Groq speech-to-text limit\n`);
            await wait(seconds, execution);
            continue;
        }

        if (response.status >= 500 && failureRetries < MAX_FAILURE_RETRIES) {
            await response.body?.cancel();
            failureRetries += 1;
            execution.log('stderr', `Groq answered HTTP ${response.status}; retrying\n`);
            await wait(5 * 2 ** failureRetries, execution);
            continue;
        }

        const message = await readErrorMessage(response);

        throw new CommandError('command_failed', `Groq answered HTTP ${response.status}${message === '' ? '' : `: ${message}`}`);
    }
}
