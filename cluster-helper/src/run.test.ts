import { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';

import { run } from './run';

const mocks = vi.hoisted(() => {
    const closed: string[] = [];

    const failingServers = new Set<string>();

    return {
        closed,
        failingServers,
        publicServerWebhookSecretToken: undefined as string | undefined,
        loggerError: vi.fn(),
        createServer: (name: string) => {
            return {
                listen: () => Promise.resolve(),
                close: () => {
                    closed.push(`${name} server`);

                    if (failingServers.has(name)) {
                        return Promise.reject(new Error(`${name} server failed to close`));
                    }

                    return Promise.resolve();
                },
            };
        },
        getCurrentTelegramBotInfo: vi.fn(),
        callTelegramApi: vi.fn(),
    };
});

vi.mock('./env', () => {
    return {
        API_DOMAIN: 'api.test',
        MEDIA_WORKSPACES: [
            { name: 'first' },
            { name: 'second' },
        ],
        FAMILY_CALENDAR_ID: 'calendar-id',
        FAMILY_CALENDAR_SERVICE_ACCOUNT_KEY: 'key',
        OPENROUTER_API_KEY: 'openrouter-key',
        DIARY_TRACKING_SENAEV_CHAT_ID: 'diary-tracking-chat',
        TG_CLUSTER_CHAT_ID: 1,
        TG_SENAEV_COM_BOT_DIRECT_MESSAGE_WITH_OWNER_CHAT_ID: 'owner-chat',
        TG_TOKEN_SENAEV_COM_BOT: 'token',
    };
});
vi.mock('./logger', () => {
    return {
        logger: {
            info: vi.fn(),
            error: mocks.loggerError,
        },
    };
});
vi.mock('./startupTimer', () => {
    return { logStartupStep: vi.fn() };
});
vi.mock('./obsidianSyncApi', () => {
    return {
        createObsidianSyncApi: () => {
            return {};
        },
    };
});
vi.mock('./alerts/alertingHeartbeatMonitor', () => {
    return {
        createAlertingHeartbeatMonitor: () => {
            return {
                start: vi.fn(),
                stop: () => {
                    mocks.closed.push('alerting heartbeat monitor');
                },
            };
        },
    };
});
vi.mock('./alerts/outageReport', () => {
    return {
        createOutageReport: () => new Signal(null),
    };
});
vi.mock('./familyCalendar/googleCalendarApi', () => {
    return { createGoogleCalendarApi: vi.fn() };
});
vi.mock('./familyCalendar/familyCalendarWatcher', () => {
    return {
        createFamilyCalendarWatcher: () => {
            return {
                start: vi.fn(),
                stop: () => {
                    mocks.closed.push('family calendar watcher');
                },
            };
        },
    };
});
vi.mock('./createInternalServer', () => {
    return { createInternalServer: () => mocks.createServer('internal') };
});
vi.mock('./createPublicRoutes', () => {
    return {
        TELEGRAM_WEBHOOK_PATH: '/telegram-webhook',
        createPublicRoutes: ({ webhookSecretToken }: { webhookSecretToken: string }) => {
            mocks.publicServerWebhookSecretToken = webhookSecretToken;

            return () => Promise.resolve();
        },
    };
});
vi.mock('senaev-utils/src/utils/mtls/watchTlsCredentials', () => {
    return {
        watchTlsCredentials: () => Promise.resolve({
            credentials: {},
            stop: () => {
                mocks.closed.push('certificate watcher');
            },
        }),
    };
});
vi.mock('senaev-utils/src/utils/mtls/mtlsClient', () => {
    return {
        createMtlsClient: ({ origin }: { origin: string }) => {
            return {
                close: () => {
                    mocks.closed.push(`${new URL(origin).hostname.split('.')[0]} client`);

                    return Promise.resolve();
                },
            };
        },
    };
});
vi.mock('./createMtlsServer', () => {
    return { createMtlsServer: () => mocks.createServer('mtls') };
});
vi.mock('senaev-utils/src/utils/TelegramApi/getCurrentTelegramBotInfo', () => {
    return { getCurrentTelegramBotInfo: mocks.getCurrentTelegramBotInfo };
});
vi.mock('senaev-utils/src/utils/TelegramApi/callTelegramApi', () => {
    return { callTelegramApi: mocks.callTelegramApi };
});

const signalHandlers = new Map<string, () => void>();
let exited: Promise<number | undefined>;

beforeEach(() => {
    mocks.closed.length = 0;
    mocks.failingServers.clear();
    mocks.publicServerWebhookSecretToken = undefined;
    mocks.loggerError.mockReset();
    signalHandlers.clear();
    mocks.getCurrentTelegramBotInfo.mockReset().mockResolvedValue({ id: 1 });
    mocks.callTelegramApi.mockReset().mockResolvedValue(undefined);
    vi.spyOn(process, 'once').mockImplementation(((event: string, handler: () => void) => {
        signalHandlers.set(event, handler);

        return process;
    }) as typeof process.once);
    exited = new Promise((resolve) => {
        vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
            resolve(code);
        }) as typeof process.exit);
    });
});

describe('run', () => {
    it('after SIGTERM closes the servers, then the heartbeat monitor, the clients and the certificate watcher, and exits', async () => {
        await run();

        expect(mocks.closed).toEqual([]);

        signalHandlers.get('SIGTERM')?.();

        expect(await exited).toBe(0);
        expect(mocks.closed).toEqual([
            'internal server',
            'mtls server',
            'alerting heartbeat monitor',
            'family calendar watcher',
            'senaev-codex client',
            'senaev-claude-code client',
            'node-shell client',
            'second-media-server-helper client',
            'first-media-server-helper client',
            'transcriber client',
            'senaev-code-tools client',
            'obsidian-sync client',
            'certificate watcher',
        ]);
    });

    it('closes the other servers, the clients and the watcher when one server fails to close, then exits with 1', async () => {
        mocks.failingServers.add('internal');
        await run();

        signalHandlers.get('SIGTERM')?.();

        expect(await exited).toBe(1);
        expect(mocks.closed).toEqual([
            'internal server',
            'mtls server',
            'alerting heartbeat monitor',
            'family calendar watcher',
            'senaev-codex client',
            'senaev-claude-code client',
            'node-shell client',
            'second-media-server-helper client',
            'first-media-server-helper client',
            'transcriber client',
            'senaev-code-tools client',
            'obsidian-sync client',
            'certificate watcher',
        ]);
        const expectedObject = expect.objectContaining({ errors: [expect.objectContaining({ message: 'internal server failed to close' })] });
        const expectedType = expect.any(String);

        expect(mocks.loggerError).toHaveBeenCalledExactlyOnceWith(
            expectedObject,
            expectedType
        );
    });

    it('gives Telegram the same webhook secret that the public routes check', async () => {
        await run();

        expect(mocks.publicServerWebhookSecretToken).toMatch(/^[0-9a-f]{64}$/u);
        const expectedObject = expect.objectContaining({
            method: 'setWebhook',
            body: expect.objectContaining({ secret_token: mocks.publicServerWebhookSecretToken }),
        });

        expect(mocks.callTelegramApi).toHaveBeenCalledExactlyOnceWith(expectedObject);
    });

    it('throws when the start fails, and leaves the exit to the caller', async () => {
        mocks.getCurrentTelegramBotInfo.mockRejectedValue(new Error('Telegram is down'));

        const result = run();

        await expect(result).rejects.toThrow('Telegram is down');

        expect(process.exit).not.toHaveBeenCalled();
        expect(mocks.closed).toEqual([]);
    });
});
