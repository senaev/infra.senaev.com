import {
    describe, expect, it, vi,
} from 'vitest';

import { createLoginAssistant } from './loginAssistant';
import {
    createSession, DATADOG_CONNECTED, DATADOG_NEEDS_LOGIN, dependenciesWith, GRAFANA_NEEDS_LOGIN, loggedInUntil,
    MCP_LINK_MESSAGE, panel, PANEL_ID, plain, REDIRECT_URL, setup,
} from './testing/assistantFixtures';

vi.mock('./logger', () => {
    return {
        logger: {
            error: vi.fn(),
            warn: vi.fn(),
        },
    };
});

describe('the /claude_mcp command', () => {
    it('posts a message at once and turns it into the panel', async () => {
        const servers = [
            DATADOG_CONNECTED,
            GRAFANA_NEEDS_LOGIN,
        ];
        const loggedInUntilResult = loggedInUntil(30);
        const {
            assistant, editable, sent,
        } = setup(loggedInUntilResult, [], servers);

        await assistant.handleMcpCommand();

        expect(sent).toEqual([]);
        expect(editable).toEqual([
            {
                replyTo: undefined,
                texts: [
                    plain('⏳ Checking the MCP servers…'),
                    panel(servers).markdown,
                ],
                keyboard: panel(servers).replyMarkup,
            },
        ]);
    });

    it('says so when the servers cannot be listed, and keeps the login that waits for a code', async () => {
        const claudeLogin = createSession();
        const texts: string[] = [];
        const dependenciesWithResult = dependenciesWith({
            startLogin: () => {
                return claudeLogin;
            },
            listMcpServers: () => {
                return Promise.reject(new Error('claude mcp list failed with exit code 1'));
            },
            sendEditableMarkdown: (markdown) => {
                texts.push(markdown);

                return {
                    edit: (edited) => {
                        texts.push(edited);

                        return Promise.resolve();
                    },
                };
            },
        });
        const assistant = createLoginAssistant(dependenciesWithResult);

        await assistant.handleClaudeButton('login', undefined);
        await assistant.handleMcpCommand();

        const item = texts.at(-1);
        const plainResult = plain('Could not list the MCP servers: claude mcp list failed with exit code 1. Send /claude_mcp to try again.');

        expect(item).toBe(plainResult);
        expect(claudeLogin.cancel).not.toHaveBeenCalled();
        const handleTextResult = assistant.handleText('the-code#state');

        await expect(handleTextResult).resolves.toBe(true);
        expect(claudeLogin.submitCode).toHaveBeenCalledWith('the-code#state');
    });
});

describe('the login button', () => {
    it('replies to the panel with the link, and cancels a Claude login that waits for a code', async () => {
        const claudeLogin = createSession();
        const loggedInUntilResult = loggedInUntil(30);
        const {
            assistant, editable, mcpLogins,
        } = setup(loggedInUntilResult, [
            claudeLogin,
            createSession(),
        ], [DATADOG_NEEDS_LOGIN]);

        await assistant.handleClaudeButton('login', undefined);
        const notice = await assistant.handleMcpButton('login', 'datadog', PANEL_ID);

        expect(notice).toBe('🔑 The login link is in the chat');
        expect(claudeLogin.cancel).toHaveBeenCalledOnce();
        expect(mcpLogins).toEqual(['datadog']);
        expect(editable).toEqual([
            {
                replyTo: PANEL_ID,
                texts: [
                    plain('⏳ Starting the login to datadog…'),
                    MCP_LINK_MESSAGE,
                ],
                keyboard: undefined,
            },
        ]);
    });

    it('says in the same message when the link does not come', async () => {
        const failing = createSession({ authorizationUrl: Promise.reject(new Error('no link')) });
        const loggedInUntilResult = loggedInUntil(30);
        const { assistant, editable } = setup(loggedInUntilResult, [failing], [DATADOG_NEEDS_LOGIN]);

        const handleMcpButtonResult = assistant.handleMcpButton('login', 'datadog', PANEL_ID);

        await expect(handleMcpButtonResult).resolves.toBe('❌ The login did not start');

        const item = editable[0]?.texts.at(-1);
        const plainResult = plain('❌ Could not start the login to datadog: no link');

        expect(item).toBe(plainResult);
        expect(failing.cancel).toHaveBeenCalledOnce();
        const handleTextResult = assistant.handleText('anything');

        await expect(handleTextResult).resolves.toBe(false);
    });

    it('marks the link of an earlier login as stopped when a new one starts', async () => {
        const loggedInUntilResult = loggedInUntil(30);
        const { assistant, editable } = setup(loggedInUntilResult, [], [DATADOG_NEEDS_LOGIN]);

        await assistant.handleMcpButton('login', 'datadog', PANEL_ID);
        await assistant.handleMcpButton('login', 'datadog', PANEL_ID);

        const item2 = editable[0]?.texts.at(-1);
        const plainResult = plain('⏹ The login to datadog was stopped.');

        expect(item2).toBe(plainResult);
        const item = editable[1]?.texts.at(-1);

        expect(item).toBe(MCP_LINK_MESSAGE);
    });
});

