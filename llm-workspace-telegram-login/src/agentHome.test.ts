import {
    chmod, lstat, mkdir, readFile, readlink, unlink, writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

import {
    describe, expect, it,
} from 'vitest';

import {
    hasSharedCodexAuth, linkCodexAuth, linkCodexDaemonSocket, publishCodexAuth, removeSharedCodexAuth, writeClaudeMcpServers,
} from './agentHome';

const SERVERS = {
    obsidian: {
        type: 'http',
        url: 'https://mcp.example.com/obsidian',
    },
};
const SERVERS_JSON = JSON.stringify(SERVERS);

async function readJson(path: string): Promise<unknown> {
    const text = await readFile(path, 'utf8');

    return JSON.parse(text);
}

async function isSymbolicLink(path: string): Promise<boolean> {
    const stats = await lstat(path);

    return stats.isSymbolicLink();
}

describe('writeClaudeMcpServers', () => {
    it('creates the user config with the servers', async () => {
        await mkdir('/home/a', { recursive: true });

        await writeClaudeMcpServers('/home/a', SERVERS_JSON);

        const config = await readJson('/home/a/.claude.json');

        expect(config).toEqual({ mcpServers: SERVERS });
    });

    it('replaces the servers and keeps the rest of the config', async () => {
        await mkdir('/home/b', { recursive: true });
        const existing = JSON.stringify({
            oauthAccount: { emailAddress: 'owner@example.com' },
            mcpServers: {
                old: {
                    type: 'stdio',
                    command: 'sh',
                },
            },
        });

        await writeFile('/home/b/.claude.json', existing);

        await writeClaudeMcpServers('/home/b', SERVERS_JSON);

        const config = await readJson('/home/b/.claude.json');

        expect(config).toEqual({
            oauthAccount: { emailAddress: 'owner@example.com' },
            mcpServers: SERVERS,
        });
    });

    it('rejects servers that are not a JSON object', async () => {
        const write = writeClaudeMcpServers('/home/c', '[]');

        await expect(write).rejects.toThrow('WORKSPACE_MCP_SERVERS');
    });
});

describe('linkCodexAuth', () => {
    it('shares a device login with owner-only permissions after the CLI replaces the symlink', async () => {
        const home = '/home/device/.codex';
        const local = join(home, 'auth.json');
        const shared = '/shared-device/auth.json';

        await mkdir('/shared-device');
        await linkCodexAuth(home, shared);
        const before = await hasSharedCodexAuth(home, shared);

        expect(before).toBe(false);
        await unlink(local);
        await writeFile(local, '{}');
        await chmod(local, 0o644);
        const privateOnly = await hasSharedCodexAuth(home, shared);

        expect(privateOnly).toBe(false);
        await publishCodexAuth(home, shared);
        const published = await hasSharedCodexAuth(home, shared);

        expect(published).toBe(true);
        const target = await readlink(local);

        expect(target).toBe(shared);
        const saved = await readJson(shared);

        expect(saved).toEqual({});
        expect((await lstat(shared)).mode & 0o777).toBe(0o600);
    });

    it('creates the folder and links auth.json to the shared file', async () => {
        await linkCodexAuth('/home/d/.codex', '/codex-credentials/auth.json');

        const target = await readlink('/home/d/.codex/auth.json');

        expect(target).toBe('/codex-credentials/auth.json');
    });

    it('replaces a file', async () => {
        await mkdir('/home/e/.codex', { recursive: true });
        await writeFile('/home/e/.codex/auth.json', '{}');

        await linkCodexAuth('/home/e/.codex', '/codex-credentials/auth.json');

        const linked = await isSymbolicLink('/home/e/.codex/auth.json');
        const target = await readlink('/home/e/.codex/auth.json');

        expect(linked).toBe(true);
        expect(target).toBe('/codex-credentials/auth.json');
    });
});

describe('linkCodexDaemonSocket', () => {
    it('links the socket that the daemon of the agent binds for its CODEX_HOME', async () => {
        await linkCodexDaemonSocket({
            codexHome: '/home/g/.codex',
            agentCodexHome: '/root/tmp.IV3fgQ9QVg/.codex',
            socketFolder: '/tmp/codex-daemon-0',
        });

        const target = await readlink('/home/g/.codex/app-server-control/app-server-control.sock');

        // The name that codex 0.170.0 gave the socket of a daemon with this CODEX_HOME.
        expect(target).toBe('/tmp/codex-daemon-0/3383eebba807bc4289c2bebe726c9a3932ee8260d0d7b5859811cac2257cb0e8');
    });

    it('replaces an older file', async () => {
        await mkdir('/home/h/.codex/app-server-control', { recursive: true });
        await writeFile('/home/h/.codex/app-server-control/app-server-control.sock', '');

        await linkCodexDaemonSocket({
            codexHome: '/home/h/.codex',
            agentCodexHome: '/home/codex/.codex',
            socketFolder: '/tmp/codex-daemon-0',
        });

        const linked = await isSymbolicLink('/home/h/.codex/app-server-control/app-server-control.sock');

        expect(linked).toBe(true);
    });
});

describe('removeSharedCodexAuth', () => {
    it('removes the shared file and makes the link again', async () => {
        await mkdir('/shared-f', { recursive: true });
        await writeFile('/shared-f/auth.json', '{}');
        await mkdir('/home/f/.codex', { recursive: true });

        await removeSharedCodexAuth('/home/f/.codex', '/shared-f/auth.json');

        const sharedStats = lstat('/shared-f/auth.json');
        const target = await readlink('/home/f/.codex/auth.json');

        await expect(sharedStats).rejects.toMatchObject({ code: 'ENOENT' });
        expect(target).toBe('/shared-f/auth.json');
    });
});
