import type { CommandRunner } from './claude';

export type McpServer = {
    name: string;
    // As the CLI prints it, without the leading symbol: "Connected", "Needs authentication"...
    status: string;
    needsLogin: boolean;
};

// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE = /\u001b\[[0-9;?]*[A-Za-z]/g;
// "datadog: https://mcp.datadoghq.eu/v1/mcp (HTTP) - ! Needs authentication". The last " - "
// separates the status, so a dash in the URL does not matter.
const SERVER_LINE = /^([\w-]+): .* - (?:[^\p{L}\p{N}\s]+\s+)?(.+)$/u;
const NEEDS_LOGIN = /needs authentication/i;

// The prompt `claude mcp login` shows again after a redirect URL that it does not accept.
export const MCP_LOGIN_REJECTION_PATTERN = /^.*doesn't look like a redirect URL.*$/m;

export function parseMcpList(stdout: string): McpServer[] {
    return stdout
        .replace(ANSI_ESCAPE, '')
        .split('\n')
        .map((line) => {
            const trimmedText = line.trim();

            return SERVER_LINE.exec(trimmedText);
        })
        .filter((match) => {
            return match !== null;
        })
        .map(([
            , name = '',
            status = '',
        ]) => {
            return {
                name,
                status: status.trim(),
                needsLogin: NEEDS_LOGIN.test(status),
            };
        });
}

// The servers come from the user config in HOME, which start.sh writes. The command checks the
// health of every server, so it takes a few seconds.
export async function listMcpServers(run: CommandRunner): Promise<McpServer[]> {
    const { stdout, exitCode } = await run('claude', [
        'mcp',
        'list',
    ]);

    if (exitCode !== 0) {
        throw new Error(`claude mcp list failed with exit code ${exitCode}`);
    }

    return parseMcpList(stdout);
}

export type McpButtonAction = 'login' | 'logout';

const BUTTON_DATA = /^mcp:(login|logout):([\w-]+)$/;
const MAX_CALLBACK_DATA_BYTES = 64;

// undefined when the data would be longer than Telegram allows.
export function mcpButtonData(action: McpButtonAction, serverName: string): string | undefined {
    const data = `mcp:${action}:${serverName}`;

    return Buffer.byteLength(data) <= MAX_CALLBACK_DATA_BYTES ? data : undefined;
}

export function parseMcpButtonData(data: string): {
    action: McpButtonAction;
    serverName: string;
} | undefined {
    const match = BUTTON_DATA.exec(data);

    if (match === null) {
        return undefined;
    }

    const [
        , action,
        serverName,
    ] = match;

    return action === undefined || serverName === undefined
        ? undefined
        : {
            action: action as McpButtonAction,
            serverName,
        };
}

// Removes the stored OAuth tokens of the server; the server stays in the config.
export async function logoutMcpServer(run: CommandRunner, serverName: string): Promise<void> {
    const { stdout, exitCode } = await run('claude', [
        'mcp',
        'logout',
        serverName,
    ]);

    if (exitCode !== 0) {
        const lastLine = stdout.trim().split('\n').at(-1) ?? '';

        throw new Error(`claude mcp logout failed with exit code ${exitCode}${lastLine === '' ? '' : `: ${lastLine.slice(0, 200)}`}`);
    }
}
