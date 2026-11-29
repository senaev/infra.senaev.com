import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';
import { createTelegramRichMessage } from 'senaev-utils/src/utils/TelegramApi/createTelegramRichMessage';

import type { PlannedTrickyDadAction } from './actions/TrickyDadAction';
import type { TrickyDadCommandResult } from './runTrickyDadCommand';
import {
    formatTrickyDadReport, getTrickyDadReportChatIds, isTrickyDadCommandFailed, sendTrickyDadErrorReport, sendTrickyDadReport,
} from './sendTrickyDadReport';

vi.mock('../env', () => {
    return {
        OBSIDIAN_TASKS_CHAT_ID: 'tasks-chat',
        TRICKY_DAD_CHAT_ID: 'tricky-dad-chat',
        TG_TOKEN_SENAEV_COM_BOT: 'token',
    };
});

vi.mock('senaev-utils/src/utils/TelegramApi/createTelegramRichMessage', () => {
    return { createTelegramRichMessage: vi.fn() };
});

vi.mock('../logger', () => {
    return {
        logger: {
            info: vi.fn(),
            error: vi.fn(),
        },
    };
});

vi.mock('./actions/addItemsToSupabaseGroceryList', () => {
    return { addItemsToSupabaseGroceryList: vi.fn() };
});

function buildAction(type: string, emoji: string, reportChatId: string, entries: string[]): PlannedTrickyDadAction {
    return {
        type,
        emoji,
        reportChatId,
        entries,
        run: () => {
            return Promise.resolve([]);
        },
    };
}

const SHOPPING = buildAction('add_shopping_items', '🛒', 'tricky-dad-chat', ['Хлеб']);
const REMINDERS = buildAction('add_reminders', '👉', 'tasks-chat', ['Позвонить в банк']);

function buildResult(overrides: Partial<TrickyDadCommandResult> = {}): TrickyDadCommandResult {
    return {
        isCommandFallback: false,
        error: null,
        llmProvider: 'llm-server',
        llmAttempts: [
            {
                provider: 'llm-server',
                durationMs: 8500,
                error: null,
            },
        ],
        llmDurationMs: 8500,
        actionResults: [
            {
                action: SHOPPING,
                output: [],
                durationMs: 120,
                error: null,
            },
        ],
        ...overrides,
    };
}

describe('getTrickyDadReportChatIds', () => {
    it('sends a shopping result from the Tricky Dad chat only there', () => {
        const result = buildResult();
        const trickyDadReportChatIds = getTrickyDadReportChatIds(result, 'Tricky Dad Telegram chat');

        expect(trickyDadReportChatIds).toEqual(['tricky-dad-chat']);
    });

    it('sends a reminder from the Tricky Dad chat to the tasks chat and back to the source chat', () => {
        const result = buildResult({
            actionResults: [
                {
                    action: REMINDERS,
                    output: [],
                    durationMs: 1,
                    error: null,
                },
            ],
        });

        const trickyDadReportChatIds = getTrickyDadReportChatIds(result, 'Tricky Dad Telegram chat');

        expect(trickyDadReportChatIds).toEqual([
            'tasks-chat',
            'tricky-dad-chat',
        ]);
    });

    it('sends a command fallback to the tasks chat, where failures are watched', () => {
        const result = buildResult({ isCommandFallback: true });
        const trickyDadReportChatIds = getTrickyDadReportChatIds(result, 'Alisa');

        expect(trickyDadReportChatIds).toEqual(['tasks-chat']);
    });
});

describe('isTrickyDadCommandFailed', () => {
    it('does not count an LLM provider fallback as a failure', () => {
        const result = buildResult({
            llmProvider: 'openrouter',
            llmAttempts: [
                {
                    provider: 'llm-server',
                    durationMs: 90000,
                    error: 'timed out',
                },
                {
                    provider: 'openrouter',
                    durationMs: 900,
                    error: null,
                },
            ],
        });

        const isTrickyDadCommandFailedResult = isTrickyDadCommandFailed(result);

        expect(isTrickyDadCommandFailedResult).toBe(false);
    });

    it('counts a failed action as a failure', () => {
        const result = buildResult({
            actionResults: [
                {
                    action: SHOPPING,
                    output: [],
                    durationMs: 1,
                    error: '❌ Failed to run add_shopping_items: down',
                },
            ],
        });

        const isTrickyDadCommandFailedResult = isTrickyDadCommandFailed(result);

        expect(isTrickyDadCommandFailedResult).toBe(true);
    });
});

