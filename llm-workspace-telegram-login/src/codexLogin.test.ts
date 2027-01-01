import {
    escapeTelegramMarkdown, telegramCode, telegramLink,
} from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';
import {
    describe, expect, it, vi,
} from 'vitest';
import type { InlineKeyboardMarkup } from 'senaev-utils/src/utils/TelegramApi/types';

import type {
    CodexDeviceLogin, CodexDevicePrompt, CodexPairing,
} from './codex';
import { CODEX_LOGOUT_BUTTON_DATA, createCodexLogin } from './codexLogin';
import { ADD_CODEX_DEVICE_BUTTON_DATA } from './codexPairing';
import type { PairedCodexDevice } from './codexRemoteControl';
import type { LoginResult } from './login';

vi.mock('./logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        },
    };
});

const PROMPT: CodexDevicePrompt = {
    url: 'https://auth.openai.com/codex/device',
    code: 'SXSO-F4TZE',
};

function linkMessage(intro: string): string {
    return [
        escapeTelegramMarkdown(intro),
        escapeTelegramMarkdown('Open the link, sign in to ChatGPT, and enter this code. It expires in 15 minutes.'),
        telegramLink({
            text: 'Log in to Codex',
            url: PROMPT.url,
        }),
        telegramCode(PROMPT.code),
    ].join('\n\n');
}

// A device login whose result the test ends by hand.
function createDeviceLogin(prompt: Promise<CodexDevicePrompt> = Promise.resolve(PROMPT)) {
    let finish: (result: LoginResult) => void = () => undefined;
    const result = new Promise<LoginResult>((resolve) => {
        finish = resolve;
    });
    const login: CodexDeviceLogin = {
        prompt,
        result,
        cancel: vi.fn(),
    };

    return {
        login,
        finish,
    };
}

type PairingSetup = {
    pairing?: CodexPairing | Error;
    connectionError?: string;
    devices: PairedCodexDevice[];
};

function setup(initiallyLoggedIn: boolean, logoutWorks = true, pairingSetup: PairingSetup = { devices: [] }) {
    let loggedIn = initiallyLoggedIn;
    const logins: ReturnType<typeof createDeviceLogin>[] = [];
    const sent: string[] = [];
    const keyboards: (InlineKeyboardMarkup | undefined)[] = [];
    const edits: { messageId: number; markdown: string }[] = [];
    const ensureEnabled = vi.fn(() => Promise.resolve());
    const listPairedDevices = vi.fn(() => Promise.resolve(pairingSetup.devices));
    const unpairDevice = vi.fn(() => Promise.resolve());
    const startPairing = vi.fn(() => {
        const { pairing } = pairingSetup;

        if (pairing instanceof Error || pairing === undefined) {
            return Promise.reject(pairing ?? new Error('no pairing in this test'));
        }

        return Promise.resolve(pairing);
    });
    const logout = vi.fn(() => {
        if (logoutWorks) {
            loggedIn = false;
        }

        return Promise.resolve();
    });
    const codexLogin = createCodexLogin({
        enqueue: (_description, step) => step(),
        publishAuth: () => Promise.resolve(),
        isLoggedIn: () => Promise.resolve(loggedIn),
        startLogin: () => {
            const deviceLogin = createDeviceLogin();

            logins.push(deviceLogin);

            return deviceLogin.login;
        },
        logout,
        startPairing,
        remoteControl: {
            ensureEnabled,
            listPairedDevices,
            unpairDevice,
        },
        readLastConnectionError: () => Promise.resolve(pairingSetup.connectionError),
        sendMarkdown: (markdown, replyMarkup) => {
            sent.push(markdown);
            keyboards.push(replyMarkup);

            return Promise.resolve();
        },
        editMarkdown: (messageId, markdown) => {
            edits.push({
                messageId,
                markdown,
            });

            return Promise.resolve();
        },
    });

    return {
        codexLogin,
        logins,
        sent,
        keyboards,
        edits,
        logout,
        ensureEnabled,
        listPairedDevices,
        unpairDevice,
        startPairing,
        setLoggedIn: (value: boolean) => {
            loggedIn = value;
        },
    };
}

// Lets the result of the login reach the report.
async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) {
        await Promise.resolve();
    }
}

