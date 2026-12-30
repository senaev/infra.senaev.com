import { CHAT_MESSAGE_PATH, type ChatMessageSender } from 'senaev-utils/src/promptApi/chatMessageContract';
import { readStatusResponse } from 'senaev-utils/src/utils/http/readStatusResponse/readStatusResponse';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';

export type AgentChatSenders = Record<'claude' | 'codex', ChatMessageSender>;

/** Sends a text to an open chat of an agent. The agents run without approvals: send only fixed texts. */
export function createSendChatMessage(client: Pick<MtlsClient, 'fetch'>): ChatMessageSender {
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

        await readStatusResponse(response);
    };
}
