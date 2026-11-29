import {
    describe, expect, it, vi,
} from 'vitest';

import {
    CLAUDE_LOGIN_BUTTON_DATA, CLAUDE_LOGOUT_BUTTON_DATA, EXPIRY_NOTICE_REPEAT_MS,
} from './claudeLogin';
import { createLoginAssistant } from './loginAssistant';
import {
    createSession, DAY_MS, dependenciesWith, LINK_MESSAGE, LOGGED_OUT, loggedInUntil, NOW, plain, setup,
} from './testing/assistantFixtures';

vi.mock('./logger', () => {
    return {
        logger: {
            info: vi.fn(),
            error: vi.fn(),
            warn: vi.fn(),
        },
    };
});

describe('the Claude login', () => {
    it('sends the login link', async () => {
        const loggedInUntilResult = loggedInUntil(30);
        const { assistant, sent } = setup(loggedInUntilResult);

        await assistant.handleClaudeButton('login', undefined);

        expect(sent).toEqual([LINK_MESSAGE]);
    });

    it('stops the earlier login when it starts a new one', async () => {
        const first = createSession();
        const loggedInUntilResult = loggedInUntil(30);
        const { assistant } = setup(loggedInUntilResult, [
            first,
            createSession(),
        ]);

        await assistant.handleClaudeButton('login', undefined);
        await assistant.handleClaudeButton('login', undefined);

        expect(first.cancel).toHaveBeenCalledOnce();
    });

    it('tells the user when the link does not come', async () => {
        const failing = createSession({ authorizationUrl: Promise.reject(new Error('no link')) });
        const loggedInUntilResult = loggedInUntil(30);
        const { assistant, sent } = setup(loggedInUntilResult, [failing]);

        await assistant.handleClaudeButton('login', undefined);

        expect(sent).toEqual([plain('Could not start the login: no link')]);
        expect(failing.cancel).toHaveBeenCalledOnce();
    });
});

