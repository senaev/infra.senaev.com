import { Writable } from 'node:stream';

import Fastify from 'fastify';
import {
    describe, expect, it,
} from 'vitest';

import { logController, logServerError } from './requestLogging';

const SECRET = 'subscription-secret-123';

function createServerWithLogLines() {
    const lines: string[] = [];
    const stream = new Writable({
        write(chunk: Buffer, _encoding, callback) {
            const text = chunk.toString();

            lines.push(text);
            callback();
        },
    });
    const server = Fastify({
        logger: { stream },
        logController,
    });

    server.setErrorHandler(logServerError);
    server.get<{ Params: { secret: string } }>('/:secret', () => {
        return 'ok';
    });
    server.post('/:secret', () => {
        throw new Error('Cannot send Telegram message');
    });

    return {
        server,
        getLog: () => {
            return lines.join('');
        },
    };
}

describe('request logging', () => {
    it('logs nothing about a successful request', async () => {
        const { server, getLog } = createServerWithLogLines();

        const response = await server.inject({
            method: 'GET',
            url: `/${SECRET}`,
        });

        expect(response.statusCode).toBe(200);
        const log = getLog();

        expect(log).toBe('');
    });

    it('logs nothing about a request that matches no route', async () => {
        const { server, getLog } = createServerWithLogLines();

        const response = await server.inject({
            method: 'GET',
            url: `/${SECRET}/extra`,
        });

        expect(response.statusCode).toBe(404);
        const log = getLog();

        expect(log).toBe('');
    });

    it('logs the error of a failed request, without its path', async () => {
        const { server, getLog } = createServerWithLogLines();

        const response = await server.inject({
            method: 'POST',
            url: `/${SECRET}`,
        });

        expect(response.statusCode).toBe(500);
        const body = response.json();

        expect(body).toMatchObject({ message: 'Cannot send Telegram message' });
        const log2 = getLog();

        expect(log2).toContain('❌ Request failed');
        const log3 = getLog();

        expect(log3).toContain('Cannot send Telegram message');
        const log = getLog();

        expect(log).not.toContain(SECRET);
    });

    it('does not log a client error as a failure', async () => {
        const { server, getLog } = createServerWithLogLines();

        const response = await server.inject({
            method: 'POST',
            url: `/${SECRET}`,
            headers: { 'content-type': 'application/json' },
            payload: '{not json',
        });

        expect(response.statusCode).toBe(400);
        const log = getLog();

        expect(log).toBe('');
    });
});
