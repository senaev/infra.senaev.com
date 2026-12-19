import { randomUUID } from 'node:crypto';
import {
    lstat, open, readFile, readlink, rename, rm, writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

import { isObject } from 'senaev-utils/src/types/Object/Object';
import { sha256Hex } from 'senaev-utils/src/utils/crypto/sha256/sha256';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import { ensureSymlink } from 'senaev-utils/src/utils/fs/symlink/symlink';

// This container has a HOME of its own, apart from the agents, which have no approvals and can
// write anything in theirs: `claude` and `codex` run here with the bot token next to them, so
// they must not read settings, hooks or MCP commands that an agent wrote. Only the credential
// files are shared, each in a folder of its own on the node.

// `claude mcp list` and `claude mcp login` need the servers of the workspace in the user config.
// The list comes from the Helm values, as in the claude-code container; the rest of the file is
// kept (the CLI writes the account and its own state there).
export async function writeClaudeMcpServers(homeFolder: string, mcpServersJson: string): Promise<void> {
    const mcpServers: unknown = JSON.parse(mcpServersJson);

    if (!isObject(mcpServers)) {
        throw new Error('WORKSPACE_MCP_SERVERS must be a JSON object');
    }

    const configPath = join(homeFolder, '.claude.json');
    let config: Record<string, unknown> = {};

    try {
        const text = await readFile(configPath, 'utf8');
        const parsed: unknown = JSON.parse(text);

        if (isObject(parsed)) {
            config = parsed;
        }
    } catch (error) {
        if (!isNotFoundError(error)) {
            throw error;
        }
    }

    const serialized = JSON.stringify({
        ...config,
        mcpServers,
    }, null, 2);

    await writeFile(configPath, serialized, { mode: 0o600 });
}

// Codex has no setting for the path of its login, only CODEX_HOME. Its auth.json here is a link
// to the shared file: Codex writes through the link, but `codex logout` removes the link itself,
// so it is made again after each logout.
export async function linkCodexAuth(codexHome: string, sharedAuthPath: string): Promise<void> {
    const authPath = join(codexHome, 'auth.json');

    await ensureSymlink(authPath, sharedAuthPath);
}

// Device login first logs out, unlinking auth.json. Publish the new private file on
// the shared mount before replacing it with the link. A rename across mounts fails.
export async function publishCodexAuth(codexHome: string, sharedAuthPath: string): Promise<void> {
    const authPath = join(codexHome, 'auth.json');
    const stats = await lstat(authPath);

    if (stats.isFile()) {
        const credentials = await readFile(authPath);
        const temporaryPath = `${sharedAuthPath}.${randomUUID()}.tmp`;

        // The shared directory is writable by the agent. Never follow a pre-existing link.
        const handle = await open(temporaryPath, 'wx', 0o600);

        try {
            try {
                await handle.writeFile(credentials);
            } finally {
                await handle.close();
            }

            await rename(temporaryPath, sharedAuthPath);
        } finally {
            await rm(temporaryPath, { force: true });
        }

        await linkCodexAuth(codexHome, sharedAuthPath);
    }
}

export async function hasSharedCodexAuth(codexHome: string, sharedAuthPath: string): Promise<boolean> {
    const authPath = join(codexHome, 'auth.json');

    try {
        const local = await lstat(authPath);

        return local.isSymbolicLink() && await readlink(authPath) === sharedAuthPath && (await lstat(sharedAuthPath)).isFile();
    } catch (error) {
        if (isNotFoundError(error)) {
            return false;
        }

        throw error;
    }
}

const CONTROL_SOCKET = join('app-server-control', 'app-server-control.sock');

// `codex remote-control pair` connects to CODEX_HOME/app-server-control/app-server-control.sock.
// The daemon of the codex container binds the real socket in the shared socket folder, named by
// the SHA-256 of that path in its own CODEX_HOME, and puts only a link in CODEX_HOME (codex 0.170.0,
// codex-rs/uds). The same link here reaches it without mounting the HOME of the agent.
export async function linkCodexDaemonSocket({
    codexHome, agentCodexHome, socketFolder,
}: {
    codexHome: string;
    agentCodexHome: string;
    socketFolder: string;
}): Promise<void> {
    const agentSocketPath = join(agentCodexHome, CONTROL_SOCKET);
    const socketName = sha256Hex(agentSocketPath);
    const socketPath = join(socketFolder, socketName);
    const symlinkPath = join(codexHome, CONTROL_SOCKET);

    await ensureSymlink(symlinkPath, socketPath);
}

// After `codex logout`: it removed only the link, so the shared file, which the codex container
// still reads, goes too, and the link comes back for the next login.
export async function removeSharedCodexAuth(codexHome: string, sharedAuthPath: string): Promise<void> {
    await rm(sharedAuthPath, { force: true });
    await linkCodexAuth(codexHome, sharedAuthPath);
}