describe('a login code', () => {
    it('is refused when no login waits for it', async () => {
        const loggedInUntilResult = loggedInUntil(30);
        const { assistant, sent } = setup(loggedInUntilResult);

        const handleTextResult = assistant.handleText('code');

        await expect(handleTextResult).resolves.toBe(false);

        expect(sent).toEqual([plain('No login is waiting for a code. Send /claude_auth or /claude_mcp to start one.')]);
    });

    it('goes to the login command without the spaces around it, and the user hears until when the login is valid', async () => {
        const session = createSession();
        const loggedInUntilResult = loggedInUntil(30);
        const { assistant, sent } = setup(loggedInUntilResult, [session]);

        await assistant.handleClaudeButton('login', undefined);
        const wasCode = await assistant.handleText('  the-code#state  ');

        expect(wasCode).toBe(true);
        expect(session.submitCode).toHaveBeenCalledWith('the-code#state');
        const item = sent.at(-1);
        const plainResult = plain('Logged in. The login is valid until 2027-01-09.');

        expect(item).toBe(plainResult);
    });

    it('still counts as a code when the status cannot be read or the answer cannot be sent', async () => {
        const failingStatus = createLoginAssistant({
            getAuthStatus: () => {
                return Promise.reject(new Error('status failed'));
            },
            startLogin: () => {
                return createSession();
            },
            logout: () => {
                return Promise.resolve();
            },
            listMcpServers: () => {
                return Promise.resolve([]);
            },
            startMcpLogin: () => {
                return createSession();
            },
            logoutMcpServer: () => {
                return Promise.resolve();
            },
            readMcpNotices: () => {
                return Promise.resolve([]);
            },
            writeMcpNotices: () => {
                return Promise.resolve();
            },
            sendEditableMarkdown: () => {
                return {
                    edit: () => {
                        return Promise.resolve();
                    },
                };
            },
            editMarkdown: () => {
                return Promise.resolve();
            },
            sendMarkdown: () => {
                return Promise.resolve();
            },
            now: () => {
                return NOW;
            },
        });
        const failingSend = createLoginAssistant({
            getAuthStatus: () => {
                const loggedInUntilResult = loggedInUntil(30);

                return Promise.resolve(loggedInUntilResult);
            },
            startLogin: () => {
                return createSession();
            },
            logout: () => {
                return Promise.resolve();
            },
            listMcpServers: () => {
                return Promise.resolve([]);
            },
            startMcpLogin: () => {
                return createSession();
            },
            logoutMcpServer: () => {
                return Promise.resolve();
            },
            readMcpNotices: () => {
                return Promise.resolve([]);
            },
            writeMcpNotices: () => {
                return Promise.resolve();
            },
            sendEditableMarkdown: () => {
                return {
                    edit: () => {
                        return Promise.resolve();
                    },
                };
            },
            editMarkdown: () => {
                return Promise.resolve();
            },
            sendMarkdown: vi.fn()
                .mockResolvedValueOnce(undefined)
                .mockRejectedValue(new Error('Telegram is down')),
            now: () => {
                return NOW;
            },
        });

        await failingStatus.handleClaudeButton('login', undefined);
        await failingSend.handleClaudeButton('login', undefined);

        const handleTextResult2 = failingStatus.handleText('code');

        await expect(handleTextResult2).resolves.toBe(true);
        const handleTextResult = failingSend.handleText('code');

        await expect(handleTextResult).resolves.toBe(true);
    });

    it('is reported when the login fails, and the next text starts nothing', async () => {
        const session = createSession({
            submitCode: () => {
                return Promise.resolve({
                    ok: false,
                    reason: 'exit code 1: invalid code',
                });
            },
        });
        const { assistant, sent } = setup(LOGGED_OUT, [session]);

        await assistant.handleClaudeButton('login', undefined);
        const handleTextResult = assistant.handleText('bad');

        await expect(handleTextResult).resolves.toBe(true);
        await assistant.handleText('bad again');

        const item2 = sent.at(-2);
        const plainResult2 = plain('The login failed: exit code 1: invalid code\n\nSend /claude_auth to try again.');

        expect(item2).toBe(plainResult2);
        const item = sent.at(-1);
        const plainResult = plain('No login is waiting for a code. Send /claude_auth or /claude_mcp to start one.');

        expect(item).toBe(plainResult);
    });

    it('is reported as a failure when the command succeeded but Claude Code is still logged out', async () => {
        const { assistant, sent } = setup(LOGGED_OUT);

        await assistant.handleClaudeButton('login', undefined);
        await assistant.handleText('code');

        const item2 = sent.at(-1);

        expect(item2).toContain('still not logged in');
        const item = sent.at(-1);

        expect(item).toContain('failed');
    });
});

