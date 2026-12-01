import { readFileSync } from 'node:fs';
import { Agent, request } from 'node:https';
import { join } from 'node:path';

import { NOTES_REMOTE_URL } from '../../const/NOTES_REMOTE_URL';

/** The Secret nextjs-app-tls, mounted as a directory so that kubelet updates it on renewal. */
const MTLS_DIRECTORY = '/etc/mtls';

type TlsFiles = {
    ca: string;
    cert: string;
    key: string;
};

function readTlsFile(directory: string, name: string): string {
    const path = join(directory, name);

    return readFileSync(path, 'utf8');
}

function readTlsFiles(directory: string): TlsFiles {
    return {
        ca: readTlsFile(directory, 'ca.crt'),
        cert: readTlsFile(directory, 'tls.crt'),
        key: readTlsFile(directory, 'tls.key'),
    };
}

function isSameTlsFiles(a: TlsFiles, b: TlsFiles): boolean {
    const isSameCertificate = a.cert === b.cert && a.key === b.key;

    return isSameCertificate && a.ca === b.ca;
}

/**
 * Creates a `fetch`-like GET for obsidian-sync with the client certificate of nextjs-app (mTLS).
 * obsidian-sync allows this certificate only on its published-file port, and the client trusts
 * only the private CA. The files are read on every call; the keep-alive agent is replaced when
 * they change, so a renewed certificate (every 4 days) is used at once without a restart.
 */
export function createNotesRemoteFetch(directory: string): (path: string) => Promise<Response> {
    let current: { files: TlsFiles; agent: Agent } | undefined;

    const getAgent = (): Agent => {
        const files = readTlsFiles(directory);

        if (current && isSameTlsFiles(current.files, files)) {
            return current.agent;
        }

        current?.agent.destroy();
        current = {
            files,
            agent: new Agent({
                ...files,
                keepAlive: true,
                minVersion: 'TLSv1.2',
            }),
        };

        return current.agent;
    };

    return (path) => {
        const url = new URL(path, NOTES_REMOTE_URL());
        const agent = getAgent();

        return new Promise<Response>((resolve, reject) => {
            const clientRequest = request(url, {
                method: 'GET',
                agent,
            }, (incoming) => {
                const chunks: Buffer[] = [];

                incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
                incoming.on('error', reject);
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

            clientRequest.on('error', reject);
            clientRequest.end();
        });
    };
}

/** GET from obsidian-sync, for example `/?note=<name>`. */
export const fetchNotesRemote = createNotesRemoteFetch(MTLS_DIRECTORY);