describe('a redirect URL for an MCP login', () => {
    it('ends the link message with the result and rewrites the panel in place', async () => {
        const session = createSession();
        const loggedInUntilResult = loggedInUntil(30);
        const {
            assistant, editable, panelEdits, setMcpServers,
        } = setup(loggedInUntilResult, [session], [DATADOG_NEEDS_LOGIN]);

        await assistant.handleMcpButton('login', 'datadog', PANEL_ID);
        setMcpServers([DATADOG_CONNECTED]);

        const handleTextResult = assistant.handleText(` ${REDIRECT_URL} `);

        await expect(handleTextResult).resolves.toBe(true);

        expect(session.submitCode).toHaveBeenCalledWith(REDIRECT_URL);
        const item = editable[0]?.texts.at(-1);
        const plainResult = plain('✅ Logged in to datadog. New Claude Code sessions can use it.');

        expect(item).toBe(plainResult);
        expect(panelEdits).toEqual([
            {
                messageId: PANEL_ID,
                ...panel([DATADOG_CONNECTED]),
            },
        ]);
    });

    it('is reported when the login command finished, but the server still needs a login', async () => {
        const loggedInUntilResult = loggedInUntil(30);
        const {
            assistant, editable, panelEdits,
        } = setup(loggedInUntilResult, [], [DATADOG_NEEDS_LOGIN]);

        await assistant.handleMcpButton('login', 'datadog', PANEL_ID);
        await assistant.handleText(REDIRECT_URL);

        const item = editable[0]?.texts.at(-1);
        const plainResult = plain('❌ The login command finished, but datadog still needs a login.');

        expect(item).toBe(plainResult);
        expect(panelEdits).toHaveLength(1);
    });

    it('is reported when the login fails, and the next text starts nothing', async () => {
        const session = createSession({
            submitCode: () => {
                return Promise.resolve({
                    ok: false,
                    reason: 'That doesn\'t look like a redirect URL for this sign-in',
                });
            },
        });
        const loggedInUntilResult = loggedInUntil(30);
        const {
            assistant, editable, sent,
        } = setup(loggedInUntilResult, [session], [DATADOG_NEEDS_LOGIN]);

        await assistant.handleMcpButton('login', 'datadog', PANEL_ID);
        const handleTextResult = assistant.handleText('wrong');

        await expect(handleTextResult).resolves.toBe(true);
        await assistant.handleText('again');

        const item2 = editable[0]?.texts.at(-1);
        const plainResult2 = plain('❌ The login to datadog failed: That doesn\'t look like a redirect URL for this sign-in');

        expect(item2).toBe(plainResult2);
        const item = sent.at(-1);
        const plainResult = plain('No login is waiting for a code. Send /claude_auth or /claude_mcp to start one.');

        expect(item).toBe(plainResult);
    });

    it('posts a new panel when the panel message is not known', async () => {
        const loggedInUntilResult = loggedInUntil(30);
        const {
            assistant, panelEdits, sent, setMcpServers,
        } = setup(loggedInUntilResult, [], [DATADOG_NEEDS_LOGIN]);

        await assistant.handleMcpButton('login', 'datadog', undefined);
        setMcpServers([DATADOG_CONNECTED]);
        await assistant.handleText(REDIRECT_URL);

        expect(panelEdits).toEqual([]);
        expect(sent).toEqual([panel([DATADOG_CONNECTED]).markdown]);
    });
});

describe('the saved notices', () => {
    it('are written again at the next check when a write failed', async () => {
        const writes: string[][] = [];
        const dependenciesWithResult = dependenciesWith({
            listMcpServers: () => {
                return Promise.resolve([DATADOG_NEEDS_LOGIN]);
            },
            writeMcpNotices: (serverNames) => {
                writes.push(serverNames);

                return writes.length === 1 ? Promise.reject(new Error('disk full')) : Promise.resolve();
            },
        });
        const assistant = createLoginAssistant(dependenciesWithResult);

        const checkMcpServersResult = assistant.checkMcpServers();

        await expect(checkMcpServersResult).rejects.toThrow('disk full');
        await assistant.checkMcpServers();

        expect(writes).toEqual([
            ['datadog'],
            ['datadog'],
        ]);
    });
});

