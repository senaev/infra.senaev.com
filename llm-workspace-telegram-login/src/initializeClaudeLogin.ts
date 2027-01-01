import {
    mkdir, readFile, writeFile,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { writeClaudeMcpServers } from './agentHome';
import {
    getAuthStatus, logoutClaude, runCommand,
} from './claude';
import { logger } from './logger';
import {
    spawnClaudeLogin, spawnMcpLogin, startLogin,
} from './login';
import {
    type AssistantDependencies, createLoginAssistant, type LoginAssistant,
} from './loginAssistant';
import {
    listMcpServers, logoutMcpServer, MCP_LOGIN_REJECTION_PATTERN,
} from './mcp';

async function readMcpNotices(path: string): Promise<string[]> {
    try {
        const fileContents = await readFile(path, 'utf8');
        const parsed: unknown = JSON.parse(fileContents);

        if (Array.isArray(parsed)) {
            return parsed.filter((name) => isString(name));
        }

        return [];
    } catch (error) {
        // No file yet, or a broken one: at worst the notice comes once more.
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            logger.warn({ err: error }, '⚠️ Could not read the MCP notices, starting without them');
        }

        return [];
    }
}

async function writeMcpNotices(path: string, serverNames: string[]): Promise<void> {
    const directory = dirname(path);

    await mkdir(directory, { recursive: true });
    const serialized = JSON.stringify(serverNames);

    await writeFile(path, serialized);
}

export async function initializeClaudeLogin(telegramMessages: Pick<AssistantDependencies, 'sendMarkdown' | 'sendEditableMarkdown' | 'editMarkdown'>): Promise<LoginAssistant | undefined> {
    if (requireEnv('CLAUDE_CODE_ENABLED') !== 'true') {
        return undefined;
    }

    const home = homedir();
    const mcpNoticesPath = join(home, '.claude', 'telegram-login', 'mcp-notices.json');
    const mcpServersJson = requireEnv('WORKSPACE_MCP_SERVERS');

    await writeClaudeMcpServers(home, mcpServersJson);

    return createLoginAssistant({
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
        readMcpNotices: () => readMcpNotices(mcpNoticesPath),
        writeMcpNotices: (serverNames) => writeMcpNotices(mcpNoticesPath, serverNames),
        ...telegramMessages,
        now: () => new Date(),
    });
}
