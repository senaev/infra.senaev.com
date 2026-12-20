import { getTelegramCommandFromMessage } from 'senaev-utils/src/utils/TelegramApi/getTelegramCommandFromMessage/getTelegramCommandFromMessage';
import type { TelegramCallbackQuery, TelegramMessage } from 'senaev-utils/src/utils/TelegramApi/types';

import { parseClaudeButtonData } from './claudeLogin';
import { CODEX_LOGOUT_BUTTON_DATA, type CodexLogin } from './codexLogin';
import { isCodexPairingButton } from './codexPairing';
import { logger } from './logger';
import type { LoginAssistant } from './loginAssistant';
import { parseMcpButtonData } from './mcp';

export type MessageRouterDependencies = {
    // The user id and the chat id are the same in a private chat, so one number is the only allowed chat.
    allowedUserId: number;
    // Only when the workspace enables Claude Code: its login folder is mounted in this container.
    assistant?: LoginAssistant;
    // Only when the workspace enables Codex: its login folder is mounted in this container.
    codexLogin?: CodexLogin;
    deleteMessage(chatId: number, messageId: number): Promise<void>;
    answerCallbackQuery(callbackQueryId: string, text: string): Promise<void>;
};

// The text of a message is never logged: it can be a login code or a redirect URL with a code.
export function createMessageRouter(dependencies: MessageRouterDependencies): (message: TelegramMessage) => Promise<void> {
    const { assistant } = dependencies;

    return async (message) => {
        const messageId = message.message_id;

        // Strangers get no answer at all, so the bot does not show that it exists.
        if (message.from?.id !== dependencies.allowedUserId || message.chat.id !== dependencies.allowedUserId) {
            logger.warn({
                messageId,
                userId: message.from?.id,
                chatId: message.chat.id,
            }, '⛔ Ignored a message from a user or chat that is not allowed');

            return;
        }

        const text = message.text?.trim();

        if (text === undefined || text === '') {
            logger.info({ messageId }, '👉 Ignored a message without text');

            return;
        }

        const command = getTelegramCommandFromMessage(text);

        if (command?.commandName === 'claude_mcp' && assistant !== undefined) {
            logger.info({ messageId }, '👉 Handling the /claude_mcp command');
            await assistant.handleMcpCommand();
            logger.info({ messageId }, '✅ Handled the /claude_mcp command');

            return;
        }

        if (command?.commandName === 'codex_pair' && dependencies.codexLogin !== undefined) {
            logger.info({ messageId }, '👉 Handling the /codex_pair command');
            await dependencies.codexLogin.handlePairCommand();
            logger.info({ messageId }, '✅ Handled the /codex_pair command');

            return;
        }

        if (command?.commandName === 'codex_auth' && dependencies.codexLogin !== undefined) {
            logger.info({ messageId }, '👉 Handling the /codex_auth command');
            await dependencies.codexLogin.handleAuthCommand();
            logger.info({ messageId }, '✅ Handled the /codex_auth command');

            return;
        }

        if (command?.commandName === 'claude_auth' && assistant !== undefined) {
            logger.info({ messageId }, '👉 Handling the /claude_auth command');
            await assistant.handleAuthCommand();
            logger.info({ messageId }, '✅ Handled the /claude_auth command');

            return;
        }

        if (command !== undefined) {
            logger.info({
                messageId,
                command: command.commandName,
            }, '👉 Ignored an unknown command');

            return;
        }

        // Only a Claude login takes a code or an address from a text message.
        if (assistant === undefined) {
            logger.info({ messageId }, '👉 Ignored a text message: Claude Code is off');

            return;
        }

        logger.info({ messageId }, '👉 Handling a text message');
        const wasCode = await assistant.handleText(text);

        if (!wasCode) {
            logger.info({ messageId }, '✅ Handled a text message that is not a login code');

            return;
        }

        logger.info({ messageId }, '✅ Handled a login code');

        // The code works once and is already used, but it does not need to stay in the chat.
        logger.info({ messageId }, '👉 Deleting the message with the login code');
        try {
            await dependencies.deleteMessage(message.chat.id, messageId);
            logger.info({ messageId }, '✅ Deleted the message with the login code');
        } catch (error) {
            logger.warn({
                err: error,
                messageId,
            }, '⚠️ Could not delete the message with the login code');
        }
    };
}