describe('formatTrickyDadReport', () => {
    it('renders purchases as Markdown list items, separated from the details block', () => {
        const text = formatTrickyDadReport({
            command: 'купи хлеб, яйца, молоко',
            source: 'Tricky Dad Telegram chat',
            durationSeconds: '1.00',
            result: buildResult({
                actionResults: [
                    {
                        action: buildAction('add_shopping_items', '🛒', 'tricky-dad-chat', [
                            'Хлеб',
                            'Яйца',
                            'Молоко',
                        ]),
                        output: [],
                        durationMs: 1,
                        error: null,
                    },
                ],
            }),
        });

        expect(text).toMatch(/^- 🛒 \*\*Хлеб\*\*\n- 🛒 \*\*Яйца\*\*\n- 🛒 \*\*Молоко\*\*\n\n<details>/);
    });

    it('lists the entries of every action and the LLM attempts', () => {
        const text = formatTrickyDadReport({
            command: 'купи хлеб, папа позвонит в банк',
            source: 'Tricky Dad Telegram chat',
            durationSeconds: '9.10',
            result: buildResult({
                llmProvider: 'openrouter',
                llmAttempts: [
                    {
                        provider: 'llm-server',
                        durationMs: 90000,
                        error: 'llm-server request timed out after 90000ms',
                    },
                    {
                        provider: 'openrouter',
                        durationMs: 900,
                        error: null,
                    },
                ],
                actionResults: [
                    {
                        action: SHOPPING,
                        output: [],
                        durationMs: 120,
                        error: null,
                    },
                    {
                        action: REMINDERS,
                        output: ['<found> 1'],
                        durationMs: 300,
                        error: null,
                    },
                ],
            }),
        });

        expect(text).toContain('🛒 **Хлеб**');
        expect(text).toContain('- 👉 **Позвонить в банк**\n\n\\<found\\> 1');
        expect(text).toContain('📍 Куда: 🛒 add\\_shopping\\_items, 👉 add\\_reminders');
        expect(text).toContain('🤖 LLM: llm\\-server 90000ms ❌ → openrouter 900ms ✅');
        expect(text).toContain('❌ llm\\-server: llm\\-server request timed out after 90000ms');
        expect(text).toContain('🗄️ add\\_reminders: 300ms');
    });

    it('marks command fallback entries with ❌', () => {
        const text = formatTrickyDadReport({
            command: 'привет',
            source: 'Tricky Dad Telegram chat',
            durationSeconds: '1.00',
            result: buildResult({
                isCommandFallback: true,
                error: '❌ LLM: Это приветствие',
            }),
        });

        expect(text).toContain('❌ **Хлеб**');
        expect(text).toContain('📍 Куда: ❌ command fallback → 🛒 add\\_shopping\\_items');
        expect(text).toContain('❌ LLM: Это приветствие');
    });
});

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createTelegramRichMessage).mockResolvedValue(1);
});

describe('sendTrickyDadReport', () => {
    const params = {
        command: 'Позвонить в банк',
        source: 'Tricky Dad Telegram chat' as const,
        durationSeconds: '1.00',
        result: buildResult({
            actionResults: [
                {
                    action: REMINDERS,
                    output: [],
                    durationMs: 2,
                    error: null,
                },
            ],
        }),
        replyToMessageId: 15,
    };

    it('tries every destination even when one Telegram chat fails', async () => {
        vi.mocked(createTelegramRichMessage).mockImplementation(({ chatId }) => {
            return chatId === 'tasks-chat'
                ? Promise.reject(new Error('chat blocked'))
                : Promise.resolve(1);
        });

        const sendTrickyDadReportResult = sendTrickyDadReport(params);

        await expect(sendTrickyDadReportResult).rejects.toThrow('one or more chats');
        const mappedItems = vi.mocked(createTelegramRichMessage).mock.calls.map(([{ chatId }]) => {
            return chatId;
        });

        expect(mappedItems).toEqual([
            'tasks-chat',
            'tricky-dad-chat',
        ]);
        expect(vi.mocked(createTelegramRichMessage).mock.calls[1]?.[0].replyToMessageId).toBe(15);
    });

    it('passes long reports to the shared rich-message sender without truncation', async () => {
        const longEntry = `&<${'🎬'.repeat(17000)}`;
        const result = buildResult({
            actionResults: [
                {
                    action: buildAction('add_shopping_items', '🛒', 'tricky-dad-chat', [longEntry]),
                    output: [],
                    durationMs: 2,
                    error: null,
                },
            ],
        });
        const args = {
            ...params,
            result,
        };

        await sendTrickyDadReport(args);

        const markdown = vi.mocked(createTelegramRichMessage).mock.calls[0]?.[0].markdown;

        const formattedTrickyDadReport = formatTrickyDadReport(args);

        expect(markdown).toBe(formattedTrickyDadReport);
        const repeatResult = '🎬'.repeat(17000);

        expect(markdown).toContain(repeatResult);
    });

    it('passes complete generic errors to the shared sender', async () => {
        await sendTrickyDadErrorReport({
            command: 'A'.repeat(9000),
            err: new Error('failure'),
        });

        const markdown = vi.mocked(createTelegramRichMessage).mock.calls[0]?.[0].markdown;

        const repeatResult = 'A'.repeat(9000);

        expect(markdown).toContain(repeatResult);
    });
});
