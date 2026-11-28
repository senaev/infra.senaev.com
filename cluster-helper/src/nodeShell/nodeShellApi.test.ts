import {
    describe, expect, it, vi,
} from 'vitest';

import { createNodeShellApi } from './nodeShellApi';

function respond(status: number, body: unknown) {
    return vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

describe('node-shell client', () => {
    it('sends the command with PUT under the execution ID', async () => {
        const fetch = respond(202, { execution: { status: 'running' } });
        const api = createNodeShellApi({ fetch });

        await expect(api.startExecution('r1', {
            host: 'hetzner',
            command: 'hostname',
            timeoutSeconds: 30,
        })).resolves.toEqual({ kind: 'started' });
        expect(fetch).toHaveBeenCalledWith('https://node-shell.senaev-com.svc.cluster.local:8443/executions/r1', expect.objectContaining({
            method: 'PUT',
            body: '{"host":"hetzner","command":"hostname","timeoutSeconds":30}',
        }));
    });

    it('returns the message of a refused command', async () => {
        const api = createNodeShellApi({
            fetch: respond(429, {
                status: 'error',
                message: 'Another command is running; try again later',
            }),
        });

        await expect(api.startExecution('r1', {
            host: 'hetzner',
            command: 'hostname',
            timeoutSeconds: 30,
        })).resolves.toEqual({
            kind: 'refused',
            message: 'Another command is running; try again later',
        });
    });

    it('reads an execution, and nothing for one that node-shell does not know', async () => {
        await expect(createNodeShellApi({ fetch: respond(200, { execution: { status: 'completed' } }) }).getExecution('r1'))
            .resolves.toEqual({ status: 'completed' });
        await expect(createNodeShellApi({ fetch: respond(404, { status: 'error' }) }).getExecution('r1')).resolves.toBeUndefined();
        await expect(createNodeShellApi({ fetch: respond(503, { status: 'error' }) }).getExecution('r1')).rejects.toThrow('HTTP 503');
    });
});
