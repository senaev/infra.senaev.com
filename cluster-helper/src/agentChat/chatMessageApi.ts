import { CHAT_MESSAGE_PATH, type ChatMessage } from 'senaev-utils/src/promptApi/chatMessageContract';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';

export type SendChatMessage = (message: ChatMessage) => Promise<void>;

/** Sends a text to an open chat of an agent. The agents run without approvals: send only fixed texts. */
export function createSendChatMessage(client: Pick<MtlsClient, 'fetch'>): SendChatMessage {
    return async ({ chatId, text }) => {
        const response = await client.fetch(CHAT_MESSAGE_PATH, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                chatId,
                text,
            }),
        });

        const answer = await response.text();

        if (!response.ok) {
            throw new Error(`The agent did not take the message: HTTP ${response.status}: ${answer.slice(0, 500)}`);
        }
    };
}
