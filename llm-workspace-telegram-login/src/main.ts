import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';
import { createShutdownController } from 'senaev-utils/src/utils/process/createShutdownController';
import { answerTelegramCallbackQuery } from 'senaev-utils/src/utils/TelegramApi/answerTelegramCallbackQuery';
import { deleteTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/deleteTelegramMessage';
import { editTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/editTelegramMessage';
import { pollTelegramMessages } from 'senaev-utils/src/utils/TelegramApi/pollTelegramMessages';
import { sendTelegramEditableMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramEditableMessage';
import { sendTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramMessage';

import { initializeClaudeLogin } from './initializeClaudeLogin';
import { initializeCodexLogin } from './initializeCodexLogin';
import { logger } from './logger';
import type { AssistantDependencies } from './loginAssistant';
import { createCallbackQueryRouter, createMessageRouter } from './messageRouter';

const LOGIN_CHECK_INTERVAL_MS = 10 * 60 * 1000;

const subscribeShutdown = createShutdownController(
    process,
    (error) => logger.error(error, '❌ LLM workspace Telegram login shutdown failed')
);

// One step at a time: a login code must not be handled while a check still waits for its answer.
let queue: Promise<void> = Promise.resolve();

function enqueue(description: string, step: () => Promise<void>): Promise<void> {
    queue = queue.then(step).catch((error: unknown) => {
        logger.error(error, `❌ ${description} failed`);
    });

    return queue;
}

async function main(): Promise<void> {
    const token = requireEnv('TELEGRAM_BOT_TOKEN');
    const envValue = requireEnv('TELEGRAM_USER_ID');
    const allowedUserId = Number(envValue);

    if (!Number.isSafeInteger(allowedUserId)) {
        throw new Error('TELEGRAM_USER_ID must be a number');
    }

    const ownerChatId = String(allowedUserId);
    const telegramMessages: Pick<AssistantDependencies, 'sendMarkdown' | 'sendEditableMarkdown' | 'editMarkdown'> = {
        sendMarkdown: async (markdown, replyMarkup) => {
            await sendTelegramMessage({
                text: markdown,
                chatId: ownerChatId,
                token,
                disableLinkPreview: true,
                ...(replyMarkup !== undefined && { replyMarkup }),
            });
        },
        sendEditableMarkdown: (markdown, replyToMessageId) => {
            let sendFailed = false;
            const message = sendTelegramEditableMessage({
                text: markdown,
                chatId: ownerChatId,
                token,
                disableLinkPreview: true,
                replyMarkup: undefined,
                replyToMessageId,
                onSendError: (error) => {
                    sendFailed = true;
                    logger.error(error, '❌ Could not send a Telegram message');
                },
            });

            return {
                // An edit waits for the first send; when that failed, there is nothing to edit, and
                // the caller must know that the user saw nothing.
                edit: async (editedMarkdown, replyMarkup) => {
                    await message.edit({
                        text: editedMarkdown,
                        replyMarkup,
                    });

                    if (sendFailed) {
                        throw new Error('The Telegram message could not be sent');
                    }
                },
            };
        },
        editMarkdown: (messageId, markdown, replyMarkup) => editTelegramMessage({
            chatId: ownerChatId,
            messageId,
            text: markdown,
            token,
            disableLinkPreview: true,
            replyMarkup,
        }),
    };

    const assistant = await initializeClaudeLogin(telegramMessages);
    const codexLogin = await initializeCodexLogin(telegramMessages, enqueue);

    const routerDependencies = {
        allowedUserId,
        ...(assistant !== undefined && { assistant }),
        ...(codexLogin !== undefined && { codexLogin }),
        deleteMessage: (chatId: number, messageId: number) => deleteTelegramMessage({
            token,
            chatId: String(chatId),
            messageId,
        }),
        answerCallbackQuery: (callbackQueryId: string, text: string) => answerTelegramCallbackQuery({
            token,
            callbackQueryId,
            text,
        }),
    };
    const routeMessage = createMessageRouter(routerDependencies);
    const routeCallbackQuery = createCallbackQueryRouter(routerDependencies);

    subscribeShutdown(() => {
        assistant?.stop();
        codexLogin?.stop();
    });

    logger.info({
        claudeCode: assistant !== undefined,
        codex: codexLogin !== undefined,
    }, '🚀 LLM workspace Telegram login started');
    const checkAll = () => {
        if (assistant !== undefined) {
            void enqueue('Checking the login', () => assistant.checkLogin());
            void enqueue('Checking the MCP servers', () => assistant.checkMcpServers());
        }

        if (codexLogin !== undefined) {
            void enqueue('Checking the Codex login', () => codexLogin.checkLogin());
        }
    };

    checkAll();
    setInterval(checkAll, LOGIN_CHECK_INTERVAL_MS).unref();

    const polling = new AbortController();

    subscribeShutdown(() => polling.abort(new Error('Service stopping')));

    await pollTelegramMessages({
        token,
        signal: polling.signal,
        skipMessagesSentBeforeStart: true,
        onMessage: (message) => enqueue('Handling a message', () => routeMessage(message)),
        onCallbackQuery: (callbackQuery) => enqueue('Handling a button press', () => routeCallbackQuery(callbackQuery)),
        onError: (error) => logger.error(error, '❌ Polling Telegram failed'),
    });
}

// A failure of the polling is an unhandled rejection: Node prints it and exits with 1.
void main();