describe('the login check', () => {
    it('stays silent while the login is valid for more than 5 days', async () => {
        const loggedInUntilResult = loggedInUntil(6);
        const { assistant, sent } = setup(loggedInUntilResult);

        await assistant.checkLogin();

        expect(sent).toEqual([]);
    });

    it('warns once a day from 5 days before the expiry', async () => {
        const loggedInUntilResult = loggedInUntil(5);
        const {
            assistant, sent, advance,
        } = setup(loggedInUntilResult);

        await assistant.checkLogin();
        advance(EXPIRY_NOTICE_REPEAT_MS - 1);
        await assistant.checkLogin();
        advance(1);
        await assistant.checkLogin();

        expect(sent).toEqual([
            plain('The Claude login expires on 2026-12-15 (in 5 days). Send /claude_auth to renew it.'),
            plain('The Claude login expires on 2026-12-15 (in 4 days). Send /claude_auth to renew it.'),
        ]);
    });

    it('warns again when a renewal is followed by a new warning window', async () => {
        const loggedInUntilResult3 = loggedInUntil(2);
        const {
            assistant, sent, setStatus,
        } = setup(loggedInUntilResult3);

        await assistant.checkLogin();
        const loggedInUntilResult2 = loggedInUntil(30);

        setStatus(loggedInUntilResult2);
        await assistant.checkLogin();
        const loggedInUntilResult = loggedInUntil(2);

        setStatus(loggedInUntilResult);
        await assistant.checkLogin();

        expect(sent).toHaveLength(2);
    });

    it('says once that Claude Code is logged out, and sends no link', async () => {
        const {
            assistant, sent, advance,
        } = setup(LOGGED_OUT);

        await assistant.checkLogin();
        advance(7 * DAY_MS);
        await assistant.checkLogin();

        expect(sent).toEqual([plain('Claude Code is logged out. Send /claude_auth to log in.')]);
    });

    it('says it again when the login is lost a second time', async () => {
        const {
            assistant, sent, setStatus,
        } = setup(LOGGED_OUT);

        await assistant.checkLogin();
        const loggedInUntilResult = loggedInUntil(30);

        setStatus(loggedInUntilResult);
        await assistant.checkLogin();
        setStatus(LOGGED_OUT);
        await assistant.checkLogin();

        expect(sent).toHaveLength(2);
    });

    it('tries again on the next check when the notice could not be sent', async () => {
        const send = vi.fn()
            .mockRejectedValueOnce(new Error('Telegram is down'))
            .mockResolvedValue(undefined);
        const assistant = createLoginAssistant({
            getAuthStatus: () => {
                return Promise.resolve(LOGGED_OUT);
            },
            startLogin: () => {
                return createSession();
            },
            logout: () => {
                return Promise.resolve();
            },
            listMcpServers: () => {
                return Promise.resolve([]);
            },
            startMcpLogin: () => {
                return createSession();
            },
            logoutMcpServer: () => {
                return Promise.resolve();
            },
            readMcpNotices: () => {
                return Promise.resolve([]);
            },
            writeMcpNotices: () => {
                return Promise.resolve();
            },
            sendEditableMarkdown: () => {
                return {
                    edit: () => {
                        return Promise.resolve();
                    },
                };
            },
            editMarkdown: () => {
                return Promise.resolve();
            },
            sendMarkdown: send,
            now: () => {
                return NOW;
            },
        });

        const checkLoginResult = assistant.checkLogin();

        await expect(checkLoginResult).rejects.toThrow('Telegram is down');
        await assistant.checkLogin();

        expect(send).toHaveBeenCalledTimes(2);
    });

    it('sends an expiry warning again on the next check when it could not be sent', async () => {
        const send = vi.fn()
            .mockRejectedValueOnce(new Error('Telegram is down'))
            .mockResolvedValue(undefined);
        const assistant = createLoginAssistant({
            getAuthStatus: () => {
                const loggedInUntilResult = loggedInUntil(3);

                return Promise.resolve(loggedInUntilResult);
            },
            startLogin: () => {
                return createSession();
            },
            logout: () => {
                return Promise.resolve();
            },
            listMcpServers: () => {
                return Promise.resolve([]);
            },
            startMcpLogin: () => {
                return createSession();
            },
            logoutMcpServer: () => {
                return Promise.resolve();
            },
            readMcpNotices: () => {
                return Promise.resolve([]);
            },
            writeMcpNotices: () => {
                return Promise.resolve();
            },
            sendEditableMarkdown: () => {
                return {
                    edit: () => {
                        return Promise.resolve();
                    },
                };
            },
            editMarkdown: () => {
                return Promise.resolve();
            },
            sendMarkdown: send,
            now: () => {
                return NOW;
            },
        });

        const checkLoginResult = assistant.checkLogin();

        await expect(checkLoginResult).rejects.toThrow('Telegram is down');
        await assistant.checkLogin();

        expect(send).toHaveBeenCalledTimes(2);
    });

    it('keeps a login that waits for a code while the user is still logged in, for a renewal', async () => {
        const session = createSession();
        const loggedInUntilResult = loggedInUntil(3);
        const {
            assistant, sent,
        } = setup(loggedInUntilResult, [session]);

        await assistant.handleClaudeButton('login', undefined);
        await assistant.checkLogin();
        await assistant.handleText('the-code#state');

        expect(session.cancel).not.toHaveBeenCalled();
        expect(session.submitCode).toHaveBeenCalledWith('the-code#state');
        const item = sent.at(-1);
        const plainResult = plain('Logged in. The login is valid until 2026-12-13.');

        expect(item).toBe(plainResult);
    });
});

