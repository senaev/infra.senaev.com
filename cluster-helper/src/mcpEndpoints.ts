import type { FastifyPluginAsync, FastifyReply } from 'fastify';

import { grafanaMcpProxy } from './grafanaMcp/grafanaMcpProxy';
import type { AuthorizationServer, LoginAttempt } from './oauth/authorizationServer';
import type { GoogleLogin } from './oauth/googleLogin';
import { oauthRoutes } from './oauth/registerOAuthRoutes';
import { sendBearerChallenge } from './oauth/sendBearerChallenge';

export const OBSIDIAN_MCP_PATH = '/obsidian';
export const CODE_MCP_PATH = '/code-tools';
export const GRAFANA_MCP_PATH = '/grafana';
export const TELEGRAM_MCP_PATH = '/telegram';
export const NODE_SHELL_MCP_PATH = '/node-shell';
export const FAMILY_CALENDAR_MCP_PATH = '/family-calendar';
export const TRANSCRIBER_MCP_PATH = '/transcriber';

// Each endpoint is its own OAuth resource, and a token is valid only for the one it was issued
// for. /obsidian is first: it is the default for clients that send no `resource`.
export const MCP_PATHS = [
    OBSIDIAN_MCP_PATH,
    CODE_MCP_PATH,
    GRAFANA_MCP_PATH,
    TELEGRAM_MCP_PATH,
    NODE_SHELL_MCP_PATH,
    FAMILY_CALENDAR_MCP_PATH,
    TRANSCRIBER_MCP_PATH,
] as const;

/** Answers one JSON-RPC message of an MCP server that cluster-helper serves itself. */
export type ReplyToMcpMessage = (message: unknown, reply: FastifyReply) => Promise<unknown>;

export function mcpResource(mcpDomain: string, path: string): string {
    return `https://${mcpDomain}${path}`;
}

export function mcpResourceMetadataUrl(mcpDomain: string, path: string): string {
    return `https://${mcpDomain}/.well-known/oauth-protected-resource${path}`;
}

export function mcpResources(mcpDomain: string): readonly [string, ...string[]] {
    const [
        first,
        ...rest
    ] = MCP_PATHS;

    return [
        mcpResource(mcpDomain, first),
        ...rest.map((path) => mcpResource(mcpDomain, path)),
    ];
}

export type McpEndpointsOptions = {
    /** Must be created with `mcpResources(mcpDomain)`. */
    authorizationServer: AuthorizationServer;
    googleLogin: GoogleLogin;
    onLoginAttempt?: (attempt: LoginAttempt) => void;
    authDomain: string;
    mcpDomain: string;
    replyToObsidianMessage: ReplyToMcpMessage;
    replyToCodeMessage: ReplyToMcpMessage;
    replyToTelegramMessage: ReplyToMcpMessage;
    replyToNodeShellMessage: ReplyToMcpMessage;
    replyToFamilyCalendarMessage: ReplyToMcpMessage;
    replyToTranscriberMessage: ReplyToMcpMessage;
    grafanaUpstreamUrl: string;
    fetch?: typeof fetch;
};

/**
 * The OAuth-protected MCP endpoints on `mcpDomain`, and the authorization server routes for them.
 */
export const mcpEndpoints: FastifyPluginAsync<McpEndpointsOptions> = async (instance, {
    authorizationServer,
    googleLogin,
    onLoginAttempt,
    authDomain,
    mcpDomain,
    replyToObsidianMessage,
    replyToCodeMessage,
    replyToTelegramMessage,
    replyToNodeShellMessage,
    replyToFamilyCalendarMessage,
    replyToTranscriberMessage,
    grafanaUpstreamUrl,
    fetch,
}) => {
    await instance.register(oauthRoutes, {
        authorizationServer,
        googleLogin,
        ...(onLoginAttempt !== undefined && { onLoginAttempt }),
        authDomain,
        mcpDomain,
        mcpPaths: MCP_PATHS,
    });

    const onMcpDomain = { constraints: { host: mcpDomain } };

    const localMcpServers: readonly (readonly [string, ReplyToMcpMessage])[] = [
        [
            OBSIDIAN_MCP_PATH,
            replyToObsidianMessage,
        ],
        [
            CODE_MCP_PATH,
            replyToCodeMessage,
        ],
        [
            TELEGRAM_MCP_PATH,
            replyToTelegramMessage,
        ],
        [
            NODE_SHELL_MCP_PATH,
            replyToNodeShellMessage,
        ],
        [
            FAMILY_CALENDAR_MCP_PATH,
            replyToFamilyCalendarMessage,
        ],
        [
            TRANSCRIBER_MCP_PATH,
            replyToTranscriberMessage,
        ],
    ];

    for (const [
        path,
        replyToMessage,
    ] of localMcpServers) {
        instance.post<{ Body: unknown }>(path, onMcpDomain, async (request, reply) => {
            const mcpResourceResult = mcpResource(mcpDomain, path);
            const check = await authorizationServer.checkAccessToken(request.headers.authorization, mcpResourceResult);

            if (check.kind !== 'valid') {
                return sendBearerChallenge(reply, {
                    check,
                    resourceMetadataUrl: mcpResourceMetadataUrl(mcpDomain, path),
                });
            }

            return replyToMessage(request.body, reply);
        });

        // No server-initiated SSE stream: the transport spec says to answer GET with 405.
        instance.get(path, onMcpDomain, (_request, reply) => reply.code(405).header('Allow', 'POST').send());
    }

    await instance.register(grafanaMcpProxy, {
        path: GRAFANA_MCP_PATH,
        mcpDomain,
        resourceMetadataUrl: mcpResourceMetadataUrl(mcpDomain, GRAFANA_MCP_PATH),
        checkAccessToken: (authorizationHeader) => {
            const mcpResourceResult = mcpResource(mcpDomain, GRAFANA_MCP_PATH);

            return authorizationServer.checkAccessToken(authorizationHeader, mcpResourceResult);
        },
        upstreamUrl: grafanaUpstreamUrl,
        ...(fetch !== undefined && { fetch }),
    });
};
