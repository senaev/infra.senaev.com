import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';

import {
    linkCodexAuth, linkCodexDaemonSocket, removeSharedCodexAuth,
} from './agentHome';
import { runCommand } from './claude';
import {
    isCodexLoggedIn, logoutCodex, readLastConnectionError, spawnCodexDeviceLogin, startCodexDeviceLogin, startCodexPairing,
} from './codex';
import {
    type CodexLogin, type CodexLoginDependencies, createCodexLogin,
} from './codexLogin';

export async function initializeCodexLogin(telegramMessages: Pick<CodexLoginDependencies, 'sendMarkdown' | 'editMarkdown'>): Promise<CodexLogin | undefined> {
    const codexHome = process.env.CODEX_HOME;

    if (codexHome === undefined) {
        return undefined;
    }

    const sharedAuthPath = requireEnv('CODEX_SHARED_AUTH_PATH');
    const daemonLogFolder = requireEnv('CODEX_DAEMON_LOG_FOLDER');
    const agentCodexHome = process.env.CODEX_AGENT_HOME;
    const socketFolder = process.env.CODEX_DAEMON_SOCKET_FOLDER;

    await linkCodexAuth(codexHome, sharedAuthPath);

    if (agentCodexHome !== undefined && socketFolder !== undefined) {
        await linkCodexDaemonSocket({
            codexHome,
            agentCodexHome,
            socketFolder,
        });
    }

    return createCodexLogin({
        isLoggedIn: () => isCodexLoggedIn(runCommand),
        startLogin: () => startCodexDeviceLogin(spawnCodexDeviceLogin),
        logout: async () => {
            await logoutCodex(runCommand);
            await removeSharedCodexAuth(codexHome, sharedAuthPath);
        },
        startPairing: () => startCodexPairing(runCommand),
        readLastConnectionError: () => readLastConnectionError(daemonLogFolder),
        sendMarkdown: telegramMessages.sendMarkdown,
        editMarkdown: telegramMessages.editMarkdown,
    });
}
