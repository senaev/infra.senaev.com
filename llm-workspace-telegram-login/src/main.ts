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
import {
    linkCodexAuth, linkCodexDaemonSocket, removeSharedCodexAuth, writeClaudeMcpServers,
} from './agentHome';
import { logger } from './logger';
import {
    spawnClaudeLogin, spawnMcpLogin, startLogin,
} from './login';
import { createLoginAssistant, type LoginAssistant } from './loginAssistant';
import {
    listMcpServers, logoutMcpServer, MCP_LOGIN_REJECTION_PATTERN,
} from './mcp';
import { createCallbackQueryRouter, createMessageRouter } from './messageRouter';

const LOGIN_CHECK_INTERVAL_MS = 10 * 60 * 1000;
// In the HOME of this container, a folder of its own on the node.
const homedirResult = homedir();
const MCP_NOTICES_PATH = join(homedirResult, '.claude', 'telegram-login', 'mcp-notices.json');

async function readMcpNotices(): Promise<string[]> {
    try {
        const fileContents = await readFile(MCP_NOTICES_PATH, 'utf8');
        const parsed: unknown = JSON.parse(fileContents);

        return Array.isArray(parsed) ? parsed.filter((name) => isString(name)) : [];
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

// The folder of the Claude Code credentials (CLAUDE_SECURESTORAGE_CONFIG_DIR) is mounted only when
// the workspace enables Claude Code.
const claudeCodeEnabled = requireEnv('CLAUDE_CODE_ENABLED') === 'true';
const mcpServersJson = claudeCodeEnabled ? requireEnv('WORKSPACE_MCP_SERVERS') : undefined;
const assistant: LoginAssistant | undefined = claudeCodeEnabled
    ? createLoginAssistant({
        getAuthStatus: () => getAuthStatus(runCommand),
        startLogin: () => startLogin(spawnClaudeLogin),
        logout: () => logoutClaude(runCommand),
        listMcpServers: () => listMcpServers(runCommand),
        // The CLI discovers the authorization server and may register a client before it prints the link.
        startMcpLogin: (serverName) => startLogin(() => spawnMcpLogin(serverName), {
            urlMs: 30_000,
            codeMs: 60_000,
        }, MCP_LOGIN_REJECTION_PATTERN),
        logoutMcpServer: (serverName) => logoutMcpServer(runCommand, serverName),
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
        editMarkdown: (messageId, markdown, replyMarkup) => editTelegramMessage({
            chatId: String(allowedUserId),
            messageId,
            text: markdown,
            token,
            disableLinkPreview: true,
            replyMarkup,
        }),
        now: () => new Date(),
    })
    : undefined;
// CODEX_HOME is set, and the Codex credentials and daemon folders are mounted, only when the
// workspace enables Codex.
const codexHome = process.env.CODEX_HOME;
const codexSharedAuthPath = codexHome === undefined ? undefined : requireEnv('CODEX_SHARED_AUTH_PATH');
const codexDaemonLogFolder = codexHome === undefined ? undefined : requireEnv('CODEX_DAEMON_LOG_FOLDER');
// Only with remote control: the CODEX_HOME of the codex container and the folder of its daemon socket.
const codexAgentHome = process.env.CODEX_AGENT_HOME;
const codexDaemonSocketFolder = process.env.CODEX_DAEMON_SOCKET_FOLDER;

const codexLogin: CodexLogin | undefined = codexHome === undefined || codexSharedAuthPath === undefined || codexDaemonLogFolder === undefined
    ? undefined
    : createCodexLogin({
        isLoggedIn: () => isCodexLoggedIn(runCommand),
        startLogin: () => startCodexDeviceLogin(spawnCodexDeviceLogin),
        logout: async () => {
            await logoutCodex(runCommand);
            await removeSharedCodexAuth(codexHome, codexSharedAuthPath);
        },
        startPairing: () => startCodexPairing(runCommand),
        readLastConnectionError: () => readLastConnectionError(codexDaemonLogFolder),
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

const subscribeShutdown = createShutdownController(
    process,
    (error) => logger.error(error, '❌ LLM workspace Telegram login shutdown failed')
);

subscribeShutdown(() => {
    assistant?.stop();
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

async function main(): Promise<void> {
    if (mcpServersJson !== undefined) {
        await writeClaudeMcpServers(homedirResult, mcpServersJson);
    }

    if (codexHome !== undefined && codexSharedAuthPath !== undefined) {
        await linkCodexAuth(codexHome, codexSharedAuthPath);

        if (codexAgentHome !== undefined && codexDaemonSocketFolder !== undefined) {
            await linkCodexDaemonSocket({
                codexHome,
                agentCodexHome: codexAgentHome,
                socketFolder: codexDaemonSocketFolder,
            });
        }
    }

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
