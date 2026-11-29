import {
    describe, expect, it, vi,
} from 'vitest';

import { describeMcpExchange, handleMcpMessage } from './handleMcpMessage';
import {
    type CallTool, createCodeToolFamily, createObsidianToolFamily, listMcpTools, type ToolFamily,
} from './toolFamilies';

function request(method: string, params?: unknown) {
    return {
        jsonrpc: '2.0',
        id: 1,
        method,
        ...params !== undefined && { params },
    };
}

function handlers(overrides: { callVaultTool?: CallTool; callCodeTool?: CallTool } = {}): ToolFamily[] {
    return [
        createObsidianToolFamily({ callVaultTool: overrides.callVaultTool ?? vi.fn() }),
        createCodeToolFamily({ callCodeTool: overrides.callCodeTool ?? vi.fn() }),
    ];
}

const defaultToolHandlers = handlers();
const ALL_TOOLS = listMcpTools(defaultToolHandlers);
const OBSIDIAN_TOOLS = ALL_TOOLS.filter((tool) => {
    return tool.name.startsWith('obsidian-');
});
const CODE_TOOLS = ALL_TOOLS.filter((tool) => {
    return tool.name.startsWith('code-');
});

describe('handleMcpMessage', () => {
    it('negotiates the requested protocol version on initialize', async () => {
        const requestResult = request('initialize', { protocolVersion: '2025-03-26' });
        const handlersResult = handlers();
        const response = await handleMcpMessage(requestResult, handlersResult);

        expect(response).toMatchObject({
            id: 1,
            result: {
                protocolVersion: '2025-03-26',
                capabilities: { tools: {} },
            },
        });
    });

    it('names the server in serverInfo', async () => {
        const requestResult = request('initialize');
        const handlersResult = handlers();
        const response = await handleMcpMessage(requestResult, handlersResult, { serverName: 'senaev-obsidian' });

        expect(response).toMatchObject({ result: { serverInfo: { name: 'senaev-obsidian' } } });
    });

    it('initializes without calling obsidian-sync', async () => {
        const callVaultTool = vi.fn();
        const requestResult = request('initialize');
        const handlersResult = handlers({ callVaultTool });
        const response = await handleMcpMessage(requestResult, handlersResult);

        expect(callVaultTool).not.toHaveBeenCalled();
        expect(response).not.toHaveProperty('result.instructions');
    });

    it('returns no response for a notification', async () => {
        const handlersResult = handlers();
        const handleMcpMessageResult = await handleMcpMessage({
            jsonrpc: '2.0',
            method: 'notifications/initialized',
        }, handlersResult);

        expect(handleMcpMessageResult).toBeNull();
    });

    it('lists the Obsidian tools, then the code tools, each with the auth policy', async () => {
        const securitySchemes = [{ type: 'oauth2' }];
        const requestResult = request('tools/list');
        const handlersResult = handlers();
        const response = await handleMcpMessage(requestResult, handlersResult, { securitySchemes });
        const { tools } = (response as {
            result: { tools: { name: string; description: string; securitySchemes: unknown }[] };
        }).result;

        const mappedItems = tools.map((tool) => {
            return tool.name;
        });

        expect(mappedItems).toEqual([
            'obsidian-csv_query',
            'obsidian-download',
            'obsidian-download_chunk',
            'obsidian-upload',
            'obsidian-delete',
            'obsidian-list',
            'obsidian-search',
            'obsidian-read',
            'obsidian-links',
            'obsidian-create',
            'obsidian-patch',
            'obsidian-move',
            'obsidian-diary_append',
            'obsidian-reminders_list',
            'obsidian-reminders_create',
            'obsidian-reminders_update',
            'obsidian-operations',
            'obsidian-operation_status',
            'obsidian-operation_result',
            'obsidian-operation_cancel',
            'code-list',
            'code-search',
            'code-read',
            'code-write',
            'code-patch',
            'code-run',
            'code-operations',
            'code-operation_status',
            'code-operation_result',
            'code-operation_cancel',
        ]);
        const allMatch = tools.every((tool) => {
            return tool.securitySchemes === securitySchemes;
        });

        expect(allMatch).toBe(true);
    });

    it('points every Obsidian tool to the vault AGENTS.md', () => {
        const allMatch = OBSIDIAN_TOOLS.filter((tool) => {
            return !tool.name.startsWith('obsidian-operation');
        }).every((tool) => {
            return tool.description.includes('read AGENTS.md with obsidian-read');
        });

        expect(allMatch).toBe(true);
    });

    it('uses only tool names that OpenAI function calling accepts', () => {
        for (const tool of ALL_TOOLS) {
            expect(tool.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
        }
    });

    it('rejects an unknown tool, the removed save_diary_text, and an unknown method', async () => {
        const requestResult2 = request('tools/call', { name: 'other' });
        const handlersResult2 = handlers();
        const handleMcpMessageResult2 = await handleMcpMessage(requestResult2, handlersResult2);

        expect(handleMcpMessageResult2)
            .toMatchObject({ error: { code: -32602 } });
        const requestResult3 = request('tools/call', { name: 'save_diary_text' });
        const handlersResult3 = handlers();
        const handleMcpMessageResult3 = await handleMcpMessage(requestResult3, handlersResult3);

        expect(handleMcpMessageResult3)
            .toMatchObject({ error: { code: -32602 } });
        const requestResult = request('unknown/method');
        const handlersResult = handlers();
        const handleMcpMessageResult = await handleMcpMessage(requestResult, handlersResult);

        expect(handleMcpMessageResult)
            .toMatchObject({ error: { code: -32601 } });
    });
});

describe('Obsidian tool proxy', () => {
    it('forwards each obsidian- tool to the vault tool of the same name with the arguments unchanged', async () => {
        const callVaultTool = vi.fn().mockResolvedValue({
            isError: false,
            body: { status: 'ok' },
        });

        for (const tool of OBSIDIAN_TOOLS) {
            const args = {
                any: ['thing'],
                tool: tool.name,
            };

            const requestResult = request('tools/call', {
                name: tool.name,
                arguments: args,
            });
            const handlersResult = handlers({ callVaultTool });

            await handleMcpMessage(requestResult, handlersResult);

            const slice = tool.name.slice('obsidian-'.length);

            expect(callVaultTool).toHaveBeenLastCalledWith(slice, args);
        }

        expect(callVaultTool).toHaveBeenCalledTimes(OBSIDIAN_TOOLS.length);
    });

    it('sends empty arguments as an empty object', async () => {
        const callVaultTool = vi.fn().mockResolvedValue({
            isError: false,
            body: { status: 'ok' },
        });

        const requestResult = request('tools/call', { name: 'obsidian-list' });
        const handlersResult = handlers({ callVaultTool });

        await handleMcpMessage(requestResult, handlersResult);

        expect(callVaultTool).toHaveBeenCalledWith('list', {});
    });

    it('returns the vault reply as structured content and as its JSON text', async () => {
        const body = {
            status: 'ok',
            entries: [{ path: 'Note.md' }],
        };
        const requestResult = request('tools/call', {
            name: 'obsidian-list',
            arguments: {},
        });
        const handlersResult = handlers({
            callVaultTool: vi.fn().mockResolvedValue({
                isError: false,
                body,
            }),
        });
        const response = await handleMcpMessage(requestResult, handlersResult);

        expect(response).toMatchObject({
            result: {
                isError: false,
                structuredContent: body,
                content: [
                    {
                        type: 'text',
                        text: JSON.stringify(body),
                    },
                ],
            },
        });
    });

    it('passes a vault error through as a tool error with its message and details', async () => {
        const body = {
            status: 'error',
            code: 'conflict',
            message: 'The note changed since it was read',
            details: { currentHash: 'abc' },
        };
        const requestResult = request('tools/call', {
            name: 'obsidian-patch',
            arguments: {},
        });
        const handlersResult = handlers({
            callVaultTool: vi.fn().mockResolvedValue({
                isError: true,
                body,
            }),
        });
        const response = await handleMcpMessage(requestResult, handlersResult);

        expect(response).toMatchObject({
            result: {
                isError: true,
                structuredContent: body,
            },
        });
    });

    it('turns an unreachable obsidian-sync into a tool error, not a protocol error', async () => {
        const requestResult = request('tools/call', {
            name: 'obsidian-search',
            arguments: { queries: ['x'] },
        });
        const handlersResult = handlers({ callVaultTool: vi.fn().mockRejectedValue(new Error('connect ECONNREFUSED')) });
        const response = await handleMcpMessage(requestResult, handlersResult);

        expect(response).toMatchObject({
            result: {
                isError: true,
                content: [{ text: expect.stringContaining('connect ECONNREFUSED') }],
            },
        });
    });

    it('does not forward an obsidian- name that is not a known tool', async () => {
        const callVaultTool = vi.fn();
        const requestResult = request('tools/call', { name: 'obsidian-permanent_delete' });
        const handlersResult = handlers({ callVaultTool });
        const response = await handleMcpMessage(requestResult, handlersResult);

        expect(callVaultTool).not.toHaveBeenCalled();
        expect(response).toMatchObject({ error: { code: -32602 } });
    });
});

describe('code tool proxy', () => {
    it('forwards each code- tool to code-tools, never to obsidian-sync', async () => {
        const callVaultTool = vi.fn();
        const callCodeTool = vi.fn().mockResolvedValue({
            isError: false,
            body: { status: 'ok' },
        });

        for (const tool of CODE_TOOLS) {
            const requestResult = request('tools/call', {
                name: tool.name,
                arguments: { cwd: '/code' },
            });
            const handlersResult = handlers({
                callVaultTool,
                callCodeTool,
            });

            await handleMcpMessage(requestResult, handlersResult);

            const slice = tool.name.slice('code-'.length);

            expect(callCodeTool).toHaveBeenLastCalledWith(slice, { cwd: '/code' });
        }

        expect(callCodeTool).toHaveBeenCalledTimes(CODE_TOOLS.length);
        expect(callVaultTool).not.toHaveBeenCalled();
    });

    it('names the code tools server when it cannot be reached', async () => {
        const requestResult = request('tools/call', {
            name: 'code-run',
            arguments: {},
        });
        const handlersResult = handlers({ callCodeTool: vi.fn().mockRejectedValue(new Error('The operation was aborted due to timeout')) });
        const response = await handleMcpMessage(requestResult, handlersResult);

        expect(response).toMatchObject({
            result: {
                isError: true,
                content: [{ text: 'The code tools server is not available right now: The operation was aborted due to timeout' }],
            },
        });
    });
});

describe('describeMcpExchange', () => {
    it('logs the tool name and never its arguments, for every tool', () => {
        for (const name of [
            ...ALL_TOOLS.map((tool) => {
                return tool.name;
            }),
            'unknown-tool',
        ]) {
            const requestResult = request('tools/call', {
                name,
                arguments: {
                    command: 'echo private-command',
                    content: 'private-content',
                },
            });
            const description = describeMcpExchange(requestResult, null);

            expect(description).toMatchObject({ tool: name });
            const serialized = JSON.stringify(description);

            expect(serialized).not.toContain('private');
        }
    });
});

describe('ChatGPT file references', () => {
    it('advertises fileParams metadata and the complete optional file properties', async () => {
        const requestResult = request('tools/list');
        const handlersResult = handlers();
        const response = await handleMcpMessage(requestResult, handlersResult);

        expect(response).toMatchObject({
            result: {
                tools: expect.arrayContaining([
                    expect.objectContaining({
                        name: 'obsidian-upload',
                        _meta: { 'openai/fileParams': ['file'] },
                        inputSchema: expect.objectContaining({
                            properties: expect.objectContaining({
                                file: expect.objectContaining({
                                    required: [
                                        'download_url',
                                        'file_id',
                                    ],
                                    properties: {
                                        download_url: { type: 'string' },
                                        file_id: { type: 'string' },
                                        mime_type: { type: 'string' },
                                        file_name: { type: 'string' },
                                    },
                                }),
                            }),
                        }),
                    }),
                ]),
            },
        });
    });

    it('forwards file references unchanged and excludes signed URLs from exchange logs', async () => {
        const args = {
            path: 'finances/payslips/a.pdf',
            file: {
                download_url: 'https://files.oaiusercontent.com/a?secret=private',
                file_id: 'file_a',
            },
        };
        const callVaultTool = vi.fn().mockResolvedValue({
            isError: false,
            body: { status: 'ok' },
        });
        const message = request('tools/call', {
            name: 'obsidian-upload',
            arguments: args,
        });

        const handlersResult = handlers({ callVaultTool });

        await handleMcpMessage(message, handlersResult);
        expect(callVaultTool).toHaveBeenCalledWith('upload', args);
        const describeMcpExchangeResult = describeMcpExchange(message, null);
        const serialized = JSON.stringify(describeMcpExchangeResult);

        expect(serialized).not.toContain('secret=private');
    });
});

describe('CSV SQL proxy contract', () => {
    it.each([
        {
            status: 'ok',
            rows: [
                [
                    '00123',
                    '9007199254740993',
                ],
            ],
            columns: [
                { name: 'x' },
                { name: 'x' },
            ],
            truncated: true,
            sources: [{ hash: 'a'.repeat(64) }],
        },
        {
            status: 'ok',
            operation: {
                id: 'query-1',
                state: 'running',
            },
        },
        {
            status: 'error',
            code: 'invalid_arguments',
            message: 'Query rejected during SQL preparation/authorization',
        },
    ])('preserves CSV arguments and structured query/operation/error results %#', async (body) => {
        const args = {
            tables: [
                {
                    name: 't',
                    paths: ['a.csv'],
                },
            ],
            sql: 'SELECT * FROM t WHERE id = ?',
            params: ['00123'],
            executionPolicy: 'parallel',
        };
        const callVaultTool = vi.fn().mockResolvedValue({
            isError: body.status === 'error',
            body,
        });
        const requestResult = request('tools/call', {
            name: 'obsidian-csv_query',
            arguments: args,
        });
        const handlersResult = handlers({ callVaultTool });
        const result = await handleMcpMessage(requestResult, handlersResult);

        expect(callVaultTool).toHaveBeenCalledWith('csv_query', args);
        expect(result).toMatchObject({
            result: {
                isError: body.status === 'error',
                structuredContent: body,
                content: [
                    {
                        type: 'text',
                        text: JSON.stringify(body),
                    },
                ],
            },
        });
    });
});
