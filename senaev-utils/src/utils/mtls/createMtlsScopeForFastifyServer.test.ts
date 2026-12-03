import Fastify, { type FastifyInstance } from 'fastify';
import {
    afterEach, describe, expect, it,
} from 'vitest';

import { createMtlsScopeForFastifyServer } from './createMtlsScopeForFastifyServer';
import type { FastifyRequestWithMtls } from './registerMtlsAuthentication';
import { registerMtlsCallerAllowlist } from './registerMtlsCallerAllowlist';

const SERVICE_A = 'service-a.test.svc.cluster.local';
const SERVICE_B = 'service-b.test.svc.cluster.local';
const SERVICE_C = 'service-c.test.svc.cluster.local';

const servers: FastifyInstance[] = [];

afterEach(async () => {
    const mappedItems = servers.splice(0).map((server) => server.close());

    await Promise.all(mappedItems);
});

/** Like `createMtlsFastifyServer`, but the caller comes from a header instead of a TLS handshake. */
function createServer(allowedCallers: readonly string[]): FastifyInstance {
    const server = Fastify();

    servers.push(server);
    server.decorateRequest('mtlsCaller', undefined);
    server.addHook('onRequest', (request, _reply, done) => {
        const caller = request.headers['x-caller'];

        (request as FastifyRequestWithMtls).mtlsCaller = { hasDnsName: (name) => name === caller };
        done();
    });
    registerMtlsCallerAllowlist(server, allowedCallers);

    return server;
}

/** The status of a GET of each `[url, caller]`, in order. */
async function statusesOf(server: FastifyInstance, requests: readonly (readonly [string, string])[]): Promise<number[]> {
    const injections = requests.map(([
        url,
        caller,
    ]) => server.inject({
        method: 'GET',
        url,
        headers: { 'x-caller': caller },
    }));
    const responses = await Promise.all(injections);

    return responses.map((response) => response.statusCode);
}

describe('createMtlsScopeForFastifyServer', () => {
    it('lets each caller reach only the routes of its own scope', async () => {
        const server = createServer([
            SERVICE_A,
            SERVICE_B,
        ]);

        await createMtlsScopeForFastifyServer(server, [SERVICE_A], (scope) => {
            scope.get('/a', () => 'a');
        });
        await createMtlsScopeForFastifyServer(server, [SERVICE_B], (scope) => {
            scope.get('/b', () => 'b');
        });

        const statuses = await statusesOf(server, [
            [
                '/a',
                SERVICE_A,
            ],
            [
                '/a',
                SERVICE_B,
            ],
            [
                '/b',
                SERVICE_B,
            ],
            [
                '/b',
                SERVICE_A,
            ],
        ]);

        expect(statuses).toEqual([
            200,
            403,
            200,
            403,
        ]);
    });

    it('covers routes of plugins registered inside the scope', async () => {
        const server = createServer([
            SERVICE_A,
            SERVICE_B,
        ]);

        await createMtlsScopeForFastifyServer(server, [SERVICE_A], async (scope) => {
            await scope.register((inner, _options, done) => {
                inner.get('/inner', () => 'inner');
                done();
            });
        });

        const statuses = await statusesOf(server, [
            [
                '/inner',
                SERVICE_A,
            ],
            [
                '/inner',
                SERVICE_B,
            ],
        ]);

        expect(statuses).toEqual([
            200,
            403,
        ]);
    });

    it('leaves the 404 handler to the list of the server', async () => {
        const server = createServer([SERVICE_A]);

        await createMtlsScopeForFastifyServer(server, [SERVICE_A], (scope) => {
            scope.get('/a', () => 'a');
        });

        const statuses = await statusesOf(server, [
            [
                '/missing',
                SERVICE_A,
            ],
            [
                '/missing',
                SERVICE_C,
            ],
        ]);

        expect(statuses).toEqual([
            404,
            403,
        ]);
    });

    it('resolves once the routes are registered, and the server still takes routes before it starts', async () => {
        const server = createServer([SERVICE_A]);

        await createMtlsScopeForFastifyServer(server, [SERVICE_A], (scope) => {
            scope.get('/a', () => 'a');
        });

        const hasRoute = server.hasRoute({
            method: 'GET',
            url: '/a',
        });

        expect(hasRoute).toBe(true);
        server.get('/later', () => 'later');

        const statuses = await statusesOf(server, [
            [
                '/later',
                SERVICE_A,
            ],
        ]);

        expect(statuses).toEqual([200]);
    });
});