describe('the logout button', () => {
    it('logs out, stops a login of that server, rewrites the panel, and adds no notice', async () => {
        const mcpLogin = createSession();
        const loggedInUntilResult = loggedInUntil(30);
        const {
            assistant, editable, sent, panelEdits, mcpLogouts, setMcpServers, storedNotices,
        } = setup(loggedInUntilResult, [mcpLogin], [DATADOG_CONNECTED]);

        await assistant.handleMcpButton('login', 'datadog', PANEL_ID);
        setMcpServers([DATADOG_NEEDS_LOGIN]);

        const handleMcpButtonResult = assistant.handleMcpButton('logout', 'datadog', PANEL_ID);

        await expect(handleMcpButtonResult).resolves.toBe('🚪 Logged out');

        expect(mcpLogin.cancel).toHaveBeenCalledOnce();
        const item = editable[0]?.texts.at(-1);
        const plainResult = plain('⏹ The login to datadog was stopped.');

        expect(item).toBe(plainResult);
        expect(mcpLogouts).toEqual(['datadog']);
        expect(panelEdits).toEqual([
            {
                messageId: PANEL_ID,
                ...panel([DATADOG_NEEDS_LOGIN], '🚪 Logged out of datadog.'),
            },
        ]);
        const storedNoticesResult = storedNotices();

        expect(storedNoticesResult).toEqual(['datadog']);

        await assistant.checkMcpServers();

        expect(sent).toEqual([]);
    });

    it('shows a failure in the panel', async () => {
        const panelEdits: string[] = [];
        const dependenciesWithResult = dependenciesWith({
            logoutMcpServer: () => {
                return Promise.reject(new Error('claude mcp logout failed with exit code 1'));
            },
            editMarkdown: (_, markdown) => {
                panelEdits.push(markdown);

                return Promise.resolve();
            },
        });
        const assistant = createLoginAssistant(dependenciesWithResult);

        const handleMcpButtonResult = assistant.handleMcpButton('logout', 'datadog', PANEL_ID);

        await expect(handleMcpButtonResult).resolves.toBe('❌ The logout failed');

        expect(panelEdits).toEqual([panel([DATADOG_CONNECTED], '❌ Could not log out of datadog: claude mcp logout failed with exit code 1').markdown]);
    });
});

describe('the MCP server check', () => {
    it('posts the panel once for the servers that need a login, and again after one was logged in and lost it', async () => {
        const loggedInUntilResult = loggedInUntil(30);
        const {
            assistant, sent, keyboards, setMcpServers, storedNotices,
        } = setup(loggedInUntilResult, [], [
            DATADOG_NEEDS_LOGIN,
            GRAFANA_NEEDS_LOGIN,
        ]);
        const bothNeedLogin = [
            DATADOG_NEEDS_LOGIN,
            GRAFANA_NEEDS_LOGIN,
        ];

        await assistant.checkMcpServers();
        await assistant.checkMcpServers();

        expect(sent).toEqual([panel(bothNeedLogin, '⚠️ Some MCP servers of Claude Code need a login: datadog, grafana.').markdown]);
        expect(keyboards).toEqual([panel(bothNeedLogin).replyMarkup]);
        const storedNoticesResult = storedNotices();

        expect(storedNoticesResult).toEqual([
            'datadog',
            'grafana',
        ]);

        setMcpServers([
            DATADOG_CONNECTED,
            GRAFANA_NEEDS_LOGIN,
        ]);
        await assistant.checkMcpServers();
        setMcpServers(bothNeedLogin);
        await assistant.checkMcpServers();

        const item = sent.at(-1);

        expect(item).toBe(panel(bothNeedLogin, '⚠️ Some MCP servers of Claude Code need a login: datadog.').markdown);
        expect(sent).toHaveLength(2);
    });

    it('does not repeat the notice after a restart', async () => {
        const loggedInUntilResult = loggedInUntil(30);
        const {
            assistant, sent, setStoredNotices,
        } = setup(loggedInUntilResult, [], [DATADOG_NEEDS_LOGIN]);

        setStoredNotices(['datadog']);
        await assistant.checkMcpServers();

        expect(sent).toEqual([]);
    });

    it('says nothing when every server is connected', async () => {
        const loggedInUntilResult = loggedInUntil(30);
        const { assistant, sent } = setup(loggedInUntilResult, [], [DATADOG_CONNECTED]);

        await assistant.checkMcpServers();

        expect(sent).toEqual([]);
    });
});
