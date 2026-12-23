import type { TelegramCallbackQuery, TelegramMessage } from 'senaev-utils/src/utils/TelegramApi/types';
import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';

import { CLAUDE_LOGIN_BUTTON_DATA, CLAUDE_LOGOUT_BUTTON_DATA } from './claudeLogin';
import { CODEX_LOGOUT_BUTTON_DATA, type CodexLogin } from './codexLogin';
import { ADD_CODEX_DEVICE_BUTTON_DATA } from './codexPairing';
import { logger } from './logger';
import type { LoginAssistant } from './loginAssistant';
import { createCallbackQueryRouter, createMessageRouter } from './messageRouter';

vi.mock('./logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        },
    };
});

function loggedMessages(): string[] {
    return [
        ...vi.mocked(logger.info).mock.calls,
        ...vi.mocked(logger.warn).mock.calls,
    ].map(([
        , text,
    ]) => String(text));
}

const ALLOWED_USER_ID = 42;

function setup(handleTextResult = true, withCodex = false, withClaude = true) {
    const assistant: LoginAssistant = {
        handleAuthCommand: vi.fn(() => Promise.resolve()),
        handleMcpCommand: vi.fn(() => Promise.resolve()),
        handleMcpButton: vi.fn(() => Promise.resolve('🚪 Logged out')),
        handleClaudeButton: vi.fn(() => Promise.resolve('🚪 Logged out')),
        handleText: vi.fn(() => Promise.resolve(handleTextResult)),
        checkLogin: vi.fn(() => Promise.resolve()),
        checkMcpServers: vi.fn(() => Promise.resolve()),
        stop: vi.fn(),
    };
    const deleteMessage = vi.fn((): Promise<void> => Promise.resolve());
    const answerCallbackQuery = vi.fn((): Promise<void> => Promise.resolve());
    const codexLogin: CodexLogin = {
        handleAuthCommand: vi.fn(() => Promise.resolve()),
        handleLogoutButton: vi.fn(() => Promise.resolve('🚪 Logged out')),
        handlePairCommand: vi.fn(() => Promise.resolve()),
        handlePairingButton: vi.fn(() => Promise.resolve('Pairing code sent')),
        checkLogin: vi.fn(() => Promise.resolve()),
        stop: vi.fn(),
    };
    const dependencies = {
        allowedUserId: ALLOWED_USER_ID,
        ...(withClaude && { assistant }),
        ...(withCodex && { codexLogin }),
        deleteMessage,
        answerCallbackQuery,
    };

    return {
        assistant,
        codexLogin,
        deleteMessage,
        answerCallbackQuery,
        route: createMessageRouter(dependencies),
        routeCallbackQuery: createCallbackQueryRouter(dependencies),
    };
}

// A null text is a message without text, such as a photo.
function message({
    text = 'hello',
    userId = ALLOWED_USER_ID,
    chatId = ALLOWED_USER_ID,
    messageId = 7,
}: {
    text?: string | null;
    userId?: number;
    chatId?: number;
    messageId?: number;
}): TelegramMessage {
    return {
        message_id: messageId,
        chat: {
            id: chatId,
            type: 'private',
        },
        date: 0,
        from: {
            id: userId,
            is_bot: false,
            first_name: 'Andrei',
            username: 'senaev',
        },
        ...text === null ? {} : { text },
    };
}

