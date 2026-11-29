import {
    describe, expect, it, vi,
} from 'vitest';

import { createNodeShellApi } from './nodeShellApi';

const ORIGIN = 'https://node-shell.example.com';

function respond(status: number, body: unknown) {
    const fetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })));

    return {
        fetch,
        api: createNodeShellApi({
            origin: ORIGIN,
            client: { fetch },
        }),
    };
}

describe('node-shell client', () => {
    it('sends the command with PUT under the execution ID', async () => {
        const { fetch, api } = respond(202, { execution: { status: 'running' } });

        await expect(api.startExecution('r1', {
            host: 'hetzner',
            command: 'hostname',
            timeoutSeconds: 30,
        })).resolves.toEqual({ kind: 'started' });
        expect(fetch).toHaveBeenCalledWith(`${ORIGIN}/executions/r1`, expect.objectContaining({
            method: 'PUT',
            body: '{"host":"hetzner","command":"hostname","timeoutSeconds":30}',
        }));
    });

    it('returns the message of a refused command', async () => {
        const { api } = respond(429, {
            status: 'error',
            message: 'Another command is running; try again later',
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

    it('returns the HTTP status of a refused command when the body is not JSON', async () => {
        const api = createNodeShellApi({
            origin: ORIGIN,
            client: { fetch: () => Promise.resolve(new Response('Service unavailable', { status: 503 })) },
        });

        await expect(api.startExecution('r1', {
            host: 'hetzner',
            command: 'hostname',
            timeoutSeconds: 30,
        })).resolves.toEqual({
            kind: 'refused',
            message: 'node-shell answered HTTP 503',
        });
    });

    it('reads an execution, and nothing for one that node-shell does not know', async () => {
        await expect(respond(200, { execution: { status: 'completed' } }).api.getExecution('r1')).resolves.toEqual({ status: 'completed' });
        await expect(respond(404, { status: 'error' }).api.getExecution('r1')).resolves.toBeUndefined();
        await expect(respond(503, { status: 'error' }).api.getExecution('r1')).rejects.toThrow('HTTP 503');
    });

    it('rejects a malformed execution status', async () => {
        const { api } = respond(200, { execution: { status: 'runnning' } });

        await expect(api.getExecution('r1')).rejects.toThrow('invalid execution status');
    });

    it('stops the execution with DELETE and reports the executor outcome', async () => {
        const { fetch, api } = respond(202, { execution: { status: 'running' } });

        await expect(api.stopExecution('r1')).resolves.toBe('stopped');
        expect(fetch).toHaveBeenCalledWith(`${ORIGIN}/executions/r1`, expect.objectContaining({ method: 'DELETE' }));
        await expect(respond(200, { execution: { status: 'completed' } }).api.stopExecution('r1')).resolves.toBe('not_running');
        await expect(respond(404, { status: 'error' }).api.stopExecution('r1')).resolves.toBe('not_found');
        await expect(respond(502, { message: 'The command could not be stopped on its host; try again' }).api.stopExecution('r1'))
            .rejects.toThrow('The command could not be stopped on its host; try again');
    });
});
