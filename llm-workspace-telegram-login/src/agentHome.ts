import { createHash } from 'node:crypto';
import {
    lstat, mkdir, readFile, readlink, rm, symlink, writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';

// This container has a HOME of its own, apart from the agents, which have no approvals and can
// write anything in theirs: `claude` and `codex` run here with the bot token next to them, so
// they must not read settings, hooks or MCP commands that an agent wrote. Only the credential
// files are shared, each in a folder of its own on the node.

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// `claude mcp list` and `claude mcp login` need the servers of the workspace in the user config.
// The list comes from the Helm values, as in the claude-code container; the rest of the file is
// kept (the CLI writes the account and its own state there).
export async function writeClaudeMcpServers(homeFolder: string, mcpServersJson: string): Promise<void> {
    const mcpServers: unknown = JSON.parse(mcpServersJson);

    if (!isPlainObject(mcpServers)) {
        throw new Error('WORKSPACE_MCP_SERVERS must be a JSON object');
    }

    const configPath = join(homeFolder, '.claude.json');
    let config: Record<string, unknown> = {};

    try {
        const text = await readFile(configPath, 'utf8');
        const parsed: unknown = JSON.parse(text);

        if (isPlainObject(parsed)) {
            config = parsed;
        }
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            throw error;
        }
    }

    const serialized = JSON.stringify({
        ...config,
        mcpServers,
    }, null, 2);

    await writeFile(configPath, serialized, { mode: 0o600 });
}

async function isLinkTo(path: string, target: string): Promise<boolean> {
    try {
        const stats = await lstat(path);

        if (!stats.isSymbolicLink()) {
            return false;
        }

        const linkTarget = await readlink(path);

        return linkTarget === target;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return false;
        }

        throw error;
    }
}

// Replaces whatever is at the path (a file or another link) with a link to the target.
async function replaceWithLink(path: string, target: string): Promise<void> {
    const folder = dirname(path);

    await mkdir(folder, {
        recursive: true,
        mode: 0o700,
    });
    await rm(path, { force: true });
    await symlink(target, path);
}

// Codex has no setting for the path of its login, only CODEX_HOME. Its auth.json here is a link
// to the shared file: Codex writes through the link, but `codex logout` removes the link itself,
// so it is made again after each logout.
export async function linkCodexAuth(codexHome: string, sharedAuthPath: string): Promise<void> {
    const authPath = join(codexHome, 'auth.json');
    const linked = await isLinkTo(authPath, sharedAuthPath);

    if (!linked) {
        await replaceWithLink(authPath, sharedAuthPath);
    }
}

const CONTROL_SOCKET = join('app-server-control', 'app-server-control.sock');

// `codex remote-control pair` connects to CODEX_HOME/app-server-control/app-server-control.sock.
// The daemon of the codex container binds the real socket in the shared socket folder, named by
// the SHA-256 of that path in its own CODEX_HOME, and puts only a link in CODEX_HOME (codex 0.170.0,
// codex-rs/uds). The same link here reaches it without mounting the HOME of the agent.
export async function linkCodexDaemonSocket(codexHome: string, agentCodexHome: string, socketFolder: string): Promise<void> {
    const agentSocketPath = join(agentCodexHome, CONTROL_SOCKET);
    const socketName = createHash('sha256').update(agentSocketPath).digest('hex');
    const socketPath = join(socketFolder, socketName);
    const linkPath = join(codexHome, CONTROL_SOCKET);

    await replaceWithLink(linkPath, socketPath);
}

// After `codex logout`: it removed only the link, so the shared file, which the codex container
// still reads, goes too, and the link comes back for the next login.
export async function removeSharedCodexAuth(codexHome: string, sharedAuthPath: string): Promise<void> {
    await rm(sharedAuthPath, { force: true });
    await linkCodexAuth(codexHome, sharedAuthPath);
}
