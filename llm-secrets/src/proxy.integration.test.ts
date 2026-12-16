import http from 'node:http';
import https from 'node:https';
import net, { type AddressInfo } from 'node:net';
import tls from 'node:tls';

import {
    afterAll,
    beforeAll,
    describe,
    expect,
    it,
    vi,
} from 'vitest';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { createCertificates, type Certificates } from './certificates';
import { createMitmProxy, type LogEntry } from './proxy';
import type { HeaderRules, ValueSource } from './rules';

const HOST = 'api.test';
const realHttpsRequest = https.request;
const endlessClosed = Promise.withResolvers<void>();
const SECRET = 'token real-secret';

type Echo = { method: string; url: string; headers: http.IncomingHttpHeaders; body: string };

let upstreamCertificates: Certificates;
let proxyCertificates: Certificates;
let upstream: https.Server;
let upstreamPort: number;
let received: Echo[];

beforeAll(async () => {
    received = [];
    upstreamCertificates = createCertificates([HOST]);
    proxyCertificates = createCertificates([HOST]);
    upstream = https.createServer(
        {
            cert: upstreamCertificates.serverCertificate,
            key: upstreamCertificates.serverKey,
        },
        (request, response) => {
            if (request.url === '/endless') {
                response.on('close', () => endlessClosed.resolve());
                response.writeHead(200).write('first');

                return;
            }

            if (request.url === '/truncated') {
                response.writeHead(200, {
                    'content-length': '10',
                    connection: 'x-upstream-hop',
                    'x-upstream-hop': 'private',
                });
                response.write('abc', () => response.socket?.destroy());

                return;
            }

            let body = '';

            request.on('data', (chunk: Buffer) => {
                body += chunk.toString();
            });
            request.on('end', () => {
                const echo = {
                    method: request.method ?? '',
                    url: request.url ?? '',
                    headers: request.headers,
                    body,
                };

                received.push(echo);
                const echoJson = JSON.stringify(echo);

                response.writeHead(201, { 'content-type': 'application/json' }).end(echoJson);
            });
        }
    );
    upstreamPort = await listen(upstream);
});

afterAll(() => {
    upstream.close();
});