describe('the /claude_auth command', () => {
    it('shows the status with the renew and logout buttons when Claude Code is logged in, and starts no login', async () => {
        const session = createSession();
        const loggedInUntilResult = loggedInUntil(30);
        const {
            assistant, sent, keyboards,
        } = setup(loggedInUntilResult, [session]);

        await assistant.handleAuthCommand();

        expect(sent).toEqual([plain('✅ Claude Code is logged in. The login is valid until 2027-01-09.')]);
        expect(keyboards).toEqual([
            {
                inline_keyboard: [
                    [
                        {
                            text: '🔑 Renew login',
                            callback_data: CLAUDE_LOGIN_BUTTON_DATA,
                        },
                        {
                            text: '🚪 Log out',
                            callback_data: CLAUDE_LOGOUT_BUTTON_DATA,
                        },
                    ],
                ],
            },
        ]);
        const handleTextResult = assistant.handleText('code');

        await expect(handleTextResult).resolves.toBe(false);
    });

    it('sends the login link when Claude Code is logged out', async () => {
        const { assistant, sent } = setup(LOGGED_OUT);

        await assistant.handleAuthCommand();

        expect(sent).toEqual([LINK_MESSAGE]);
    });

    it('sends the login link when the status cannot be read', async () => {
        const sent: string[] = [];
        const dependenciesWithResult = dependenciesWith({
            getAuthStatus: () => {
                return Promise.reject(new Error('status failed'));
            },
            sendMarkdown: (markdown) => {
                sent.push(markdown);

                return Promise.resolve();
            },
        });
        const assistant = createLoginAssistant(dependenciesWithResult);

        await assistant.handleAuthCommand();

        expect(sent).toEqual([LINK_MESSAGE]);
    });
});

describe('the buttons of the Claude status', () => {
    it('renew: sends a login link while Claude Code stays logged in', async () => {
        const loggedInUntilResult = loggedInUntil(30);
        const {
            assistant, sent, logouts,
        } = setup(loggedInUntilResult);

        const handleClaudeButtonResult = assistant.handleClaudeButton('login', 5);

        await expect(handleClaudeButtonResult).resolves.toBe('🔑 Login link sent');

        expect(sent).toEqual([LINK_MESSAGE]);
        const logoutsResult = logouts();

        expect(logoutsResult).toBe(0);
    });

    it('logout: logs out, rewrites the status message, and sends no logged-out notice for it', async () => {
        const loggedInUntilResult = loggedInUntil(30);
        const {
            assistant, sent, panelEdits, logouts,
        } = setup(loggedInUntilResult);

        const handleClaudeButtonResult = assistant.handleClaudeButton('logout', 5);

        await expect(handleClaudeButtonResult).resolves.toBe('🚪 Logged out');

        const logoutsResult = logouts();

        expect(logoutsResult).toBe(1);
        expect(panelEdits).toEqual([
            {
                messageId: 5,
                markdown: plain('🚪 Claude Code is logged out. Remote Control and the prompt API wait for the next login. Send /claude_auth to log in.'),
                replyMarkup: undefined,
            },
        ]);

        await assistant.checkLogin();

        expect(sent).toEqual([]);
    });

    it('logout: stops a Claude login that waits for a code', async () => {
        const session = createSession();
        const loggedInUntilResult = loggedInUntil(30);
        const { assistant } = setup(loggedInUntilResult, [session]);

        await assistant.handleClaudeButton('login', undefined);
        await assistant.handleClaudeButton('logout', 5);

        expect(session.cancel).toHaveBeenCalledOnce();
        const handleTextResult = assistant.handleText('code');

        await expect(handleTextResult).resolves.toBe(false);
    });

    it('logout: says so when Claude Code is still logged in after it', async () => {
        const dependenciesWithResult = dependenciesWith({
            getAuthStatus: () => {
                const loggedInUntilResult = loggedInUntil(30);

                return Promise.resolve(loggedInUntilResult);
            },
        });
        const assistant = createLoginAssistant(dependenciesWithResult);

        const handleClaudeButtonResult = assistant.handleClaudeButton('logout', 5);

        await expect(handleClaudeButtonResult).resolves.toBe('❌ Still logged in, see the logs');
    });
});
