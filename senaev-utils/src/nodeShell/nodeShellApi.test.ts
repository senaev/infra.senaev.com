import {
    describe, expect, it, vi,
} from 'vitest';

import { createNodeShellApi } from './nodeShellApi';

function respond(status: number, body: unknown) {
    const fetch = vi.fn(() => {
        return Promise.resolve(new Response(JSON.stringify(body), { status }));
    });

    return {
        fetch,
        api: createNodeShellApi({ fetch }),
    };
}

describe('node-shell client', () => {
    it('sends the command with PUT under the execution ID', async () => {
        const { fetch, api } = respond(202, { execution: { status: 'running' } });
        const start = api.startExecution('r1', {
            host: 'hetzner',
            command: 'hostname',
            timeoutSeconds: 30,
        });
        const requestInit = expect.objectContaining({
            method: 'PUT',
            body: '{"host":"hetzner","command":"hostname","timeoutSeconds":30}',
        });

        await expect(start).resolves.toEqual({ kind: 'started' });
        expect(fetch).toHaveBeenCalledWith('/executions/r1', requestInit);
    });

    it('returns the message of a refused command', async () => {
        const { api } = respond(429, {
            status: 'error',
            message: 'Another command is running; try again later',
        });

        const start = api.startExecution('r1', {
            host: 'hetzner',
            command: 'hostname',
            timeoutSeconds: 30,
        });

        await expect(start).resolves.toEqual({
            kind: 'refused',
            message: 'Another command is running; try again later',
        });
    });

    it('returns the HTTP status of a refused command when the body is not JSON', async () => {
        const api = createNodeShellApi({
            fetch: () => {
                return Promise.resolve(new Response('Service unavailable', { status: 503 }));
            },
        });

        const start = api.startExecution('r1', {
            host: 'hetzner',
            command: 'hostname',
            timeoutSeconds: 30,
        });

        await expect(start).resolves.toEqual({
            kind: 'refused',
            message: 'node-shell answered HTTP 503',
        });
    });

    it('reads an execution, and nothing for one that node-shell does not know', async () => {
        const { fetch, api } = respond(200, { execution: { status: 'completed' } });
        const execution = api.getExecution('r1');
        const requestInit = expect.objectContaining({ signal: expect.any(AbortSignal) });

        await expect(execution).resolves.toEqual({ status: 'completed' });
        expect(fetch).toHaveBeenCalledWith('/executions/r1', requestInit);
        const missing = respond(404, { status: 'error' }).api.getExecution('r1');

        await expect(missing).resolves.toBeUndefined();
        const unavailable = respond(503, { status: 'error' }).api.getExecution('r1');

        await expect(unavailable).rejects.toThrow('HTTP 503');
    });

    it('rejects a malformed execution status', async () => {
        const { api } = respond(200, { execution: { status: 'runnning' } });
        const execution = api.getExecution('r1');

        await expect(execution).rejects.toThrow('invalid execution status');
    });

    it('stops the execution with DELETE and reports the executor outcome', async () => {
        const { fetch, api } = respond(202, { execution: { status: 'running' } });
        const stop = api.stopExecution('r1');
        const requestInit = expect.objectContaining({ method: 'DELETE' });

        await expect(stop).resolves.toBe('stopped');
        expect(fetch).toHaveBeenCalledWith('/executions/r1', requestInit);
        const alreadyFinished = respond(200, { execution: { status: 'completed' } }).api.stopExecution('r1');

        await expect(alreadyFinished).resolves.toBe('not_running');
        const missing = respond(404, { status: 'error' }).api.stopExecution('r1');

        await expect(missing).resolves.toBe('not_found');
        const stopFailed = respond(502, { message: 'The command could not be stopped on its host; try again' }).api.stopExecution('r1');

        await expect(stopFailed).rejects.toThrow('The command could not be stopped on its host; try again');
    });
});
