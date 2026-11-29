import {
    mkdir, readFile, writeFile,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';
import { createShutdownController } from 'senaev-utils/src/utils/process/createShutdownController';
import { answerTelegramCallbackQuery } from 'senaev-utils/src/utils/TelegramApi/answerTelegramCallbackQuery';
import { deleteTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/deleteTelegramMessage';
import { editTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/editTelegramMessage';
import { pollTelegramMessages } from 'senaev-utils/src/utils/TelegramApi/pollTelegramMessages';
import { sendTelegramEditableMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramEditableMessage';
import { sendTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramMessage';
import { isString } from 'senaev-utils/src/utils/String/isString';

import {
    getAuthStatus, logoutClaude, runCommand,
} from './claude';
import {
    isCodexLoggedIn, logoutCodex, readLastConnectionError, spawnCodexDeviceLogin, startCodexDeviceLogin, startCodexPairing,
} from './codex';
import { type CodexLogin, createCodexLogin } from './codexLogin';
import { logger } from './logger';
import {
    spawnClaudeLogin, spawnMcpLogin, startLogin,
} from './login';
import { createLoginAssistant } from './loginAssistant';
import {
    listMcpServers, logoutMcpServer, MCP_LOGIN_REJECTION_PATTERN,
} from './mcp';
import { createCallbackQueryRouter, createMessageRouter } from './messageRouter';

const LOGIN_CHECK_INTERVAL_MS = 10 * 60 * 1000;
// In the HOME that both containers share, next to the Claude Code state.
const homedirResult = homedir();
const MCP_NOTICES_PATH = join(homedirResult, '.claude', 'telegram-login', 'mcp-notices.json');

async function readMcpNotices(): Promise<string[]> {
    try {
        const fileContents = await readFile(MCP_NOTICES_PATH, 'utf8');
        const parsed: unknown = JSON.parse(fileContents);

        return Array.isArray(parsed)
            ? parsed.filter((name) => {
                return isString(name);
            })
            : [];
    } catch (error) {
        // No file yet, or a broken one: at worst the notice comes once more.
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            logger.warn({ err: error }, '⚠️ Could not read the MCP notices, starting without them');
        }

        return [];
    }
}

async function writeMcpNotices(serverNames: string[]): Promise<void> {
    const directory = dirname(MCP_NOTICES_PATH);

    await mkdir(directory, { recursive: true });
    const serialized = JSON.stringify(serverNames);

    await writeFile(MCP_NOTICES_PATH, serialized);
}

const token = requireEnv('TELEGRAM_BOT_TOKEN');
const envValue = requireEnv('TELEGRAM_USER_ID');
const allowedUserId = Number(envValue);

if (!Number.isSafeInteger(allowedUserId)) {
    throw new Error('TELEGRAM_USER_ID must be a number');
}

const assistant = createLoginAssistant({
    getAuthStatus: () => {
        return getAuthStatus(runCommand);
    },
    startLogin: () => {
        return startLogin(spawnClaudeLogin);
    },
    logout: () => {
        return logoutClaude(runCommand);
    },
    listMcpServers: () => {
        return listMcpServers(runCommand);
    },
    // The CLI discovers the authorization server and may register a client before it prints the link.
    startMcpLogin: (serverName) => {
        return startLogin(() => {
            return spawnMcpLogin(serverName);
        }, {
            urlMs: 30_000,
            codeMs: 60_000,
        }, MCP_LOGIN_REJECTION_PATTERN);
    },
    logoutMcpServer: (serverName) => {
        return logoutMcpServer(runCommand, serverName);
    },
    readMcpNotices,
    writeMcpNotices,
    sendMarkdown: async (markdown, replyMarkup) => {
        await sendTelegramMessage({
            text: markdown,
            chatId: String(allowedUserId),
            token,
            disableLinkPreview: true,
            ...(replyMarkup !== undefined && { replyMarkup }),
        });
    },
    sendEditableMarkdown: (markdown, replyToMessageId) => {
        let sendFailed = false;
        const message = sendTelegramEditableMessage({
            text: markdown,
            chatId: String(allowedUserId),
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
    editMarkdown: (messageId, markdown, replyMarkup) => {
        return editTelegramMessage({
            chatId: String(allowedUserId),
            messageId,
            text: markdown,
            token,
            disableLinkPreview: true,
            replyMarkup,
        });
    },
    now: () => {
        return new Date();
    },
});
// The Codex login folder is mounted, and CODEX_HOME set, only when the workspace enables Codex.
const codexHome = process.env.CODEX_HOME;
const codexLogin: CodexLogin | undefined = codexHome === undefined
    ? undefined
    : createCodexLogin({
        isLoggedIn: () => {
            return isCodexLoggedIn(runCommand);
        },
        startLogin: () => {
            return startCodexDeviceLogin(spawnCodexDeviceLogin);
        },
        logout: () => {
            return logoutCodex(runCommand);
        },
        startPairing: () => {
            return startCodexPairing(runCommand);
        },
        readLastConnectionError: () => {
            return readLastConnectionError(codexHome);
        },
        sendMarkdown: async (markdown, replyMarkup) => {
            await sendTelegramMessage({
                text: markdown,
                chatId: String(allowedUserId),
                token,
                disableLinkPreview: true,
                ...(replyMarkup !== undefined && { replyMarkup }),
            });
        },
        editMarkdown: async (messageId, markdown, replyMarkup) => {
            await editTelegramMessage({
                chatId: String(allowedUserId),
                messageId,
                text: markdown,
                token,
                disableLinkPreview: true,
                replyMarkup,
            });
        },
    });
const routerDependencies = {
    allowedUserId,
    assistant,
    ...(codexLogin !== undefined && { codexLogin }),
    deleteMessage: (chatId: number, messageId: number) => {
        return deleteTelegramMessage({
            token,
            chatId: String(chatId),
            messageId,
        });
    },
    answerCallbackQuery: (callbackQueryId: string, text: string) => {
        return answerTelegramCallbackQuery({
            token,
            callbackQueryId,
            text,
        });
    },
};
const routeMessage = createMessageRouter(routerDependencies);
const routeCallbackQuery = createCallbackQueryRouter(routerDependencies);

const subscribeShutdown = createShutdownController(
    process,
    (error) => {
        return logger.error(error, '❌ Telegram login helper shutdown failed');
    }
);

subscribeShutdown(() => {
    assistant.stop();
    codexLogin?.stop();
});

// One step at a time: a login code must not be handled while a check still waits for its answer.
let queue: Promise<void> = Promise.resolve();

function enqueue(description: string, step: () => Promise<void>): Promise<void> {
    queue = queue.then(step).catch((error: unknown) => {
        logger.error(error, `❌ ${description} failed`);
    });

    return queue;
}

function main(): Promise<void> {
    logger.info({ codex: codexLogin !== undefined }, '🚀 Telegram login helper started');
    const checkAll = () => {
        void enqueue('Checking the login', () => {
            return assistant.checkLogin();
        });
        void enqueue('Checking the MCP servers', () => {
            return assistant.checkMcpServers();
        });

        if (codexLogin !== undefined) {
            void enqueue('Checking the Codex login', () => {
                return codexLogin.checkLogin();
            });
        }
    };

    checkAll();
    setInterval(checkAll, LOGIN_CHECK_INTERVAL_MS).unref();

    const polling = new AbortController();

    subscribeShutdown(() => {
        return polling.abort(new Error('Service stopping'));
    });

    return pollTelegramMessages({
        token,
        signal: polling.signal,
        skipMessagesSentBeforeStart: true,
        onMessage: (message) => {
            return enqueue('Handling a message', () => {
                return routeMessage(message);
            });
        },
        onCallbackQuery: (callbackQuery) => {
            return enqueue('Handling a button press', () => {
                return routeCallbackQuery(callbackQuery);
            });
        },
        onError: (error) => {
            return logger.error(error, '❌ Polling Telegram failed');
        },
    });
}

// A failure of the polling is an unhandled rejection: Node prints it and exits with 1.
void main();