describe('mitm proxy', () => {
    it('replaces the client token with the secret for a rule host', async () => {
        await withProxy({}, async (proxyPort) => {
            const response = await requestThroughProxy(proxyPort, `${HOST}:443`, {
                ca: proxyCertificates.caCertificate,
                method: 'POST',
                path: '/repos/x/pulls?state=open',
                headers: {
                    authorization: 'token placeholder',
                    host: 'evil.example',
                    'x-kept': 'yes',
                },
                body: 'hello',
            });

            expect(response.status).toBe(201);
            const echo = JSON.parse(response.body) as Echo;

            expect(echo).toMatchObject({
                method: 'POST',
                url: '/repos/x/pulls?state=open',
                body: 'hello',
            });
            expect(echo.headers).toMatchObject({
                authorization: SECRET,
                host: HOST,
                'x-kept': 'yes',
            });
        });
    });

    it('drops the headers that Connection names', async () => {
        await withProxy({}, async (proxyPort) => {
            const response = await requestThroughProxy(proxyPort, `${HOST}:443`, {
                ca: proxyCertificates.caCertificate,
                path: '/',
                headers: {
                    connection: 'X-Hop, keep-alive',
                    'x-hop': 'private',
                    'x-kept': 'yes',
                },
            });
            const echo = JSON.parse(response.body) as Echo;

            expect(echo.headers['x-hop']).toBeUndefined();
            expect(echo.headers['x-kept']).toBe('yes');
        });
    });

    it('breaks the response when the upstream body is incomplete', async () => {
        await withProxy({}, async (proxyPort) => {
            const socket = await connect(proxyPort, `${HOST}:443`);
            const outcome = await new Promise<{ complete: boolean; hop: string | undefined }>((resolve) => {
                http.request({
                    createConnection: () => tls.connect({
                        socket,
                        servername: HOST,
                        ca: proxyCertificates.caCertificate,
                    }),
                    path: '/truncated',
                }, (response) => {
                    const hop = response.headers['x-upstream-hop'];

                    response.on('error', () => undefined);
                    response.on('close', () => resolve({
                        complete: response.complete,
                        hop: Array.isArray(hop) ? hop.join(',') : hop,
                    }));
                    response.resume();
                })
                    .on('error', () => undefined)
                    .end();
            });

            expect(outcome).toEqual({
                complete: false,
                hop: undefined,
            });
        });
    });

    it('cancels the upstream request when the client disconnects', async () => {
        await withProxy({}, async (proxyPort) => {
            const socket = await connect(proxyPort, `${HOST}:443`);
            const clientRequest = http.request({
                createConnection: () => tls.connect({
                    socket,
                    servername: HOST,
                    ca: proxyCertificates.caCertificate,
                }),
                path: '/endless',
            }, (response) => {
                response.once('data', () => clientRequest.destroy());
            });

            clientRequest.on('error', () => undefined);
            clientRequest.end();

            await endlessClosed.promise;
        });
    });

    it('only tunnels any other host, so it adds nothing', async () => {
        await withProxy({}, async (proxyPort) => {
            const response = await requestThroughProxy(proxyPort, `127.0.0.1:${upstreamPort}`, {
                ca: upstreamCertificates.caCertificate,
                path: '/',
                headers: { authorization: 'token placeholder' },
            });

            expect((JSON.parse(response.body) as Echo).headers.authorization).toBe('token placeholder');
        });
    });

    it('sends nothing to a host that cannot prove it is the rule host', async () => {
        const before = received.length;
        const logs: LogEntry[] = [];

        await withProxy({
            upstreamCa: proxyCertificates.caCertificate,
            logs,
        }, async (proxyPort) => {
            const response = await requestThroughProxy(proxyPort, `${HOST}:443`, {
                ca: proxyCertificates.caCertificate,
                path: '/',
                headers: {},
            });

            expect(response.status).toBe(502);
        });

        expect(received.length).toBe(before);
        const upstreamErrorEntry = expect.objectContaining({
            event: 'upstream-error',
            host: HOST,
        });

        expect(logs).toContainEqual(upstreamErrorEntry);
    });

    it('rejects an absolute URL inside the tunnel', async () => {
        await withProxy({}, async (proxyPort) => {
            const response = await requestThroughProxy(proxyPort, `${HOST}:443`, {
                ca: proxyCertificates.caCertificate,
                path: 'https://evil.example/steal',
                headers: {},
            });

            expect(response.status).toBe(400);
        });
    });

    it('refuses plain HTTP proxy requests', async () => {
        await withProxy({}, async (proxyPort) => {
            const response = await send({
                host: '127.0.0.1',
                port: proxyPort,
                path: `http://${HOST}/`,
                headers: {},
            });

            expect(response.status).toBe(405);
        });
    });

    it('answers a request to the proxy itself from its local route', async () => {
        await withProxy({}, async (proxyPort) => {
            const local = await send({
                host: '127.0.0.1',
                port: proxyPort,
                path: '/local/1',
                headers: {},
            });
            const other = await send({
                host: '127.0.0.1',
                port: proxyPort,
                path: '/other',
                headers: {},
            });

            expect(local.status).toBe(201);
            expect(other.status).toBe(405);
        });
    });

    it('forwards a plain request to a rule host over HTTPS with the secret', async () => {
        await withProxy({}, async (proxyPort) => {
            const response = await send({
                host: '127.0.0.1',
                port: proxyPort,
                method: 'POST',
                path: `/forward/${HOST}/v1/chat?stream=true`,
                headers: { authorization: 'token placeholder' },
            }, 'hello');
            const echo = JSON.parse(response.body) as Echo;

            expect(response.status).toBe(201);
            expect(echo).toMatchObject({
                method: 'POST',
                url: '/v1/chat?stream=true',
                body: 'hello',
            });
            expect(echo.headers).toMatchObject({
                authorization: SECRET,
                host: HOST,
            });
        });
    });

    it('refuses to forward to a host without a rule', async () => {
        await withProxy({}, async (proxyPort) => {
            const response = await send({
                host: '127.0.0.1',
                port: proxyPort,
                path: '/forward/other.test/v1',
                headers: {},
            });

            expect(response).toEqual({
                status: 403,
                body: 'No rule for other.test.\n',
            });
        });
    });

    it('logs requests without headers or query', async () => {
        const logs: LogEntry[] = [];

        await withProxy({ logs }, async (proxyPort) => {
            await requestThroughProxy(proxyPort, `${HOST}:443`, {
                ca: proxyCertificates.caCertificate,
                path: '/user?access_token=x',
                headers: {},
            });
        });

        const requestEntry = expect.objectContaining({
            event: 'request',
            host: HOST,
            path: '/user',
            status: 201,
        });

        expect(logs).toContainEqual(requestEntry);

        const logsJson = JSON.stringify(logs);

        expect(logsJson).not.toContain('real-secret');
        expect(logsJson).not.toContain('access_token');
    });
});

