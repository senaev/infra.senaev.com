/** `POST` on the mTLS port of Claude Code puts a text in the queue of an open chat of the Claude app. */
export const CHAT_MESSAGE_PATH = '/chat-message';

export type ChatMessage = {
    /** The ID of the chat in the Claude app (`session_...`), not `$CLAUDE_CODE_SESSION_ID`. */
    chatId: string;
    text: string;
};

const CLAUDE_CHAT_ID_PATTERN = /^session_[0-9a-zA-Z]+$/;

/** Check it before `claude --cloud`, which starts a new chat when its value is not a chat ID. */
export function isClaudeChatId(value: string): boolean {
    return CLAUDE_CHAT_ID_PATTERN.test(value);
}
