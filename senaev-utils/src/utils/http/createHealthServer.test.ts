import Fastify from 'fastify';
import pino from 'pino';
import {
    afterEach, describe, expect, it,
} from 'vitest';

import { createHealthServer } from './createHealthServer';

const logger = pino({ level: 'silent' });
const servers: ReturnType<typeof createHealthServer>[] = [];

afterEach(async () => {
    const mappedItems = servers.splice(0).map((server) => {
        return server.close();
    });

    await Promise.all(mappedItems);
});

describe('createHealthServer', () => {
    it('answers the health check', async () => {
        const server = createHealthServer({
            Fastify,
            logger,
        });

        servers.push(server);

        const response = await server.inject({ url: '/health' });

        expect(response.statusCode).toBe(200);
        const body = response.json();

        expect(body).toEqual({ status: 'ok' });
    });

    it('does not register any service routes', async () => {
        const server = createHealthServer({
            Fastify,
            logger,
        });

        servers.push(server);

        const response = await server.inject({
            method: 'POST',
            url: '/code/list',
            payload: { folder: '/' },
        });

        expect(response.statusCode).toBe(404);
    });
});
