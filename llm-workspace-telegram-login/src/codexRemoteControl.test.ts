import { EventEmitter } from 'node:events';

import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

import { createCodexRemoteControl } from './codexRemoteControl';

type Request = {
    id?: number;
    method: string;
    params?: JsonObject;
};

const respond = vi.fn<(request: Request) => unknown>();
const terminate = vi.fn();

vi.mock('ws', () => {
    return {
        default: class DaemonSocket extends EventEmitter {
            public terminate = terminate;

            public constructor() {
                super();
                queueMicrotask(() => this.emit('open'));
            }

            public send(text: string): void {
                const request = JSON.parse(text) as Request;
                const reply = respond(request);

                if (request.id === undefined) {
                    return;
                }

                const notification = Buffer.from('{"method":"notification"}');
                const json = JSON.stringify({
                    id: request.id,
                    ...reply as JsonObject,
                });
                const message = Buffer.from(json);

                this.emit('message', notification, false);
                this.emit('message', message, false);
            }
        },
    };
});

describe('the Codex daemon pairing API', () => {
    const remoteControl = createCodexRemoteControl('/test/codex.sock');

    beforeEach(() => {
        terminate.mockClear();
        respond.mockReset();
    });

    it('enables a disabled daemon before listing devices in the new environment', async () => {
        respond
            .mockReturnValueOnce({ result: {} })
            .mockReturnValueOnce(undefined)
            .mockReturnValueOnce({
                result: {
                    status: 'disabled',
                    environmentId: null,
                },
            })
            .mockReturnValueOnce({
                result: {
                    status: 'connected',
                    environmentId: 'new',
                },
            })
            .mockReturnValueOnce({ result: { data: [] } });

        await remoteControl.listPairedDevices();
        expect(respond).toHaveBeenNthCalledWith(4, {
            id: 3,
            method: 'remoteControl/enable',
            params: {},
        });
        expect(respond).toHaveBeenLastCalledWith({
            id: 4,
            method: 'remoteControl/client/list',
            params: {
                environmentId: 'new',
                limit: 100,
            },
        });
    });

    it('does not re-enable or use a stale environment while connecting', async () => {
        respond
            .mockReturnValueOnce({ result: {} })
            .mockReturnValueOnce(undefined)
            .mockReturnValueOnce({
                result: {
                    status: 'connecting',
                    environmentId: 'old',
                },
            });

        const operation = remoteControl.listPairedDevices();

        await expect(operation).rejects.toThrow('connecting');
        expect(respond).toHaveBeenCalledTimes(3);
    });

    it('reports the rejected enable method and code without the response body', async () => {
        respond
            .mockReturnValueOnce({ result: {} })
            .mockReturnValueOnce(undefined)
            .mockReturnValueOnce({ result: { status: 'disabled' } })
            .mockReturnValueOnce({
                error: {
                    code: -32000,
                    message: 'private detail',
                },
            });

        const operation = remoteControl.ensureEnabled();

        await expect(operation).rejects.toThrow(/^The Codex daemon rejected remoteControl\/enable \(code -32000\)$/);
    });

    it('initializes the socket and reads all pages from the daemon environment', async () => {
        respond
            .mockReturnValueOnce({ result: {} })
            .mockReturnValueOnce(undefined)
            .mockReturnValueOnce({
                result: {
                    status: 'connected',
                    environmentId: 'environment',
                },
            })
            .mockReturnValueOnce({
                result: {
                    data: [
                        {
                            clientId: 'phone',
                            displayName: 'Phone',
                        },
                    ],
                    nextCursor: 'next',
                },
            })
            .mockReturnValueOnce({
                result: {
                    data: [
                        {
                            clientId: 'tablet',
                            deviceModel: 'Tablet',
                        },
                    ],
                },
            });

        const devices = await remoteControl.listPairedDevices();

        expect(devices).toEqual([
            {
                environmentId: 'environment',
                clientId: 'phone',
                name: 'Phone',
            },
            {
                environmentId: 'environment',
                clientId: 'tablet',
                name: 'Tablet',
            },
        ]);
        const initialize = expect.objectContaining({
            method: 'initialize',
            params: expect.objectContaining({ capabilities: { experimentalApi: true } }),
        });

        expect(respond).toHaveBeenNthCalledWith(1, initialize);
        expect(respond).toHaveBeenNthCalledWith(2, { method: 'initialized' });
        expect(respond).toHaveBeenNthCalledWith(3, {
            id: 2,
            method: 'remoteControl/status/read',
        });
        expect(respond).toHaveBeenNthCalledWith(4, {
            id: 3,
            method: 'remoteControl/client/list',
            params: {
                environmentId: 'environment',
                limit: 100,
            },
        });
        expect(respond).toHaveBeenNthCalledWith(5, {
            id: 4,
            method: 'remoteControl/client/list',
            params: {
                environmentId: 'environment',
                limit: 100,
                cursor: 'next',
            },
        });
        expect(terminate).toHaveBeenCalledTimes(1);
    });

    it('revokes the selected device only in the current environment', async () => {
        respond
            .mockReturnValueOnce({ result: {} })
            .mockReturnValueOnce(undefined)
            .mockReturnValueOnce({
                result: {
                    status: 'connected',
                    environmentId: 'environment',
                },
            })
            .mockReturnValueOnce({ result: {} });

        await remoteControl.unpairDevice({
            environmentId: 'environment',
            clientId: 'phone',
            name: 'Phone',
        });

        expect(respond).toHaveBeenLastCalledWith({
            id: 3,
            method: 'remoteControl/client/revoke',
            params: {
                environmentId: 'environment',
                clientId: 'phone',
            },
        });
        expect(terminate).toHaveBeenCalledTimes(1);
    });

    it('fails closed when the environment changes before revoking', async () => {
        respond
            .mockReturnValueOnce({ result: {} })
            .mockReturnValueOnce(undefined)
            .mockReturnValueOnce({
                result: {
                    status: 'connected',
                    environmentId: 'other-environment',
                },
            });

        const operation = remoteControl.unpairDevice({
            environmentId: 'environment',
            clientId: 'phone',
            name: 'Phone',
        });

        await expect(operation).rejects.toThrow('environment changed');
        expect(respond).toHaveBeenCalledTimes(3);
        expect(terminate).toHaveBeenCalledTimes(1);
    });
});
