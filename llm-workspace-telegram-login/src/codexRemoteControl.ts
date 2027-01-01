import { on, once } from 'node:events';

import { isNumber } from 'senaev-utils/src/types/Number/Number';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { hasOwnProperty } from 'senaev-utils/src/utils/Object/hasOwnProperty/hasOwnProperty';
import { isString } from 'senaev-utils/src/utils/String/isString';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import WebSocket from 'ws';

export type PairedCodexDevice = {
    environmentId: string;
    clientId: string;
    name: string;
};

export type CodexRemoteControl = {
    ensureEnabled(): Promise<void>;
    listPairedDevices(): Promise<PairedCodexDevice[]>;
    unpairDevice(device: PairedCodexDevice): Promise<void>;
};

class DaemonError extends Error {}

// Socket and JSON parser errors can include untrusted fragments of a response.
export function describeDaemonError(error: unknown): string {
    if (error instanceof DaemonError) {
        return error.message;
    }

    if (error instanceof Error) {
        return error.name;
    }

    return 'Unknown daemon error';
}

type DaemonMethod = 'initialize' | 'remoteControl/enable' | 'remoteControl/status/read' | 'remoteControl/client/list' | 'remoteControl/client/revoke';

type DaemonRequest = (method: DaemonMethod, params: JsonObject | undefined) => Promise<unknown>;

async function withDaemonRequests<T>(socketPath: string, run: (request: DaemonRequest) => Promise<T>): Promise<T> {
    // The local app server speaks WebSocket over the same Unix socket used by the pairing CLI.
    const signal = AbortSignal.timeout(10_000);
    const socket = new WebSocket(`ws+unix:${socketPath}:/`, {
        handshakeTimeout: 3000,
        maxPayload: 1024 * 1024,
    });

    // Terminating an unfinished handshake can emit an error after the iterator is closed.
    socket.on('error', () => undefined);
    const messages = on(socket, 'message', {
        signal,
        close: ['close'],
    });
    let requestId = 0;

    async function request(method: DaemonMethod, params: JsonObject | undefined): Promise<unknown> {
        requestId += 1;
        const id = requestId;

        const payload = JSON.stringify({
            id,
            method,
            params,
        });

        signal.throwIfAborted();
        socket.send(payload);

        while (true) {
            const message = await messages.next();

            if (message.done) {
                throw new DaemonError('The Codex daemon closed the connection');
            }

            const args: unknown[] = message.value;
            const [
                data,
                isBinary,
            ] = args;

            if (isBinary || !Buffer.isBuffer(data)) {
                continue;
            }

            const text = data.toString('utf8');
            const reply: unknown = JSON.parse(text);

            if (!isObject(reply) || reply.id !== id || hasOwnProperty(reply, 'method')) {
                continue;
            }

            if (!hasOwnProperty(reply, 'result')) {
                const code = isObject(reply.error) && isNumber(reply.error.code) ? reply.error.code : 'unknown';

                throw new DaemonError(`The Codex daemon rejected ${method} (code ${code})`);
            }

            return reply.result;
        }
    }

    try {
        await once(socket, 'open', { signal });
        await request('initialize', {
            clientInfo: {
                name: 'senaev-telegram-login',
                version: '1.0.0',
            },
            capabilities: { experimentalApi: true },
        });
        const initialized = JSON.stringify({ method: 'initialized' });

        socket.send(initialized);

        return await run(request);
    } finally {
        await messages.return?.();
        socket.terminate();
    }
}

// An auth owner change can disable Remote Control after a successful login.
async function readStatus(request: DaemonRequest, recover: boolean): Promise<unknown> {
    const status = await request('remoteControl/status/read', undefined);

    if (recover && isObject(status) && status.status === 'disabled') {
        return request('remoteControl/enable', {});
    }

    return status;
}

async function readEnvironmentId(request: DaemonRequest, recover: boolean): Promise<string> {
    const status = await readStatus(request, recover);

    if (!isObject(status)) {
        throw new DaemonError('Invalid Remote Control status');
    }

    if (status.status === 'connecting' || status.status === 'disabled' || status.status === 'errored') {
        throw new DaemonError(`Codex Remote Control is ${status.status}`);
    }

    if (status.status !== 'connected' || !isString(status.environmentId) || status.environmentId === '') {
        throw new DaemonError('Missing connected Remote Control environment');
    }

    return status.environmentId;
}

function readDevice(value: unknown, environmentId: string): PairedCodexDevice {
    if (!isObject(value) || !isString(value.clientId) || value.clientId === '') {
        throw new DaemonError('Invalid paired device from the Codex daemon');
    }

    const name = [
        value.displayName,
        value.deviceModel,
        value.deviceType,
    ]
        .find((label) => isString(label) && label.trim() !== '');

    return {
        environmentId,
        clientId: value.clientId,
        name: isString(name) ? name.trim() : 'Unnamed device',
    };
}

export function createCodexRemoteControl(socketPath: string): CodexRemoteControl {
    return {
        ensureEnabled: () => withDaemonRequests(socketPath, async (request) => {
            await readStatus(request, true);
        }),

        listPairedDevices: () => withDaemonRequests(socketPath, async (request) => {
            const environmentId = await readEnvironmentId(request, true);
            const devices = new Map<string, PairedCodexDevice>();
            const seenCursors = new Set<string>();
            let cursor: string | undefined;

            do {
                const page = await request('remoteControl/client/list', {
                    environmentId,
                    cursor,
                    limit: 100,
                });

                if (!isObject(page) || !Array.isArray(page.data)) {
                    throw new DaemonError('Invalid paired device list from the Codex daemon');
                }

                for (const value of page.data) {
                    const device = readDevice(value, environmentId);

                    devices.set(device.clientId, device);
                }

                if (page.nextCursor == null) {
                    break;
                }

                if (!isString(page.nextCursor) || seenCursors.has(page.nextCursor)) {
                    throw new DaemonError('Invalid paired device cursor from the Codex daemon');
                }

                cursor = page.nextCursor;
                seenCursors.add(cursor);
            } while (cursor !== undefined);

            return [...devices.values()];
        }),

        unpairDevice: (device) => withDaemonRequests(socketPath, async (request) => {
            if (await readEnvironmentId(request, false) !== device.environmentId) {
                throw new DaemonError('The Codex Remote Control environment changed');
            }

            await request('remoteControl/client/revoke', {
                environmentId: device.environmentId,
                clientId: device.clientId,
            });
        }),
    };
}
