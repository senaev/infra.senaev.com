import { parseVaultFileResourceUri } from 'senaev-utils/src/obsidianVaultTools/vaultFileResource';
import { isObjectOrArray } from 'senaev-utils/src/types/Object/Object';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { isNumber } from 'senaev-utils/src/types/Number/Number';

import { logger } from '../logger';

import {
    findTool, listMcpTools, type ToolFamily, type ToolReply,
} from './toolFamilies';

// A minimal stateless MCP server over Streamable HTTP: every JSON-RPC request gets a plain
// `application/json` response, so there are no sessions and no SSE streams to manage.
// https://modelcontextprotocol.io/specification/2025-06-18/basic/transports#streamable-http

const SUPPORTED_PROTOCOL_VERSIONS = [
    '2025-06-18',
    '2025-03-26',
    '2024-11-05',
];
const LATEST_PROTOCOL_VERSION = '2025-06-18';

const JSON_RPC_INVALID_REQUEST = -32600;
const JSON_RPC_METHOD_NOT_FOUND = -32601;
const JSON_RPC_INVALID_PARAMS = -32602;

export type McpServerOptions = {
    /** `serverInfo.name` in the `initialize` result: each endpoint is its own server. */
    serverName?: string;
    signal?: AbortSignal;
    /** Per-tool auth policy that ChatGPT reads to show its account linking UI. */
    securitySchemes?: readonly Record<string, unknown>[];
};

type JsonRpcId = string | number | null;

export type JsonRpcResponse = {
    jsonrpc: '2.0';
    id: JsonRpcId;
} & ({ result: unknown } | { error: { code: number; message: string } });

function success(id: JsonRpcId, result: unknown): JsonRpcResponse {
    return {
        jsonrpc: '2.0',
        id,
        result,
    };
}

function failure(id: JsonRpcId, code: number, message: string): JsonRpcResponse {
    return {
        jsonrpc: '2.0',
        id,
        error: {
            code,
            message,
        },
    };
}

function toolResult(text: string, isError: boolean, structuredContent?: Record<string, unknown>) {
    return {
        content: [
            {
                type: 'text',
                text,
            },
        ],
        ...structuredContent && { structuredContent },
        isError,
    };
}

/**
 * Forwards the call unchanged and returns the backend reply as both structured content and
 * its JSON text, as the MCP spec recommends for structured results. A failed transport
 * becomes a tool error too, so ChatGPT can tell the user instead of retrying blind.
 */
async function forwardToolCall(family: ToolFamily, toolName: string, args: unknown) {
    let reply: ToolReply;

    try {
        reply = await family.call(toolName, args ?? {});
    } catch (error) {
        logger.error({
            err: error,
            tool: `${family.prefix}${toolName}`,
        }, '❌ Failed to call a backend tool');

        return toolResult(`${family.backendName} is not available right now: ${stringifyUnknownError(error)}`, true);
    }

    const serialized = JSON.stringify(reply.body);
    const result = toolResult(serialized, reply.isError, reply.body);
    // Only promote resource links from our download command, including its completed operation result.
    let payload: Record<string, unknown> | null = null;

    const isObsidian = family.prefix === 'obsidian-';

    if (isObsidian && toolName === 'download') {
        payload = reply.body;
    } else if (isObsidian && toolName === 'operation_result') {
        const { operation } = reply.body;

        if (isObjectOrArray(operation) && operation.tool === 'download' && isObjectOrArray(reply.body.result)) {
            payload = reply.body.result;
        }
    }

    if (reply.isError || payload === null) {
        return result;
    }

    if (isObjectOrArray(payload.resource) && payload.resource.type === 'resource_link') {
        return {
            ...result,
            content: [
                ...result.content,
                payload.resource,
            ],
        };
    }

    return result;
}

