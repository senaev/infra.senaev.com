/** `POST` on an agent's mTLS port queues text for an existing chat. */
export const CHAT_MESSAGE_PATH = '/chat-message';

export type ChatMessage = {
    /** A Claude app chat ID (`session_...`) or a Codex thread UUID (`$CODEX_THREAD_ID`). */
    chatId: string;
    text: string;
};

export type ChatMessageSender = (message: ChatMessage) => Promise<void>;

const CLAUDE_CHAT_ID_PATTERN = /^session_[0-9a-zA-Z]+$/;

/** Check it before `claude --cloud`, which starts a new chat when its value is not a chat ID. */
export function isClaudeChatId(value: string): boolean {
    return CLAUDE_CHAT_ID_PATTERN.test(value);
}
