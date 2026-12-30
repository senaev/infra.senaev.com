import { CODE_MCP_TOOL_DEFINITIONS, CODE_TOOL_PREFIX } from 'senaev-utils/src/codeTools/codeToolDefinitions';
import { OBSIDIAN_TOOL_PREFIX, VAULT_MCP_TOOL_DEFINITIONS } from 'senaev-utils/src/obsidianVaultTools/vaultToolDefinitions';
import type { ToolDefinition } from 'senaev-utils/src/toolServer/toolDefinition';
import { TRANSCRIBER_MCP_TOOL_DEFINITIONS, TRANSCRIBER_TOOL_PREFIX } from 'senaev-utils/src/transcriber/transcriberToolDefinitions';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { hasOwnProperty } from 'senaev-utils/src/utils/Object/hasOwnProperty/hasOwnProperty';
import { getObjectEntries } from 'senaev-utils/src/utils/Object/getObjectEntries/getObjectEntries';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

export type ToolReply = {
    isError: boolean;
    body: JsonObject;
};

/** Runs one backend tool with the arguments exactly as ChatGPT sent them. */
export type CallTool = (toolName: string, args: unknown) => Promise<ToolReply>;

/**
 * A group of MCP tools served by one backend. The definitions are shared with the backend,
 * which validates every argument; they are compiled in rather than fetched, so tools/list
 * works also when the backend is down.
 */
export type ToolFamily = {
    prefix: string;
    definitions: Readonly<Record<string, ToolDefinition>>;
    /** Names the backend in the error that ChatGPT gets when it cannot be reached. */
    backendName: string;
    call: CallTool;
    readResource?: (uri: string, signal?: AbortSignal) => Promise<ToolReply>;
};

export type McpTool = ToolDefinition & { name: string };

export function createObsidianToolFamily({
    callVaultTool, readVaultResource,
}: { callVaultTool: CallTool; readVaultResource?: (uri: string, signal?: AbortSignal) => Promise<ToolReply> }): ToolFamily {
    return {
        prefix: OBSIDIAN_TOOL_PREFIX,
        definitions: VAULT_MCP_TOOL_DEFINITIONS,
        backendName: 'The Obsidian vault',
        call: callVaultTool,
        ...readVaultResource !== undefined && { readResource: readVaultResource },
    };
}

export function createCodeToolFamily({ callCodeTool }: { callCodeTool: CallTool }): ToolFamily {
    return {
        prefix: CODE_TOOL_PREFIX,
        definitions: CODE_MCP_TOOL_DEFINITIONS,
        backendName: 'The code tools server',
        call: callCodeTool,
    };
}

export function createTranscriberToolFamily({ callTranscriberTool }: { callTranscriberTool: CallTool }): ToolFamily {
    return {
        prefix: TRANSCRIBER_TOOL_PREFIX,
        definitions: TRANSCRIBER_MCP_TOOL_DEFINITIONS,
        backendName: 'The transcriber',
        call: callTranscriberTool,
    };
}

export function listMcpTools(families: readonly ToolFamily[]): McpTool[] {
    return families.flatMap((family) => getObjectEntries(family.definitions).map(([
        name,
        definition,
    ]) => {
        return {
            name: `${family.prefix}${name}`,
            ...definition,
        };
    }));
}

/** The family and backend tool behind an MCP tool name, or `null` for a name that is not ours. */
export function findTool(families: readonly ToolFamily[], mcpToolName: unknown): { family: ToolFamily; toolName: string } | null {
    if (!isString(mcpToolName)) {
        return null;
    }

    for (const family of families) {
        const toolName = mcpToolName.slice(family.prefix.length);

        if (mcpToolName.startsWith(family.prefix) && hasOwnProperty(family.definitions, toolName)) {
            return {
                family,
                toolName,
            };
        }
    }

    return null;
}