function callTool(params: unknown, families: readonly ToolFamily[]) {
    const found = isObjectOrArray(params) ? findTool(families, params.name) : null;

    return found === null || !isObjectOrArray(params)
        ? null
        : forwardToolCall(found.family, found.toolName, params.arguments);
}

/**
 * What to log about one message: the tool name, never its arguments. They can hold diary
 * text, file contents, secrets written to a file, and signed download URLs.
 */
export function describeMcpExchange(message: unknown, response: JsonRpcResponse | null) {
    const request = isObjectOrArray(message) ? message : {};
    const params = isObjectOrArray(request.params) ? request.params : {};

    return {
        method: request.method,
        tool: params.name,
        protocolVersion: params.protocolVersion,
        clientInfo: params.clientInfo,
        error: response !== null && 'error' in response ? response.error : undefined,
        isToolError: response !== null && 'result' in response && isObjectOrArray(response.result)
            ? response.result.isError
            : undefined,
    };
}

/**
 * Handles one JSON-RPC message. Returns `null` for notifications, which per the transport
 * spec get `202 Accepted` with no body.
 */
export async function handleMcpMessage(
    message: unknown,
    families: readonly ToolFamily[],
    {
        serverName = 'senaev', securitySchemes, signal,
    }: McpServerOptions = {}
): Promise<JsonRpcResponse | null> {
    if (!isObjectOrArray(message) || message.jsonrpc !== '2.0' || !isString(message.method)) {
        return failure(null, JSON_RPC_INVALID_REQUEST, 'Invalid JSON-RPC message');
    }

    const {
        id, method, params,
    } = message;

    if (id === undefined) {
        return null;
    }

    if (!isString(id) && !isNumber(id)) {
        return failure(null, JSON_RPC_INVALID_REQUEST, 'Invalid JSON-RPC id');
    }

    switch (method) {
    case 'initialize': {
        const requested = isObjectOrArray(params) ? params.protocolVersion : undefined;
        const protocolVersion = isString(requested) && SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
            ? requested
            : LATEST_PROTOCOL_VERSION;

        return success(id, {
            protocolVersion,
            capabilities: {
                tools: {},
                ...families.some((family) => {
                    return family.readResource !== undefined;
                }) && { resources: {} },
            },
            serverInfo: {
                name: serverName,
                version: '1.0.0',
            },
        });
    }

    case 'ping':
        return success(id, {});
    case 'resources/list':
        return success(id, { resources: [] });
    case 'resources/templates/list':
        return success(id, { resourceTemplates: [] });
    case 'resources/read': {
        const reader = families.find((family) => {
            return family.prefix === 'obsidian-' && family.readResource !== undefined;
        })?.readResource;

        if (reader === undefined || !isObjectOrArray(params) || !isString(params.uri)) {
            return failure(id, JSON_RPC_INVALID_PARAMS, 'Expected a vault resource URI');
        }

        try {
            parseVaultFileResourceUri(params.uri);
            const reply = await reader(params.uri, signal);

            if (reply.isError) {
                return failure(id, -32002, isString(reply.body.message) ? reply.body.message : 'File resource unavailable');
            }

            return success(id, { contents: reply.body.contents });
        } catch {
            // Do not expose backend addresses, tokens or file contents on transport errors.
            return failure(id, -32002, 'File resource unavailable; request a fresh download link');
        }
    }

    case 'tools/list':
        return success(id, {
            tools: listMcpTools(families).map((tool) => {
                return {
                    ...tool,
                    ...securitySchemes && { securitySchemes },
                };
            }),
        });
    case 'tools/call': {
        const result = await callTool(params, families);

        return result === null
            ? failure(id, JSON_RPC_INVALID_PARAMS, `Unknown tool, the tools are: ${listMcpTools(families).map((tool) => {
                return tool.name;
            }).join(', ')}`)
            : success(id, result);
    }

    default:
        return failure(id, JSON_RPC_METHOD_NOT_FOUND, `Method not found: ${method}`);
    }
}