describe('the message router', () => {
    beforeEach(() => {
        vi.mocked(logger.info).mockClear();
        vi.mocked(logger.warn).mockClear();
    });

    it('starts a login on /claude_auth, also when the command names the bot', async () => {
        const { assistant, route } = setup();

        const messageResult = message({ text: '/claude_auth' });

        await route(messageResult);
        const messageResult2 = message({ text: '/claude_auth@senaev_claude_helper_bot' });

        await route(messageResult2);

        expect(assistant.handleAuthCommand).toHaveBeenCalledTimes(2);
        const loggedMessagesResult = loggedMessages();

        expect(loggedMessagesResult).toEqual([
            '👉 Handling the /claude_auth command',
            '✅ Handled the /claude_auth command',
            '👉 Handling the /claude_auth command',
            '✅ Handled the /claude_auth command',
        ]);
    });

    it('ignores the old /auth and /mcp commands', async () => {
        const { assistant, route } = setup();

        const messageResult2 = message({ text: '/auth' });

        await route(messageResult2);
        const messageResult = message({ text: '/mcp' });

        await route(messageResult);

        expect(assistant.handleAuthCommand).not.toHaveBeenCalled();
        expect(assistant.handleMcpCommand).not.toHaveBeenCalled();
        const loggedMessagesResult = loggedMessages();

        expect(loggedMessagesResult).toEqual([
            '👉 Ignored an unknown command',
            '👉 Ignored an unknown command',
        ]);
    });

    it('starts a Codex login on /codex_auth when Codex is enabled', async () => {
        const {
            assistant, codexLogin, route,
        } = setup(true, true);

        const messageResult = message({ text: '/codex_auth' });

        await route(messageResult);

        expect(codexLogin.handleAuthCommand).toHaveBeenCalledTimes(1);
        expect(assistant.handleAuthCommand).not.toHaveBeenCalled();
        const loggedMessagesResult = loggedMessages();

        expect(loggedMessagesResult).toEqual([
            '👉 Handling the /codex_auth command',
            '✅ Handled the /codex_auth command',
        ]);
    });

    it('handles /codex_pair when Codex is enabled', async () => {
        const { codexLogin, route } = setup(true, true);

        const messageResult = message({ text: '/codex_pair' });

        await route(messageResult);

        expect(codexLogin.handlePairCommand).toHaveBeenCalledTimes(1);
        const loggedMessagesResult = loggedMessages();

        expect(loggedMessagesResult).toEqual([
            '👉 Handling the /codex_pair command',
            '✅ Handled the /codex_pair command',
        ]);
    });

    it('ignores /codex_auth as an unknown command when Codex is not enabled', async () => {
        const { codexLogin, route } = setup();

        const messageResult = message({ text: '/codex_auth' });

        await route(messageResult);

        expect(codexLogin.handleAuthCommand).not.toHaveBeenCalled();
        const loggedMessagesResult = loggedMessages();

        expect(loggedMessagesResult).toEqual(['👉 Ignored an unknown command']);
    });

    it('ignores the Claude commands and text messages when Claude Code is not enabled, and still logs Codex in', async () => {
        const {
            assistant, codexLogin, deleteMessage, route,
        } = setup(true, true, false);

        for (const text of [
            '/claude_auth',
            '/claude_mcp',
            '123456',
        ]) {
            const messageResult = message({ text });

            await route(messageResult);
        }

        const codexMessage = message({ text: '/codex_auth' });

        await route(codexMessage);

        expect(assistant.handleAuthCommand).not.toHaveBeenCalled();
        expect(assistant.handleMcpCommand).not.toHaveBeenCalled();
        expect(assistant.handleText).not.toHaveBeenCalled();
        expect(deleteMessage).not.toHaveBeenCalled();
        expect(codexLogin.handleAuthCommand).toHaveBeenCalledTimes(1);
        const loggedMessagesResult = loggedMessages();

        expect(loggedMessagesResult).toEqual([
            '👉 Ignored an unknown command',
            '👉 Ignored an unknown command',
            '👉 Ignored a text message: Claude Code is off',
            '👉 Handling the /codex_auth command',
            '✅ Handled the /codex_auth command',
        ]);
    });

    it('posts the MCP panel on /claude_mcp, with or without more words', async () => {
        const { assistant, route } = setup();

        const messageResult = message({ text: '/claude_mcp' });

        await route(messageResult);
        const messageResult2 = message({ text: '/claude_mcp@senaev_claude_helper_bot datadog' });

        await route(messageResult2);

        expect(assistant.handleMcpCommand).toHaveBeenCalledTimes(2);
        expect(assistant.handleText).not.toHaveBeenCalled();
    });

    it('gives other text to the assistant and deletes the message when it was a code', async () => {
        const {
            assistant, deleteMessage, route,
        } = setup(true);

        const messageResult = message({
            text: 'the-code#state',
            messageId: 9,
        });

        await route(messageResult);

        expect(assistant.handleText).toHaveBeenCalledWith('the-code#state');
        expect(deleteMessage).toHaveBeenCalledWith(ALLOWED_USER_ID, 9);
        const loggedMessagesResult = loggedMessages();

        expect(loggedMessagesResult).toEqual([
            '👉 Handling a text message',
            '✅ Handled a login code',
            '👉 Deleting the message with the login code',
            '✅ Deleted the message with the login code',
        ]);
    });

    it('never logs the text of a message', async () => {
        const { route } = setup(true);

        const messageResult = message({ text: 'the-code#state' });

        await route(messageResult);

        const logged = JSON.stringify([
            ...vi.mocked(logger.info).mock.calls,
            ...vi.mocked(logger.warn).mock.calls,
        ]);

        expect(logged).not.toContain('the-code');
    });

    it('keeps the message when it was not a code', async () => {
        const { deleteMessage, route } = setup(false);

        const messageResult = message({ text: 'hello' });

        await route(messageResult);

        expect(deleteMessage).not.toHaveBeenCalled();
        const loggedMessagesResult = loggedMessages();

        expect(loggedMessagesResult).toEqual([
            '👉 Handling a text message',
            '✅ Handled a text message that is not a login code',
        ]);
    });

    it('does not fail when the message cannot be deleted', async () => {
        const { deleteMessage, route } = setup(true);

        deleteMessage.mockRejectedValueOnce(new Error('too old'));

        const messageResult = message({ text: 'code' });
        const routeResult = route(messageResult);

        await expect(routeResult).resolves.toBeUndefined();
        const expectedObject = expect.objectContaining({ messageId: 7 });

        expect(logger.warn).toHaveBeenCalledWith(
            expectedObject,
            '⚠️ Could not delete the message with the login code'
        );
    });

    it('ignores other commands and messages without text', async () => {
        const { assistant, route } = setup();

        const messageResult2 = message({ text: '/start' });

        await route(messageResult2);
        const messageResult = message({ text: null });

        await route(messageResult);

        expect(assistant.handleAuthCommand).not.toHaveBeenCalled();
        expect(assistant.handleText).not.toHaveBeenCalled();
        const loggedMessagesResult = loggedMessages();

        expect(loggedMessagesResult).toEqual([
            '👉 Ignored an unknown command',
            '👉 Ignored a message without text',
        ]);
    });

    it('ignores every message of another user or another chat', async () => {
        const { assistant, route } = setup();

        const messageResult2 = message({
            userId: 1,
            text: '/claude_auth',
        });

        await route(messageResult2);
        const messageResult3 = message({
            chatId: -100,
            text: '/claude_auth',
        });

        await route(messageResult3);
        const messageResult = message({
            userId: 1,
            text: 'code',
        });

        await route(messageResult);

        expect(assistant.handleAuthCommand).not.toHaveBeenCalled();
        expect(assistant.handleText).not.toHaveBeenCalled();
        expect(logger.warn).toHaveBeenCalledTimes(3);
        expect(logger.warn).toHaveBeenCalledWith({
            messageId: 7,
            userId: 1,
            chatId: ALLOWED_USER_ID,
        }, '⛔ Ignored a message from a user or chat that is not allowed');
    });
});

