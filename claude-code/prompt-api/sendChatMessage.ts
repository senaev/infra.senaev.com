import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';

import type { ClaudeSpawner } from './runClaude';

export type ChatMessage = {
    /** The ID of the chat in the Claude app (`session_...`), not `$CLAUDE_CODE_SESSION_ID`. */
    chatId: string;
    text: string;
};

export type ChatMessageSender = (message: ChatMessage) => Promise<void>;

const ERROR_MESSAGE_LENGTH = 500;

function getSendError(stdout: string, stderr: string): string | undefined {
    let result: unknown;

    try {
        result = JSON.parse(stdout);
    } catch {
        // A configuration error is only in stderr.
        return stderr.trim() || 'no output';
    }

    if (isObject(result) && result.ok === true) {
        return undefined;
    }

    return isObject(result) && isString(result.error) ? result.error : 'unexpected output';
}

/**
 * Puts a message in the queue of an existing chat and does not wait for its answer. The chat takes
 * it only with `crossSessionInbound: accept` (start.sh); a success does not prove that it did.
 */
export function createChatMessageSender({
    spawnClaude,
    timeoutMs,
}: {
    spawnClaude: ClaudeSpawner;
    timeoutMs: number;
}): ChatMessageSender {
    return ({ chatId, text }) => new Promise((resolve, reject) => {
        const child = spawnClaude([
            '--print',
            '--output-format',
            'json',
            '--cloud',
            chatId,
        ], undefined);
        const timer = setTimeout(() => {
            child.kill();
            reject(new Error(`claude --cloud did not finish in ${timeoutMs} ms`));
        }, timeoutMs);

        child.onError((error) => {
            clearTimeout(timer);
            reject(error);
        });
        child.onClose((stdout, stderr) => {
            clearTimeout(timer);
            const sendError = getSendError(stdout, stderr);

            if (sendError === undefined) {
                resolve();

                return;
            }

            reject(new Error(`claude --cloud did not send the message: ${sendError.slice(-ERROR_MESSAGE_LENGTH)}`));
        });
        child.writeStdin(text);
    });
}
