import {
    Agent, fetch as undiciFetch, type RequestInit as UndiciRequestInit,
} from 'undici';

import type { ValueSignal } from '../ValueSignal/ValueSignal';

import { createSecureContextOptions, type TlsCredentials } from './tlsCredentials';

export type MtlsFetch = (path: string, init?: RequestInit) => Promise<Response>;

export type MtlsClient = {
    fetch: MtlsFetch;
    close: () => Promise<void>;
};

function createAgent(credentials: TlsCredentials, responseTimeoutMs: number | undefined): Agent {
    const connect = createSecureContextOptions(credentials);

    if (responseTimeoutMs === undefined) {
        return new Agent({ connect });
    }

    return new Agent({
        connect,
        headersTimeout: responseTimeoutMs,
        bodyTimeout: responseTimeoutMs,
    });
}

/**
 * Sends requests with a client certificate to a single origin, such as `https://host:8443`
 * without a trailing slash.
 * Pass a path starting with a single slash, such as `/status?ready=true`.
 * The client verifies the server certificate against the CA and hostname and refuses redirects.
 *
 * `credentials` comes from `watchTlsCredentials`, which the caller owns and stops. Each renewal
 * is used for new connections; the old connections finish their requests first. `close()`
 * unsubscribes the client.
 *
 * It uses undici's own `fetch` with its own `Agent`: the built-in `fetch` cannot take TLS
 * options, and a global dispatcher would change every other request of the process.
 *
 * `responseTimeoutMs` raises undici's limits on waiting for the response headers and between
 * body chunks (5 minutes each by default), for a service that answers only when a long job ends.
 */
export function createMtlsClient({
    origin, credentials, responseTimeoutMs,
}: {
    origin: string;
    credentials: ValueSignal<TlsCredentials>;
    responseTimeoutMs: number | undefined;
}): MtlsClient {
    const value = credentials.getValue();
    let agent = createAgent(value, responseTimeoutMs);
    const unsubscribe = credentials.subscribe((renewed) => {
        const previous = agent;

        agent = createAgent(renewed, responseTimeoutMs);
        void previous.close().catch(() => undefined);
    });

    return {
        fetch: (path, init) => {
            if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) {
                return Promise.reject(new Error('Pass a path starting with a single slash'));
            }

            const target = URL.parse(`${origin}${path}`);

            if (target?.origin !== origin) {
                return Promise.reject(new Error('Refusing to send the client certificate outside the configured origin'));
            }

            // The two Response and RequestInit types describe the same object. Only their declarations differ.
            return undiciFetch(target, {
                ...init as UndiciRequestInit,
                dispatcher: agent,
                redirect: 'error',
            }) as unknown as Promise<Response>;
        },
        close: () => {
            unsubscribe();

            return agent.close();
        },
    };
}