function buttonPress({
    data = 'mcp:login:datadog',
    userId = ALLOWED_USER_ID,
    chatId = ALLOWED_USER_ID,
}: {
    data?: string;
    userId?: number;
    chatId?: number;
}): TelegramCallbackQuery {
    return {
        id: 'query-1',
        from: {
            id: userId,
            is_bot: false,
            first_name: 'Andrei',
            username: 'senaev',
        },
        message: {
            message_id: 3,
            chat: {
                id: chatId,
                type: 'private',
            },
            date: 0,
        },
        data,
    };
}

describe('the button router', () => {
    beforeEach(() => {
        vi.mocked(logger.info).mockClear();
        vi.mocked(logger.warn).mockClear();
    });

    it('passes an MCP button with its message to the assistant, then answers with its notice', async () => {
        const {
            assistant, answerCallbackQuery, routeCallbackQuery,
        } = setup();

        const buttonPressResult = buttonPress({ data: 'mcp:logout:my-server' });

        await routeCallbackQuery(buttonPressResult);

        expect(assistant.handleMcpButton).toHaveBeenCalledWith('logout', 'my-server', 3);
        expect(answerCallbackQuery).toHaveBeenCalledWith('query-1', '🚪 Logged out');
    });

    it('passes the Claude buttons with their message to the assistant, then answers with its notice', async () => {
        const {
            assistant, answerCallbackQuery, routeCallbackQuery,
        } = setup();

        const buttonPressResult2 = buttonPress({ data: CLAUDE_LOGOUT_BUTTON_DATA });

        await routeCallbackQuery(buttonPressResult2);
        const buttonPressResult = buttonPress({ data: CLAUDE_LOGIN_BUTTON_DATA });

        await routeCallbackQuery(buttonPressResult);

        expect(assistant.handleClaudeButton).toHaveBeenNthCalledWith(1, 'logout', 3);
        expect(assistant.handleClaudeButton).toHaveBeenNthCalledWith(2, 'login', 3);
        expect(assistant.handleMcpButton).not.toHaveBeenCalled();
        expect(answerCallbackQuery).toHaveBeenCalledWith('query-1', '🚪 Logged out');
    });

    it('passes the Codex logout button with its message to the Codex login, then answers with its notice', async () => {
        const {
            assistant, codexLogin, answerCallbackQuery, routeCallbackQuery,
        } = setup(true, true);

        const buttonPressResult = buttonPress({ data: CODEX_LOGOUT_BUTTON_DATA });

        await routeCallbackQuery(buttonPressResult);

        expect(codexLogin.handleLogoutButton).toHaveBeenCalledWith(3);
        expect(assistant.handleMcpButton).not.toHaveBeenCalled();
        expect(answerCallbackQuery).toHaveBeenCalledWith('query-1', '🚪 Logged out');
    });

    it('treats the Codex logout button as unknown when Codex is not enabled', async () => {
        const {
            codexLogin, answerCallbackQuery, routeCallbackQuery,
        } = setup();

        const buttonPressResult = buttonPress({ data: CODEX_LOGOUT_BUTTON_DATA });

        await routeCallbackQuery(buttonPressResult);

        expect(codexLogin.handleLogoutButton).not.toHaveBeenCalled();
        expect(answerCallbackQuery).toHaveBeenCalledWith('query-1', '❓ Unknown button');
    });

    it('routes a Codex pairing button only from the owner chat', async () => {
        const {
            codexLogin, answerCallbackQuery, routeCallbackQuery,
        } = setup(true, true);

        const groupPress = buttonPress({
            data: ADD_CODEX_DEVICE_BUTTON_DATA,
            chatId: -100,
        });
        const strangerPress = buttonPress({
            data: ADD_CODEX_DEVICE_BUTTON_DATA,
            userId: 123,
        });
        const ownerPress = buttonPress({ data: ADD_CODEX_DEVICE_BUTTON_DATA });

        await routeCallbackQuery(groupPress);
        await routeCallbackQuery(strangerPress);
        expect(codexLogin.handlePairingButton).not.toHaveBeenCalled();

        await routeCallbackQuery(ownerPress);
        expect(codexLogin.handlePairingButton).toHaveBeenCalledExactlyOnceWith(ADD_CODEX_DEVICE_BUTTON_DATA, 3);
        expect(answerCallbackQuery).toHaveBeenCalledExactlyOnceWith('query-1', 'Pairing code sent');
    });

    it('treats the Claude and MCP buttons as unknown when Claude Code is not enabled', async () => {
        const {
            assistant, answerCallbackQuery, routeCallbackQuery,
        } = setup(true, true, false);

        for (const data of [
            CLAUDE_LOGIN_BUTTON_DATA,
            CLAUDE_LOGOUT_BUTTON_DATA,
            'mcp:login:datadog',
        ]) {
            const buttonPressResult = buttonPress({ data });

            await routeCallbackQuery(buttonPressResult);
        }

        expect(assistant.handleClaudeButton).not.toHaveBeenCalled();
        expect(assistant.handleMcpButton).not.toHaveBeenCalled();
        expect(answerCallbackQuery.mock.calls).toEqual([
            [
                'query-1',
                '❓ Unknown button',
            ],
            [
                'query-1',
                '❓ Unknown button',
            ],
            [
                'query-1',
                '❓ Unknown button',
            ],
        ]);
    });

    it('ignores presses of other users and chats without an answer', async () => {
        const {
            assistant, answerCallbackQuery, routeCallbackQuery,
        } = setup();

        const buttonPressResult2 = buttonPress({ userId: 7 });

        await routeCallbackQuery(buttonPressResult2);
        const buttonPressResult = buttonPress({ chatId: 7 });

        await routeCallbackQuery(buttonPressResult);

        expect(answerCallbackQuery).not.toHaveBeenCalled();
        expect(assistant.handleMcpButton).not.toHaveBeenCalled();
    });

    it('answers an unknown button and does nothing else', async () => {
        const {
            assistant, answerCallbackQuery, routeCallbackQuery,
        } = setup();

        const buttonPressResult = buttonPress({ data: 'mcp:login:bad name' });

        await routeCallbackQuery(buttonPressResult);

        expect(answerCallbackQuery).toHaveBeenCalledWith('query-1', '❓ Unknown button');
        expect(assistant.handleMcpButton).not.toHaveBeenCalled();
    });

    it('answers with an error when the button fails, and survives a failed answer', async () => {
        const {
            assistant, answerCallbackQuery, routeCallbackQuery,
        } = setup();

        vi.mocked(assistant.handleMcpButton).mockRejectedValueOnce(new Error('boom'));
        answerCallbackQuery.mockRejectedValueOnce(new Error('query is too old'));

        const buttonPressResult = buttonPress({});
        const routeCallbackQueryResult = routeCallbackQuery(buttonPressResult);

        await expect(routeCallbackQueryResult).resolves.toBeUndefined();
        expect(answerCallbackQuery).toHaveBeenCalledWith('query-1', '❌ Something went wrong, see the logs');
    });
});
