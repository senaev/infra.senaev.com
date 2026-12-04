import Fastify from 'fastify';
import {
    describe, expect, it, vi,
} from 'vitest';

import { registerJobSearchRoundRoute } from './registerJobSearchRoundRoute';

function createServer(started: boolean) {
    const start = vi.fn(() => started ? Promise.resolve() : undefined);
    const server = Fastify();

    registerJobSearchRoundRoute(server, { start });

    return {
        server,
        start,
    };
}

describe('POST /job-search/round', () => {
    it('starts a round and answers 202 at once', async () => {
        const { server, start } = createServer(true);
        const response = await server.inject({
            method: 'POST',
            url: '/job-search/round',
        });

        expect(response.statusCode).toBe(202);
        const body = response.json();

        expect(body).toEqual({ status: 'started' });
        expect(start).toHaveBeenCalledOnce();
    });

    it('answers 409 while a round is running', async () => {
        const { server } = createServer(false);
        const response = await server.inject({
            method: 'POST',
            url: '/job-search/round',
        });

        expect(response.statusCode).toBe(409);
    });
});
