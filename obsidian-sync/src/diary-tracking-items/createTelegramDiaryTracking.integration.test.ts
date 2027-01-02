import { readFile } from 'node:fs/promises';

import { dailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { pollTelegramMessages } from 'senaev-utils/src/utils/TelegramApi/pollTelegramMessages';
import type { TelegramCallbackQuery } from 'senaev-utils/src/utils/TelegramApi/types';
import {
    afterEach, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';
import { dailyNoteWith } from '../vault-tools/diaryTracking/diaryTracking.test-util';

import { createTelegramDiaryTracking } from './createTelegramDiaryTracking';

vi.mock('senaev-utils/src/utils/TelegramApi/pollTelegramMessages');

const DATE = '2026-12-13';
const LEGACY_DATE = '2026-12-12';
let vault: TestVault | undefined;
let stop: (() => void) | undefined;

function press({
    chat, user, message,
}: { chat: number; user: number; message: number }): TelegramCallbackQuery {
    return {
        id: 'button',
        data: `diary-tracking-item:${DATE}:s:mood:6`,
        from: {
            id: user,
            is_bot: false,
            first_name: 'Test',
            username: 'test',
        },
        message: {
            date: 0,
            message_id: message,
            chat: {
                id: chat,
                type: 'supergroup',
            },
        },
    };
}

afterEach(async () => {
    stop?.();
    stop = undefined;
    await vault?.remove();
    vault = undefined;
    vi.resetAllMocks();
    vi.unstubAllGlobals();
});

it('sends two reminders for the same note and accepts scores only from the bound user and group', async () => {
    const testVault = await createTestVault({
        '_people/@senaev.md': dailyNoteWith('diary_tracking-telegram_chat_id: -101\ndiary_tracking-telegram_user_id: 11\n'),
        '_people/@wife.md': dailyNoteWith('diary_tracking-telegram_chat_id: -202\ndiary_tracking-telegram_user_id: 22\n'),
        'habits/Mood.md': dailyNoteWith('diary_score: mood\ndiary_tracking-people: [senaev, wife]\n'),
        [dailyNotePath(LEGACY_DATE)]: dailyNoteWith('diary_score-senaev-mood:\ndiary_score-wife-mood:\ntelegram_diary_tracking_items_message-senaev: 71\n'),
    });

    vault = testVault;
    const requests: { method: string; chatId: string | null }[] = [];

    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
        const methodIndex = url.lastIndexOf('/') + 1;
        const method = url.slice(methodIndex);
        const value = init?.body instanceof FormData ? init.body.get('chat_id') : null;
        const chatId = isString(value) ? value : null;
        const result = method === 'sendRichMessage' ? { message_id: chatId === '-101' ? 77 : 78 } : true;

        requests.push({
            method,
            chatId,
        });

        const response = Response.json({
            ok: true,
            result,
        });

        return Promise.resolve(response);
    });
    const tracking = createTelegramDiaryTracking({
        store: testVault.store,
        token: 'test-bot-token',
    });

    stop = tracking.start();
    const callback = vi.mocked(pollTelegramMessages).mock.lastCall?.[0].onCallbackQuery;

    expect(callback).toBeDefined();
    if (callback === undefined) {
        throw new Error('Diary tracking has no Telegram callback handler');
    }

    const [
        first,
        retry,
    ] = await Promise.all([
        tracking.send(DATE),
        tracking.send(DATE),
    ]);

    expect(first).toEqual([
        'sent',
        'sent',
    ]);
    expect(retry).toEqual([
        'already_sent',
        'already_sent',
    ]);
    const chats = requests.filter(({ method }) => method === 'sendRichMessage').map(({ chatId }) => chatId).sort();
    const dayPath = dailyNotePath(DATE);
    const day = testVault.path(dayPath);
    const before = await readFile(day, 'utf8');

    expect(chats).toEqual([
        '-101',
        '-202',
    ]);
    expect(before).toContain('telegram_diary_tracking_bot_message-senaev: 77');
    expect(before).toContain('telegram_diary_tracking_bot_message-wife: 78');

    const otherUser = press({
        chat: -202,
        user: 11,
        message: 78,
    });

    await callback(otherUser);
    const otherGroup = press({
        chat: -101,
        user: 22,
        message: 77,
    });

    await callback(otherGroup);
    const otherMessage = press({
        chat: -202,
        user: 22,
        message: 77,
    });

    await callback(otherMessage);
    const afterRejectedPresses = await readFile(day, 'utf8');

    expect(afterRejectedPresses).toBe(before);

    const allowedPress = press({
        chat: -202,
        user: 22,
        message: 78,
    });

    await callback(allowedPress);
    const after = await readFile(day, 'utf8');

    expect(after).toContain('diary_score-wife-mood: 6');
    expect(after).toContain('diary_score-senaev-mood:\n');

    requests.length = 0;
    const legacySend = await tracking.send(LEGACY_DATE);
    const legacyMethods = requests.map(({ method }) => method);
    const legacyPath = dailyNotePath(LEGACY_DATE);
    const legacyFile = testVault.path(legacyPath);
    const legacy = await readFile(legacyFile, 'utf8');

    expect(legacySend).toEqual([
        'sent',
        'sent',
    ]);
    expect(legacyMethods).toEqual([
        'sendRichMessage',
        'sendRichMessage',
    ]);
    expect(legacy).toContain('telegram_diary_tracking_items_message-senaev: 71');
});
