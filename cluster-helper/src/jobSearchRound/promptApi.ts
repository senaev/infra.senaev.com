import { PROMPT_API_RUN_PATH, type PromptApiRequest } from 'senaev-utils/src/promptApi/promptApiContract';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';

/**
 * How long to wait for the answer of a prompt API: its own run limit (60 minutes, in
 * `claude-code/prompt-api/main.ts` and `codex/prompt-api/main.ts`) and a minute for the answer.
 */
export const PROMPT_API_RESPONSE_TIMEOUT_MS = 61 * 60 * 1000;

const ERROR_MESSAGE_LENGTH = 500;

/** The error of a subscription whose limit is used up, as Claude Code and Codex word it. */
const USAGE_LIMIT_ERROR = /hit your .*limit|usage limit/i;

export type PromptApiResult = {
    ok: true;
    result: string;
} | {
    ok: false;
    message: string;
    /** The subscription limit is used up: another engine may still run the prompt. */
    limitReached: boolean;
};

export type PromptApi = (request: PromptApiRequest, signal: AbortSignal) => Promise<PromptApiResult>;

/**
 * `POST /run` of the prompt API of Claude Code or Codex. It answers when the run ends: 200 with
 * `{ result }`, or 502 with `{ result }` or `{ message }` when the run failed, 409 while another
 * run is going on. A failed request (the pod is down, a timeout) is thrown.
 */
export function createPromptApi(client: Pick<MtlsClient, 'fetch'>): PromptApi {
    return async ({
        prompt, jsonSchema, sessionId, model, reasoningEffort, toolsEnabled,
    }, signal) => {
        const response = await client.fetch(PROMPT_API_RUN_PATH, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                prompt,
                jsonSchema,
                sessionId,
                model,
                reasoningEffort,
                toolsEnabled,
            }),
            signal,
        });
        const text = await response.text();
        let body: unknown;

        try {
            body = JSON.parse(text);
        } catch {
            body = undefined;
        }

        const fields = isObject(body) ? body : {};

        if (response.ok && isString(fields.result)) {
            return {
                ok: true,
                result: fields.result,
            };
        }

        const reason = isString(fields.message) ? fields.message : fields.result;
        const message = isString(reason) && reason.trim() !== '' ? reason : `HTTP ${response.status}: ${text}`;

        return {
            ok: false,
            message: message.slice(0, ERROR_MESSAGE_LENGTH),
            limitReached: USAGE_LIMIT_ERROR.test(text),
        };
    };
}
