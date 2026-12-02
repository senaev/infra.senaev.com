import { createPrivateKey, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Agent, request } from 'node:https';
import type { Socket } from 'node:net';
import { join } from 'node:path';

import { NOTES_REMOTE_URL } from '../../const/NOTES_REMOTE_URL';

/** The Secret nextjs-app-tls, mounted as a directory so that kubelet updates it on renewal. */
const MTLS_DIRECTORY = '/etc/mtls';

/**
 * Two limits of the same length. Until the response headers arrive (DNS lookup, TCP connect, TLS
 * handshake, the wait for the headers) there is a fixed deadline. After that, the request fails when
 * its socket gets no data for this long between two chunks of the body, so a slow download that
 * still progresses is fine.
 */
const INACTIVITY_TIMEOUT_MS = 30_000;

/**
 * kubelet swaps the files of a renewed Secret at once, but two reads can still fall on both sides
 * of the swap. A pair that does not match is read again, a bounded number of times.
 */
const MAX_TLS_READ_ATTEMPTS = 3;

type TlsFiles = {
    ca: string;
    cert: string;
    key: string;
};

function readTlsFile(directory: string, name: string): string {
    const path = join(directory, name);

    return readFileSync(path, 'utf8');
}

function isMatchingPair({ cert, key }: TlsFiles): boolean {
    try {
        const certificate = new X509Certificate(cert);
        const privateKey = createPrivateKey(key);

        return certificate.checkPrivateKey(privateKey);
    } catch {
        return false;
    }
}

/** Reads the certificate and the key of one generation of the Secret, or throws. */
function readTlsFiles(directory: string): TlsFiles {
    for (let attempt = 1; attempt <= MAX_TLS_READ_ATTEMPTS; attempt++) {
        const files = {
            ca: readTlsFile(directory, 'ca.crt'),
            cert: readTlsFile(directory, 'tls.crt'),
            key: readTlsFile(directory, 'tls.key'),
        };

        if (isMatchingPair(files)) {
            return files;
        }
    }

    throw new Error(`The client certificate and key in ${directory} do not match`);
}

/**
 * Closes a replaced agent without cutting the responses it is still receiving: idle keep-alive
 * sockets are destroyed now, and each socket in use is destroyed once its response has ended.
 */
function closeAgentGracefully(agent: Agent): void {
    agent.on('free', (socket: Socket) => {
        socket.destroy();
    });

    for (const sockets of Object.values(agent.freeSockets)) {
        for (const socket of sockets ?? []) {
            socket.destroy();
        }
    }
}

function isSameTlsFiles(a: TlsFiles, b: TlsFiles): boolean {
    const isSameCertificate = a.cert === b.cert && a.key === b.key;

    return isSameCertificate && a.ca === b.ca;
}

/**
 * Creates a `fetch`-like GET for obsidian-sync with the client certificate of nextjs-app (mTLS).
 * obsidian-sync allows this certificate only on its published-file routes, and the client trusts
 * only the private CA. The files are read on every call; the keep-alive agent is replaced when
 * they change, so a renewed certificate (every 4 days) is used at once without a restart. The old
 * agent finishes the responses it has started.
 */
export function createNotesRemoteFetch({
    origin, directory, inactivityTimeoutMs,
}: {
    /** For example `https://host:8443`; the paths are resolved against it. */
    origin: string;
    /** The mounted Secret with `ca.crt`, `tls.crt` and `tls.key`. */
    directory: string;
    inactivityTimeoutMs: number;
}): (path: string) => Promise<Response> {
    let current: { files: TlsFiles; agent: Agent } | undefined;

    const getAgent = (): Agent => {
        const files = readTlsFiles(directory);

        if (current && isSameTlsFiles(current.files, files)) {
            return current.agent;
        }

        const previous = current;

        current = {
            files,
            agent: new Agent({
                ...files,
                keepAlive: true,
                minVersion: 'TLSv1.2',
            }),
        };

        if (previous) {
            closeAgentGracefully(previous.agent);
        }

        return current.agent;
    };

    return (path) => new Promise<Response>((resolve, reject) => {
        // Inside the executor, so a bad path or unreadable credentials reject instead of throwing.
        const url = new URL(path, origin);
        const agent = getAgent();
        const clientRequest = request(url, {
            method: 'GET',
            agent,
        }, (incoming) => {
            const chunks: Buffer[] = [];

            incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
            incoming.on('error', reject);
            // A response cut by the timeout or by the server: `end` never comes.
            incoming.on('aborted', () => {
                reject(new Error('The response from obsidian-sync was aborted'));
            });
            incoming.on('end', () => {
                const headers = new Headers();

                for (const [
                    name,
                    value,
                ] of Object.entries(incoming.headers)) {
                    if (value !== undefined) {
                        const headerValue = Array.isArray(value) ? value.join(', ') : value;

                        headers.set(name, headerValue);
                    }
                }

                const status = incoming.statusCode ?? 502;
                const body = status === 204 || status === 304 ? null : Buffer.concat(chunks);

                resolve(new Response(body, {
                    status,
                    headers,
                }));
            });
        });

        // `ClientRequest.setTimeout` starts only once the socket has connected, so DNS lookup and
        // TCP connect get their own deadline, which ends when the headers arrive.
        const headersDeadline = setTimeout(() => {
            clientRequest.destroy(new Error(`No response headers from obsidian-sync in ${inactivityTimeoutMs} ms`));
        }, inactivityTimeoutMs);

        clientRequest.on('response', () => clearTimeout(headersDeadline));
        clientRequest.on('close', () => clearTimeout(headersDeadline));
        // Socket inactivity, for the body. `setTimeout` alone does not end the request, so it is
        // destroyed; that fails the request, or the response if it has started.
        clientRequest.setTimeout(inactivityTimeoutMs, () => {
            clientRequest.destroy(new Error(`No data from obsidian-sync for ${inactivityTimeoutMs} ms`));
        });
        clientRequest.on('error', reject);
        clientRequest.end();
    });
}

/** GET from obsidian-sync, for example `/?note=<name>`. */
export const fetchNotesRemote = createNotesRemoteFetch({
    origin: NOTES_REMOTE_URL,
    directory: MTLS_DIRECTORY,
    inactivityTimeoutMs: INACTIVITY_TIMEOUT_MS,
});
