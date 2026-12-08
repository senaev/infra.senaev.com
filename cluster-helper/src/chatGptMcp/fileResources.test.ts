import {
    expect, it, vi,
} from 'vitest';
import { vaultFileResourceUri } from 'senaev-utils/src/obsidianVaultTools/vaultFileResource';

import { handleMcpMessage, describeMcpExchange } from './handleMcpMessage';
import { createObsidianToolFamily } from './toolFamilies';

const repeatResult = 'a'.repeat(64);
const uri = vaultFileResourceUri('payslips/a.pdf', repeatResult);
const resource = {
    type: 'resource_link',
    uri,
    name: 'a.pdf',
    mimeType: 'application/pdf',
    size: 3,
};
const request = (method: string, params: unknown) => {
    return {
        jsonrpc: '2.0',
        id: 1,
        method,
        params,
    };
};

it('preserves download resource links on direct and deferred completion', async () => {
    const callVaultTool = vi.fn().mockResolvedValue({
        isError: false,
        body: {
            status: 'ok',
            resource,
        },
    });
    const families = [
        createObsidianToolFamily({
            callVaultTool,
        }),
    ];

    const requestResult2 = request('tools/call', {
        name: 'obsidian-download',
        arguments: { path: 'payslips/a.pdf' },
    });
    const handleMcpMessageResult2 = await handleMcpMessage(requestResult2, families);

    expect(handleMcpMessageResult2)
        .toMatchObject({ result: { content: expect.arrayContaining([resource]) } });
    callVaultTool.mockResolvedValue({
        isError: false,
        body: {
            status: 'ok',
            operation: {
                tool: 'download',
                state: 'completed',
            },
            result: { resource },
        },
    });
    const requestResult = request('tools/call', {
        name: 'obsidian-operation_result',
        arguments: { id: 'id' },
    });
    const handleMcpMessageResult = await handleMcpMessage(requestResult, families);

    expect(handleMcpMessageResult)
        .toMatchObject({ result: { content: expect.arrayContaining([resource]) } });
});

it('reads binary resources without copying base64 into text or structured results', async () => {
    const contents = [
        {
            uri,
            mimeType: 'application/pdf',
            blob: 'AP+A',
        },
    ];
    const readVaultResource = vi.fn().mockResolvedValue({
        isError: false,
        body: {
            status: 'ok',
            contents,
        },
    });
    const families = [
        createObsidianToolFamily({
            callVaultTool: vi.fn(),
            readVaultResource,
        }),
    ];
    const { signal } = new AbortController();
    const requestResult = request('resources/read', { uri });
    const response = await handleMcpMessage(requestResult, families, { signal });

    expect(readVaultResource).toHaveBeenCalledWith(uri, signal);

    expect(response).toEqual({
        jsonrpc: '2.0',
        id: 1,
        result: { contents },
    });
    const requestResult2 = request('resources/read', { uri });
    const describeMcpExchangeResult = describeMcpExchange(requestResult2, response);

    expect(describeMcpExchangeResult).not.toHaveProperty('arguments', { uri });
    const requestResult3 = request('initialize', {});
    const handleMcpMessageResult = await handleMcpMessage(requestResult3, families);

    expect(handleMcpMessageResult).toMatchObject({ result: { capabilities: { resources: {} } } });
});

it('rejects foreign URIs before backend access and sanitizes transport errors', async () => {
    const readVaultResource = vi.fn().mockRejectedValue(new Error('internal-secret-address'));
    const families = [
        createObsidianToolFamily({
            callVaultTool: vi.fn(),
            readVaultResource,
        }),
    ];

    const requestResult2 = request('resources/read', { uri: 'https://evil.test/a' });
    const handleMcpMessageResult = await handleMcpMessage(requestResult2, families);

    expect(handleMcpMessageResult).toHaveProperty('error');
    expect(readVaultResource).not.toHaveBeenCalled();
    const requestResult = request('resources/read', { uri });
    const response = await handleMcpMessage(requestResult, families);

    expect(response).toHaveProperty('error');
    const serialized = JSON.stringify(response);

    expect(serialized).not.toContain('internal-secret-address');
});

it('forwards chunk arguments and bytes, including deferred results, without logging file data', async () => {
    const chunk = {
        path: 'private/a.pdf',
        hash: 'a'.repeat(64),
        chunkIndex: 0,
        data: 'AP+A',
        isLast: true,
    };
    const callVaultTool = vi.fn().mockResolvedValue({
        isError: false,
        body: {
            status: 'ok',
            ...chunk,
        },
    });
    const families = [
        createObsidianToolFamily({
            callVaultTool,
        }),
    ];
    const args = {
        path: chunk.path,
        expectedHash: chunk.hash,
        chunkIndex: 0,
    };
    const message = request('tools/call', {
        name: 'obsidian-download_chunk',
        arguments: args,
    });
    const response = await handleMcpMessage(message, families);

    expect(callVaultTool).toHaveBeenCalledWith('download_chunk', args);
    expect(response).toMatchObject({
        result: {
            structuredContent: chunk,
            isError: false,
        },
    });
    const describeMcpExchangeResult = describeMcpExchange(message, response);
    const serialized = JSON.stringify(describeMcpExchangeResult);

    expect(serialized).not.toContain(chunk.path);
    const describeMcpExchangeResult2 = describeMcpExchange(message, response);
    const serialized2 = JSON.stringify(describeMcpExchangeResult2);

    expect(serialized2).not.toContain(chunk.data);
    callVaultTool.mockResolvedValue({
        isError: false,
        body: {
            status: 'ok',
            operation: {
                tool: 'download_chunk',
                state: 'completed',
            },
            result: chunk,
        },
    });
    const requestResult = request('tools/call', {
        name: 'obsidian-operation_result',
        arguments: { id: 'operation-id' },
    });
    const handleMcpMessageResult = await handleMcpMessage(requestResult, families);

    expect(handleMcpMessageResult).toMatchObject({
        result: {
            structuredContent: { result: chunk },
            isError: false,
        },
    });
});