describe('createCodexLogin', () => {
    it('sends the link and the code on /codex_auth, and confirms the login when the command succeeds', async () => {
        const {
            codexLogin, logins, sent, setLoggedIn, ensureEnabled,
        } = setup(false);

        await codexLogin.handleAuthCommand();

        expect(sent).toEqual([linkMessage('🔑 Codex login')]);

        setLoggedIn(true);
        logins[0]?.finish({ ok: true });
        await settle();

        const item = sent.at(-1);
        const escapeTelegramMarkdownResult = escapeTelegramMarkdown('✅ Codex is logged in.');

        expect(item).toBe(escapeTelegramMarkdownResult);
        expect(ensureEnabled).toHaveBeenCalledOnce();
    });

    it('rechecks Remote Control after a delayed auth change and skips logged out sessions', async () => {
        const {
            codexLogin, ensureEnabled, setLoggedIn,
        } = setup(true);

        ensureEnabled.mockRejectedValueOnce(new Error('daemon starting'));
        await codexLogin.checkLogin();
        await codexLogin.checkLogin();
        setLoggedIn(false);
        await codexLogin.checkLogin();
        expect(ensureEnabled).toHaveBeenCalledTimes(2);
    });

    it('reports a failed login with its reason', async () => {
        const {
            codexLogin, logins, sent,
        } = setup(false);

        await codexLogin.handleAuthCommand();
        logins[0]?.finish({
            ok: false,
            reason: 'exit code 1: device auth timed out after 15 minutes',
        });
        await settle();

        const item = sent.at(-1);
        const escapeTelegramMarkdownResult = escapeTelegramMarkdown('❌ The Codex login failed: exit code 1: device auth timed out after 15 minutes\n\nSend /codex_auth to try again.');

        expect(item).toBe(escapeTelegramMarkdownResult);
    });

    it('does not confirm a login that the status does not show', async () => {
        const {
            codexLogin, logins, sent,
        } = setup(false);

        await codexLogin.handleAuthCommand();
        logins[0]?.finish({ ok: true });
        await settle();

        const item = sent.at(-1);

        expect(item).toContain('still not logged in');
    });

    it('stops the running login on a new /codex_auth, and reports only the new one', async () => {
        const {
            codexLogin, logins, sent, setLoggedIn,
        } = setup(false);

        await codexLogin.handleAuthCommand();
        await codexLogin.handleAuthCommand();

        expect(logins[0]?.login.cancel).toHaveBeenCalled();

        logins[0]?.finish({
            ok: false,
            reason: 'killed',
        });
        setLoggedIn(true);
        logins[1]?.finish({ ok: true });
        await settle();

        expect(sent).toEqual([
            linkMessage('🔑 Codex login'),
            linkMessage('🔑 Codex login'),
            escapeTelegramMarkdown('✅ Codex is logged in.'),
        ]);
    });

    it('says when the login cannot start', async () => {
        const sent: string[] = [];
        const codexLogin = createCodexLogin({
            enqueue: (_description, step) => step(),
            publishAuth: () => Promise.resolve(),
            isLoggedIn: () => Promise.resolve(false),
            startLogin: () => {
                const rejected = Promise.reject(new Error('the login command did not print a link and a code in time'));

                return createDeviceLogin(rejected).login;
            },
            logout: () => Promise.resolve(),
            startPairing: () => Promise.reject(new Error('not used')),
            remoteControl: {
                ensureEnabled: () => Promise.resolve(),
                listPairedDevices: () => Promise.resolve([]),
                unpairDevice: () => Promise.resolve(),
            },
            readLastConnectionError: () => Promise.resolve(undefined),
            sendMarkdown: (markdown) => {
                sent.push(markdown);

                return Promise.resolve();
            },
            editMarkdown: () => Promise.resolve(),
        });

        await codexLogin.handleAuthCommand();

        expect(sent).toEqual([escapeTelegramMarkdown('Could not start the Codex login: the login command did not print a link and a code in time')]);
    });

    it('starts a login by itself once when Codex is logged out, and again only after a login', async () => {
        const {
            codexLogin, logins, sent, setLoggedIn,
        } = setup(false);

        await codexLogin.checkLogin();

        expect(sent).toEqual([linkMessage('🔑 Codex is logged out.')]);

        // The code expires: no new login until the user asks or the login comes back and is lost again.
        logins[0]?.finish({
            ok: false,
            reason: 'expired',
        });
        await settle();
        await codexLogin.checkLogin();

        expect(logins).toHaveLength(1);

        setLoggedIn(true);
        await codexLogin.checkLogin();
        setLoggedIn(false);
        await codexLogin.checkLogin();

        expect(logins).toHaveLength(2);
    });

    it('sends nothing while Codex is logged in', async () => {
        const {
            codexLogin, logins, sent,
        } = setup(true);

        await codexLogin.checkLogin();

        expect(logins).toHaveLength(0);
        expect(sent).toEqual([]);
    });

    it('does not start a second login while one waits for the user', async () => {
        const { codexLogin, logins } = setup(false);

        await codexLogin.handleAuthCommand();
        await codexLogin.checkLogin();

        expect(logins).toHaveLength(1);
    });

    it('stops the running login on stop, and reports nothing', async () => {
        const {
            codexLogin, logins, sent,
        } = setup(false);

        await codexLogin.handleAuthCommand();
        codexLogin.stop();
        logins[0]?.finish({
            ok: false,
            reason: 'killed',
        });
        await settle();

        expect(logins[0]?.login.cancel).toHaveBeenCalled();
        expect(sent).toHaveLength(1);
    });

    it('shows the status with a logout button on /codex_auth when Codex is logged in, and starts no login', async () => {
        const {
            codexLogin, logins, sent, keyboards,
        } = setup(true);

        await codexLogin.handleAuthCommand();

        expect(logins).toHaveLength(0);
        expect(sent).toEqual([escapeTelegramMarkdown('✅ Codex is logged in.')]);
        expect(keyboards).toEqual([
            {
                inline_keyboard: [
                    [
                        {
                            text: '🚪 Log out',
                            callback_data: CODEX_LOGOUT_BUTTON_DATA,
                        },
                    ],
                ],
            },
        ]);
    });

    it('logs out on the button, rewrites the status message, and starts no login by itself after it', async () => {
        const {
            codexLogin, logins, edits, logout,
        } = setup(true);

        const handleLogoutButtonResult = codexLogin.handleLogoutButton(7);

        await expect(handleLogoutButtonResult).resolves.toBe('🚪 Logged out');

        expect(logout).toHaveBeenCalledTimes(1);
        expect(edits).toEqual([
            {
                messageId: 7,
                markdown: escapeTelegramMarkdown('🚪 Codex is logged out. Send /codex_auth to log in.'),
            },
        ]);

        await codexLogin.checkLogin();

        expect(logins).toHaveLength(0);

        await codexLogin.handleAuthCommand();

        expect(logins).toHaveLength(1);
    });

    it('says so when Codex is still logged in after the logout', async () => {
        const { codexLogin, edits } = setup(true, false);

        const handleLogoutButtonResult = codexLogin.handleLogoutButton(7);

        await expect(handleLogoutButtonResult).resolves.toBe('❌ Still logged in, see the logs');
        expect(edits).toEqual([]);
    });
});

