import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';

import {
    hasSharedCodexAuth, linkCodexAuth, linkCodexDaemonSocket, publishCodexAuth, removeSharedCodexAuth,
} from './agentHome';
import { runCommand } from './claude';
import {
    isCodexLoggedIn, logoutCodex, readLastConnectionError, spawnCodexDeviceLogin, startCodexDeviceLogin, startCodexPairing,
} from './codex';
import {
    type CodexLogin, type CodexLoginDependencies, createCodexLogin,
} from './codexLogin';
import { createCodexRemoteControl } from './codexRemoteControl';

export async function initializeCodexLogin(telegramMessages: Pick<CodexLoginDependencies, 'sendMarkdown' | 'editMarkdown'>, enqueue: CodexLoginDependencies['enqueue']): Promise<CodexLogin | undefined> {
    const codexHome = process.env.CODEX_HOME;

    if (codexHome === undefined) {
        return undefined;
    }

    const sharedAuthPath = requireEnv('CODEX_SHARED_AUTH_PATH');
    const daemonLogFolder = requireEnv('CODEX_DAEMON_LOG_FOLDER');
    const agentCodexHome = requireEnv('CODEX_AGENT_HOME');
    const socketFolder = requireEnv('CODEX_DAEMON_SOCKET_FOLDER');

    await linkCodexAuth(codexHome, sharedAuthPath);
    const socketPath = await linkCodexDaemonSocket({
        codexHome,
        agentCodexHome,
        socketFolder,
    });

    return createCodexLogin({
        enqueue,
        isLoggedIn: async () => await hasSharedCodexAuth(codexHome, sharedAuthPath) && isCodexLoggedIn(runCommand),
        publishAuth: () => publishCodexAuth(codexHome, sharedAuthPath),
        startLogin: () => startCodexDeviceLogin(spawnCodexDeviceLogin),
        logout: async () => {
            await logoutCodex(runCommand);
            await removeSharedCodexAuth(codexHome, sharedAuthPath);
        },
        startPairing: () => startCodexPairing(runCommand),
        remoteControl: createCodexRemoteControl(socketPath),
        readLastConnectionError: () => readLastConnectionError(daemonLogFolder),
        sendMarkdown: telegramMessages.sendMarkdown,
        editMarkdown: telegramMessages.editMarkdown,
    });
}
