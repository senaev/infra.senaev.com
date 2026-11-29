import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { createCodeToolsApi } from './codeToolsApi';

afterEach(() => {
    vi.restoreAllMocks();
});

describe('code operation proxy', () => {
    it('forwards managed launches and controls with a bounded observation transport timeout', async () => {
        const timeout = vi.spyOn(AbortSignal, 'timeout');
        const body = {
            status: 'ok',
            operation: {
                id: 'code-id',
                state: 'queued',
            },
        };
        const fetchMock = vi.fn(() => {
            return Promise.resolve(new Response(JSON.stringify(body)));
        });
        const { callCodeTool } = createCodeToolsApi({ fetch: fetchMock });

        for (const name of [
            'run',
            'list',
            'search',
            'read',
            'write',
            'patch',
            'operations',
            'operation_status',
            'operation_result',
            'operation_cancel',
        ]) {
            let args: Record<string, unknown> = { id: 'code-id' };

            if (name === 'run') {
                args = {
                    cwd: '/code/projects/demo',
                    command: 'true',
                    timeoutSeconds: 10800,
                    requestId: 'retry',
                };
            } else if (name === 'list' || name === 'search') {
                args = {
                    folder: '/code/projects/demo',
                    timeoutSeconds: 10800,
                    requestId: 'retry',
                    ...name === 'search' ? { queries: ['needle'] } : {},
                };
            }

            const callCodeToolResult = await callCodeTool(name, args);

            expect(callCodeToolResult).toEqual({
                isError: false,
                body,
            });
            expect(timeout).toHaveBeenLastCalledWith(15000);
            const expectedObject = expect.objectContaining({
                method: 'POST',
                body: JSON.stringify(args),
                headers: { 'Content-Type': 'application/json' },
            });

            expect(fetchMock).toHaveBeenLastCalledWith(`/code/${name}`, expectedObject);
        }
    });

    it('preserves QUEUE_FULL as a tool error rather than a transport failure', async () => {
        const body = {
            status: 'error',
            code: 'QUEUE_FULL',
            message: 'Queue full',
        };

        const { callCodeTool } = createCodeToolsApi({
            fetch: () => {
                return Promise.resolve(new Response(JSON.stringify(body), { status: 429 }));
            },
        });

        const callCodeToolResult = await callCodeTool('list', { folder: '/' });

        expect(callCodeToolResult).toEqual({
            isError: true,
            body,
        });
    });
});