describe('the /codex_pair command', () => {
    const devices: PairedCodexDevice[] = [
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
    ];

    it('sends the pairing code with its expiry and where to enter it', async () => {
        const { codexLogin, sent } = setup(true, true, {
            devices: [],
            pairing: {
                code: 'ABCD-EFGH',
                expiresAt: new Date('2026-11-20T19:10:00.000Z'),
            },
        });

        await codexLogin.handlePairCommand();

        expect(sent).toEqual([
            [
                escapeTelegramMarkdown('No Codex devices are paired. Use this code to pair your first device.'),
                telegramCode('ABCD-EFGH'),
                escapeTelegramMarkdown('In the ChatGPT app: Codex → Connect computer → Start pairing → Pair manually. The code is valid until 19:10 UTC.'),
            ].join('\n\n'),
        ]);
    });

    it('shows each paired device and lets the owner request another code', async () => {
        const {
            codexLogin, sent, keyboards, startPairing, unpairDevice,
        } = setup(true, true, {
            devices,
            pairing: {
                code: 'ABCD-EFGH',
                expiresAt: new Date('2026-11-20T19:10:00.000Z'),
            },
        });

        await codexLogin.handlePairCommand();

        expect(sent).toEqual(['Paired Codex devices']);
        const labels = keyboards[0]?.inline_keyboard.flat().map((button) => button.text);

        expect(labels).toEqual([
            'Unpair Phone',
            'Unpair Tablet',
            'Pair another device',
        ]);
        expect(startPairing).not.toHaveBeenCalled();

        const notice = await codexLogin.handlePairingButton(ADD_CODEX_DEVICE_BUTTON_DATA, 7);

        expect(notice).toBe('Pairing code sent');
        const code = telegramCode('ABCD-EFGH');

        expect(sent[1]).toContain(code);
        expect(startPairing).toHaveBeenCalledTimes(1);
        expect(unpairDevice).not.toHaveBeenCalled();
    });

    it('unpairs only the selected device and rejects a button from an old environment', async () => {
        const {
            codexLogin, keyboards, edits, unpairDevice, listPairedDevices,
        } = setup(true, true, { devices });

        await codexLogin.handlePairCommand();
        const button = keyboards[0]?.inline_keyboard[1]?.[0];

        if (button === undefined || !('callback_data' in button)) {
            throw new Error('Expected an unpair button');
        }

        const callbackBytes = Buffer.byteLength(button.callback_data);

        expect(callbackBytes).toBeLessThanOrEqual(64);
        const notice = await codexLogin.handlePairingButton(button.callback_data, 9);

        expect(notice).toBe('Device unpaired');
        expect(unpairDevice).toHaveBeenCalledExactlyOnceWith(devices[1]);
        expect(edits).toEqual([
            {
                messageId: 9,
                markdown: escapeTelegramMarkdown('✅ Unpaired Tablet.\n\nPaired Codex devices'),
            },
        ]);

        const otherEnvironment = devices.map((device) => {
            return {
                ...device,
                environmentId: 'other-environment',
            };
        });

        listPairedDevices.mockResolvedValue(otherEnvironment);
        const staleNotice = await codexLogin.handlePairingButton(button.callback_data, 9);

        expect(staleNotice).toBe('Device is no longer paired here. Send /codex_pair to refresh.');
        expect(unpairDevice).toHaveBeenCalledTimes(1);
    });

    it('reports an unavailable list without assuming that there are no pairings', async () => {
        const {
            codexLogin, sent, listPairedDevices, startPairing,
        } = setup(true);

        listPairedDevices.mockRejectedValue(new Error('daemon unavailable'));
        await codexLogin.handlePairCommand();

        expect(sent[0]).toContain('Could not check paired Codex devices');
        expect(startPairing).not.toHaveBeenCalled();
    });

    it('says why there is no code, with the last error of the remote control connection', async () => {
        const { codexLogin, sent } = setup(true, true, {
            devices: [],
            pairing: new Error('remoteControl/pairing/start failed: remote control pairing is unavailable until enrollment completes'),
            connectionError: 'remote control server enrollment failed: HTTP 403 Forbidden, body: {"detail":"Multi-factor authentication required"}',
        });

        await codexLogin.handlePairCommand();

        const joined = [
            '❌ Could not create a pairing code: remoteControl/pairing/start failed: remote control pairing is unavailable until enrollment completes',
            'The last error of the remote control connection: remote control server enrollment failed: HTTP 403 Forbidden, body: {"detail":"Multi-factor authentication required"}',
        ].join('\n\n');

        expect(sent).toEqual([escapeTelegramMarkdown(joined)]);
    });

    it('says that remote control does not run when the daemon socket is missing', async () => {
        const { codexLogin, sent } = setup(true, true, {
            devices: [],
            pairing: new Error('failed to connect to /home/codex/.codex/app-server-control/app-server-control.sock'),
        });

        await codexLogin.handlePairCommand();

        const escapeTelegramMarkdownResult = escapeTelegramMarkdown('The helper cannot reach the Codex daemon');

        expect(sent[0]).toContain(escapeTelegramMarkdownResult);
    });

    it('asks for a login first when Codex is logged out', async () => {
        const { codexLogin, sent } = setup(false, true, {
            devices: [],
            pairing: {
                code: 'ABCD-EFGH',
                expiresAt: new Date(),
            },
        });

        await codexLogin.handlePairCommand();

        expect(sent).toEqual([escapeTelegramMarkdown('Codex is logged out. Send /codex_auth first, then /codex_pair.')]);
    });
});