// The buttons of the MCP panel. As in the torrent search, the press is answered with a short
// notice once its action is done, and the panel message is rewritten in place.
export function createCallbackQueryRouter(dependencies: MessageRouterDependencies): (callbackQuery: TelegramCallbackQuery) => Promise<void> {
    async function answer(callbackQueryId: string, text: string): Promise<void> {
        try {
            await dependencies.answerCallbackQuery(callbackQueryId, text);
        } catch (error) {
            // A press older than a few minutes cannot be answered any more; its action is done.
            logger.warn({
                err: error,
                callbackQueryId,
            }, '⚠️ Could not answer a button press');
        }
    }

    const { assistant } = dependencies;

    return async (callbackQuery) => {
        const callbackQueryId = callbackQuery.id;
        const chatId = callbackQuery.message?.chat.id;

        if (callbackQuery.from.id !== dependencies.allowedUserId || (chatId !== undefined && chatId !== dependencies.allowedUserId)) {
            logger.warn({
                callbackQueryId,
                userId: callbackQuery.from.id,
                chatId,
            }, '⛔ Ignored a button press from a user or chat that is not allowed');

            return;
        }

        const data = callbackQuery.data ?? '';
        // The Claude and MCP buttons are unknown when the workspace has no Claude Code.
        const claudeAction = assistant === undefined ? undefined : parseClaudeButtonData(data);

        if (claudeAction !== undefined && assistant !== undefined) {
            const context = {
                callbackQueryId,
                action: claudeAction,
            };

            logger.info(context, '👉 Handling a Claude login button');

            try {
                const notice = await assistant.handleClaudeButton(claudeAction, callbackQuery.message?.message_id);

                logger.info(context, '✅ Handled a Claude login button');
                await answer(callbackQueryId, notice);
            } catch (error) {
                logger.error({
                    ...context,
                    err: error,
                }, '❌ Could not handle a Claude login button');
                await answer(callbackQueryId, '❌ Something went wrong, see the logs');
            }

            return;
        }

        if (data === CODEX_LOGOUT_BUTTON_DATA && dependencies.codexLogin !== undefined) {
            logger.info({ callbackQueryId }, '👉 Handling the Codex logout button');

            try {
                const notice = await dependencies.codexLogin.handleLogoutButton(callbackQuery.message?.message_id);

                logger.info({ callbackQueryId }, '✅ Handled the Codex logout button');
                await answer(callbackQueryId, notice);
            } catch (error) {
                logger.error({
                    callbackQueryId,
                    err: error,
                }, '❌ Could not handle the Codex logout button');
                await answer(callbackQueryId, '❌ Something went wrong, see the logs');
            }

            return;
        }

        if (dependencies.codexLogin !== undefined && isCodexPairingButton(data) && chatId === dependencies.allowedUserId) {
            try {
                const notice = await dependencies.codexLogin.handlePairingButton(data, callbackQuery.message?.message_id);

                await answer(callbackQueryId, notice);
            } catch {
                logger.error({ callbackQueryId }, '❌ Could not handle a Codex pairing button');
                await answer(callbackQueryId, '❌ Something went wrong, see the logs');
            }

            return;
        }

        const button = assistant === undefined ? undefined : parseMcpButtonData(data);

        if (button === undefined || assistant === undefined) {
            logger.info({ callbackQueryId }, '👉 Ignored an unknown button');
            await answer(callbackQueryId, '❓ Unknown button');

            return;
        }

        const context = {
            callbackQueryId,
            action: button.action,
            server: button.serverName,
        };

        logger.info(context, '👉 Handling an MCP button');

        try {
            const notice = await assistant.handleMcpButton(button.action, button.serverName, callbackQuery.message?.message_id);

            logger.info(context, '✅ Handled an MCP button');
            await answer(callbackQueryId, notice);
        } catch (error) {
            logger.error({
                ...context,
                err: error,
            }, '❌ Could not handle an MCP button');
            await answer(callbackQueryId, '❌ Something went wrong, see the logs');
        }
    };
}
