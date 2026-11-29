import {
    describe, expect, it,
} from 'vitest';

import type { CommandRunner } from './claude';
import {
    listMcpServers, logoutMcpServer, MCP_LOGIN_REJECTION_PATTERN, mcpButtonData, parseMcpButtonData, parseMcpList,
} from './mcp';

// The output of `claude mcp list` of Claude Code 2.1.325.
const OUTPUT = [
    'Checking MCP server health…',
    '',
    'datadog: https://mcp.datadoghq.eu/v1/mcp?toolsets=core,software-delivery (HTTP) - ! Needs authentication',
    'grafana: https://mcp.senaev.com/grafana (HTTP) - ✓ Connected',
    'my-server: https://example.com/a-b - c (HTTP) - \u001b[31m✗ Failed to connect\u001b[39m',
    '',
].join('\n');

describe('parseMcpList', () => {
    it('reads the name and the status of each server', () => {
        const parsedMcpList = parseMcpList(OUTPUT);

        expect(parsedMcpList).toEqual([
            {
                name: 'datadog',
                status: 'Needs authentication',
                needsLogin: true,
            },
            {
                name: 'grafana',
                status: 'Connected',
                needsLogin: false,
            },
            {
                name: 'my-server',
                status: 'Failed to connect',
                needsLogin: false,
            },
        ]);
    });

    it('gives no servers when none are configured', () => {
        const parsedMcpList = parseMcpList('No MCP servers configured. Use `claude mcp add` to add a server.\n');

        expect(parsedMcpList).toEqual([]);
    });
});

describe('listMcpServers', () => {
    it('fails when the command fails', async () => {
        const run: CommandRunner = () => {
            return Promise.resolve({
                stdout: '',
                exitCode: 1,
            });
        };

        const listMcpServersResult = listMcpServers(run);

        await expect(listMcpServersResult).rejects.toThrow('exit code 1');
    });
});

describe('MCP_LOGIN_REJECTION_PATTERN', () => {
    it('matches the line that claude mcp login prints for a wrong redirect URL', () => {
        const output = 'Or paste the redirect URL here: http://localhost:1234/callback?code=bad&state=wrong\r\n' + 'That doesn\'t look like a redirect URL for this sign-in — paste the full address from the browser page this sign-in opened.\r\n';

        const trimmed = MCP_LOGIN_REJECTION_PATTERN.exec(output)?.[0].trim();

        expect(trimmed).toBe('That doesn\'t look like a redirect URL for this sign-in — paste the full address from the browser page this sign-in opened.');
    });
});

describe('the MCP button data', () => {
    it('goes there and back', () => {
        const parsedMcpButtonData = parseMcpButtonData(mcpButtonData('logout', 'my_server-1') ?? '');

        expect(parsedMcpButtonData).toEqual({
            action: 'logout',
            serverName: 'my_server-1',
        });
    });

    it('is not made for a name longer than Telegram allows', () => {
        const repeatResult = 'x'.repeat(60);
        const mcpButtonDataResult = mcpButtonData('logout', repeatResult);

        expect(mcpButtonDataResult).toBeUndefined();
    });

    it('takes no other data', () => {
        for (const data of [
            'mcp:remove:datadog',
            'mcp:login:',
            'mcp:login:a b',
            'other',
        ]) {
            const parsedMcpButtonData = parseMcpButtonData(data);

            expect(parsedMcpButtonData).toBeUndefined();
        }
    });
});

describe('logoutMcpServer', () => {
    it('runs claude mcp logout and fails when the command fails', async () => {
        const calls: string[][] = [];
        const run: CommandRunner = (file, args) => {
            calls.push([
                file,
                ...args,
            ]);

            return Promise.resolve({
                stdout: '',
                exitCode: calls.length === 1 ? 0 : 1,
            });
        };

        await logoutMcpServer(run, 'datadog');
        const logoutMcpServerResult = logoutMcpServer(run, 'nosuch');

        await expect(logoutMcpServerResult).rejects.toThrow('exit code 1');
        expect(calls[0]).toEqual([
            'claude',
            'mcp',
            'logout',
            'datadog',
        ]);
    });
});