describe('mitm proxy with a variable source', () => {
    it('answers 502 and sends nothing upstream when the source fails', async () => {
        const logs: LogEntry[] = [];
        const before = received.length;

        const failing = () => Promise.reject(new Error('GitHub App token request failed with status 401'));

        await withSecretProxy(failing, { logs }, async (proxyPort) => {
            const response = await requestThroughProxy(proxyPort, `${HOST}:443`, {
                ca: proxyCertificates.caCertificate,
                path: '/user',
                headers: {},
            });

            expect(response.status).toBe(502);
        });

        expect(received).toHaveLength(before);
        expect(logs).toContainEqual({
            event: 'header-error',
            host: HOST,
            error: 'GitHub App token request failed with status 401',
        });
    });

    it('adds the value of the source', async () => {
        const source = () => Promise.resolve('ghs_app');

        await withSecretProxy(source, {}, async (proxyPort) => {
            const response = await requestThroughProxy(proxyPort, `${HOST}:443`, {
                ca: proxyCertificates.caCertificate,
                path: '/',
                headers: { authorization: 'token placeholder' },
            });
            const echo = JSON.parse(response.body) as Echo;

            expect(echo.headers.authorization).toBe('token ghs_app');
        });
    });
});

type ProxyTestOptions = { upstreamCa?: string; logs?: LogEntry[] };

function withProxy(options: ProxyTestOptions, run: (proxyPort: number) => Promise<void>): Promise<void> {
    return withSecretProxy('real-secret', options, run);
}

async function withSecretProxy(
    secret: ValueSource | string,
    { upstreamCa = upstreamCertificates.caCertificate, logs = [] }: ProxyTestOptions,
    run: (proxyPort: number) => Promise<void>
): Promise<void> {
    const source: ValueSource = isString(secret) ? () => Promise.resolve(secret) : secret;
    const authorization = async () => {
        const value = await source();

        return `token ${value}`;
    };
    const rules: HeaderRules = new Map([
        [
            HOST,
            { authorization },
        ],
    ]);
    const proxy = createMitmProxy({
        rules,
        certificates: proxyCertificates,
        log: (entry) => logs.push(entry),
        localRoutes: new Map([
            [
                '/local/',
                (_request, response) => response.writeHead(201).end('local'),
            ],
        ]),
    });
    const request = vi.spyOn(https, 'request').mockImplementation(((
        options: https.RequestOptions,
        callback: (response: http.IncomingMessage) => void
    ) => realHttpsRequest({
        ...options,
        host: '127.0.0.1',
        port: upstreamPort,
        ca: upstreamCa,
    }, callback)) as typeof https.request);

    try {
        const proxyPort = await listen(proxy);

        await run(proxyPort);
    } finally {
        request.mockRestore();
        proxy.closeAllConnections();
        proxy.close();
    }
}

type Request = { ca: string; path: string; headers: http.OutgoingHttpHeaders; method?: string; body?: string };

async function requestThroughProxy(proxyPort: number, authority: string, request: Request) {
    const socket = await connect(proxyPort, authority);
    const servername = authority.split(':')[0] === '127.0.0.1' ? HOST : authority.split(':')[0];

    return send({
        createConnection: () => tls.connect({
            socket,
            servername,
            ca: request.ca,
        }),
        method: request.method ?? 'GET',
        path: request.path,
        headers: request.headers,
    }, request.body);
}

function connect(proxyPort: number, authority: string): Promise<net.Socket> {
    return new Promise((resolve, reject) => {
        http.request({
            host: '127.0.0.1',
            port: proxyPort,
            method: 'CONNECT',
            path: authority,
        })
            .on('connect', (response: http.IncomingMessage, socket: net.Socket) => {
                if (response.statusCode === 200) {
                    resolve(socket);
                } else {
                    reject(new Error(`CONNECT ${authority}: ${response.statusCode}`));
                }
            })
            .on('error', reject)
            .end();
    });
}

function send(options: http.RequestOptions, body?: string): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
        const request = http.request(options, (response) => {
            let text = '';

            response.on('data', (chunk: Buffer) => {
                text += chunk.toString();
            });
            response.on('end', () => resolve({
                status: response.statusCode ?? 0,
                body: text,
            }));
        });

        request.on('error', reject);
        request.end(body);
    });
}

function listen(server: net.Server): Promise<number> {
    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
    });
}
