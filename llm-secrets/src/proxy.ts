import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import type { Duplex } from 'node:stream';
import tls from 'node:tls';

import { isPositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { getObjectEntries } from 'senaev-utils/src/utils/Object/getObjectEntries/getObjectEntries';
import { fromEntries } from 'senaev-utils/src/utils/Object/fromEntries/fromEntries';

import type { Certificates } from './certificates';
import {
    HOP_BY_HOP_HEADERS, type HeaderRules, type ValueSource,
} from './rules';

export type LogEntry = Record<string, string | number>;

export type ProxyOptions = {
    rules: HeaderRules;
    certificates: Certificates;
    log: (entry: LogEntry) => void;
    /** Path prefix → handler of a request sent to the proxy itself, not through it. */
    localRoutes: ReadonlyMap<string, http.RequestListener>;
};

const ESTABLISHED = 'HTTP/1.1 200 Connection Established\r\n\r\n';

/**
 * `http://<proxy>/forward/<host>/<path>` goes to `https://<host>/<path>` with the rule headers of
 * that host, for clients that cannot use HTTPS_PROXY. Hosts without a rule are refused.
 */
export const FORWARD_PATH = '/forward/';

export function createMitmProxy(options: ProxyOptions): http.Server {
    const secureContext = tls.createSecureContext({
        cert: options.certificates.serverCertificate,
        key: options.certificates.serverKey,
    });
    const forwarders = new Map([...options.rules].map(([
        host,
        headers,
    ]) => [
        host,
        createForwarder(host, headers, options),
    ]));

    const proxy = http.createServer((request, response) => {
        const url = request.url ?? '';

        if (url.startsWith(FORWARD_PATH)) {
            forwardLocally(url, request, response, forwarders);

            return;
        }

        const route = [...options.localRoutes].find(([prefix]) => url.startsWith(prefix));

        if (route) {
            route[1](request, response);

            return;
        }

        response.writeHead(405, { 'content-type': 'text/plain' }).end('Use this proxy as HTTPS_PROXY (CONNECT).\n');
    });

    proxy.on('connect', (request: http.IncomingMessage, client: Duplex, head: Buffer) => {
        const target = parseAuthority(request.url ?? '');

        if (!target) {
            client.end('HTTP/1.1 400 Bad Request\r\n\r\n');

            return;
        }

        const forwarder = target.port === 443 ? forwarders.get(target.host) : undefined;

        if (forwarder) {
            intercept(client, head, secureContext, forwarder);
        } else {
            tunnel(client, head, target, options.log);
        }
    });

    return proxy;
}

function forwardLocally(
    url: string,
    request: http.IncomingMessage,
    response: http.ServerResponse,
    forwarders: ReadonlyMap<string, http.Server>
): void {
    const target = url.slice(FORWARD_PATH.length);
    const slash = target.indexOf('/');
    const host = slash === -1 ? target : target.slice(0, slash);
    const forwarder = forwarders.get(host);

    if (!forwarder) {
        response.writeHead(403, { 'content-type': 'text/plain' }).end(`No rule for ${host}.\n`);

        return;
    }

    request.url = slash === -1 ? '/' : target.slice(slash);
    forwarder.emit('request', request, response);
}

function intercept(client: Duplex, head: Buffer, secureContext: tls.SecureContext, forwarder: http.Server): void {
    client.write(ESTABLISHED);

    if (head.length > 0) {
        client.unshift(head);
    }

    const tlsSocket = new tls.TLSSocket(client as net.Socket, {
        isServer: true,
        secureContext,
    });

    tlsSocket.on('error', () => tlsSocket.destroy());
    forwarder.emit('connection', tlsSocket);
}

function createForwarder(host: string, ruleHeaders: Readonly<Record<string, ValueSource>>, options: ProxyOptions): http.Server {
    const agent = new https.Agent({ keepAlive: true });

    return http.createServer((request, response) => {
        if (!request.url?.startsWith('/')) {
            response.writeHead(400).end();

            return;
        }

        resolveHeaders(ruleHeaders).then((headers) => {
            if (!response.destroyed) {
                forward({
                    host,
                    ruleHeaders: headers,
                    agent,
                    request,
                    response,
                    options,
                });
            }
        }, (error: unknown) => {
            options.log({
                event: 'header-error',
                host,
                error: error instanceof Error ? error.message : 'unknown error',
            });
            response.writeHead(502).end();
        });
    });
}

async function resolveHeaders(ruleHeaders: Readonly<Record<string, ValueSource>>): Promise<Record<string, string>> {
    const pending = getObjectEntries(ruleHeaders).map(async ([
        name,
        value,
    ]): Promise<[string, string]> => [
        name,
        await value(),
    ]);
    const entries = await Promise.all(pending);

    return fromEntries(entries);
}

type Forward = {
    host: string;
    ruleHeaders: Readonly<Record<string, string>>;
    agent: https.Agent;
    request: http.IncomingMessage;
    response: http.ServerResponse;
    options: ProxyOptions;
};

function forward({
    host, ruleHeaders, agent, request, response, options,
}: Forward): void {
    const startedAt = Date.now();
    const upstreamRequest = https.request({
        host,
        port: 443,
        servername: host,
        agent,
        method: request.method,
        path: request.url,
        headers: {
            ...withoutHopByHop(request.headers),
            host,
            ...ruleHeaders,
        },
    }, (upstreamResponse) => {
        const responseHeaders = withoutHopByHop(upstreamResponse.headers);

        response.writeHead(upstreamResponse.statusCode ?? 502, responseHeaders);
        upstreamResponse.on('error', () => response.destroy());
        upstreamResponse.on('close', () => {
            if (!upstreamResponse.complete) {
                response.destroy();
            }
        });
        upstreamResponse.pipe(response);
        options.log({
            event: 'request',
            host,
            method: request.method ?? '',
            path: request.url?.split('?')[0] ?? '',
            status: upstreamResponse.statusCode ?? 0,
            ms: Date.now() - startedAt,
        });
    });

    upstreamRequest.on('error', (error) => {
        options.log({
            event: 'upstream-error',
            host,
            error: error.message,
        });

        if (response.headersSent) {
            response.destroy();
        } else {
            response.writeHead(502).end();
        }
    });

    response.on('close', () => {
        if (!response.writableFinished) {
            upstreamRequest.destroy();
        }
    });
    request.pipe(upstreamRequest);
}

function tunnel(client: Duplex, head: Buffer, target: Authority, log: ProxyOptions['log']): void {
    let connected = false;
    const upstream = net.connect(target.port, target.host, () => {
        connected = true;
        client.write(ESTABLISHED);
        upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
    });

    upstream.on('error', (error) => {
        log({
            event: 'tunnel-error',
            host: target.host,
            port: target.port,
            error: error.message,
        });

        if (connected) {
            client.destroy();
        } else {
            client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        }
    });
    client.on('error', () => upstream.destroy());
    client.on('close', () => upstream.destroy());
}

type Authority = { host: string; port: number };

export function parseAuthority(authority: string): Authority | undefined {
    const match = /^(?:\[([0-9a-f:.]+)\]|([a-z0-9.-]+)):(\d{1,5})$/i.exec(authority);
    const host = match?.[1] ?? match?.[2];
    const port = Number(match?.[3]);

    if (!host || !isValidPort(port)) {
        return undefined;
    }

    return {
        host: host.toLowerCase(),
        port,
    };
}

function isValidPort(port: number): boolean {
    return isPositiveInteger(port) && port <= 65535;
}

function withoutHopByHop<T extends http.IncomingHttpHeaders>(headers: T): T {
    const nominated = new Set((headers.connection ?? '')
        .split(',')
        .map((name) => name.trim().toLowerCase()));
    const kept = getObjectEntries(headers).filter(([name]) => !HOP_BY_HOP_HEADERS.has(name) && !nominated.has(name));

    return fromEntries(kept) as T;
}
