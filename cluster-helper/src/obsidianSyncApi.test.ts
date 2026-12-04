import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { createObsidianSyncApi } from './obsidianSyncApi';

const mtlsFetchMock = vi.fn();

const { callVaultTool, getShortLink } = createObsidianSyncApi({ fetch: mtlsFetchMock });

function mockFetch(status: number, body: unknown) {
    mtlsFetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

    return mtlsFetchMock;
}

function sentRequest(fetchMock: ReturnType<typeof vi.fn>): { path: string; init: RequestInit } {
    const [
        path,
        init,
    ] = fetchMock.mock.calls[0] as [string, RequestInit];

    return {
        path,
        init,
    };
}

afterEach(() => {
    mtlsFetchMock.mockReset();
});

describe('callVaultTool', () => {
    it('posts the arguments unchanged to /vault/<tool> through the mTLS client, with no token', async () => {
        const fetchMock = mockFetch(200, { status: 'ok' });
        const args = { queries: ['gym'] };

        await callVaultTool('search', args);

        const { path, init } = sentRequest(fetchMock);

        expect(path).toBe('/vault/search');
        expect(init.method).toBe('POST');
        const parsed = JSON.parse(init.body as string);

        expect(parsed).toEqual(args);
        expect((init.headers as Record<string, string>).authorization).toBeUndefined();
    });

    it('marks an ok reply as a success and an error reply as a tool error', async () => {
        mockFetch(200, {
            status: 'ok',
            files: [],
        });
        const callVaultToolResult2 = await callVaultTool('search', {});

        expect(callVaultToolResult2).toEqual({
            isError: false,
            body: {
                status: 'ok',
                files: [],
            },
        });

        const error = {
            status: 'error',
            code: 'conflict',
            message: 'changed',
        };

        mockFetch(409, error);
        const callVaultToolResult = await callVaultTool('patch', {});

        expect(callVaultToolResult).toEqual({
            isError: true,
            body: error,
        });
    });

    it('throws on a reply that is not a JSON object', async () => {
        mockFetch(502, [
            'not',
            'an object',
        ]);

        const callVaultToolResult = callVaultTool('list', {});

        await expect(callVaultToolResult).rejects.toThrow('not a JSON object');
    });
});

describe('the other obsidian-sync calls', () => {
    it('go through the mTLS client too', async () => {
        const fetchMock = mockFetch(200, {
            status: 'ok',
            url: 'https://senaev.com',
        });

        await getShortLink('abc');

        const { path } = sentRequest(fetchMock);

        expect(path).toBe('/short_links/abc');
    });
});

describe('getShortLink', () => {
    it.each([
        '',
        '   ',
    ])('finds no link for an empty id, without asking obsidian-sync: %j', async (shortId) => {
        const url = await getShortLink(shortId);

        expect(url).toBeNull();
        expect(mtlsFetchMock).not.toHaveBeenCalled();
    });

    it('finds no link when obsidian-sync answers 404', async () => {
        mockFetch(404, {
            status: 'error',
            message: 'Not found',
        });

        const url = await getShortLink('missing');

        expect(url).toBeNull();
    });
});

describe('file-reference forwarding', () => {
    it('posts the small file reference as JSON without embedding file bytes', async () => {
        const fetchMock = mockFetch(200, {
            status: 'ok',
            path: 'finances/a.pdf',
        });
        const args = {
            path: 'finances/a.pdf',
            file: {
                file_id: 'file_a',
                download_url: 'https://files.oaiusercontent.com/a',
            },
        };

        await callVaultTool('upload', args);
        const { path, init } = sentRequest(fetchMock);

        expect(path).toBe('/vault/upload');
        const parsed = JSON.parse(init.body as string);

        expect(parsed).toEqual(args);
    });
});
