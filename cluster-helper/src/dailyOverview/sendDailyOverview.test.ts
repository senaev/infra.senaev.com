import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';

import type { GoogleCalendarApi } from '../familyCalendar/googleCalendarApi';

import { sendDailyOverview } from './sendDailyOverview';

const { createTelegramRichMessage, logError } = vi.hoisted(() => {
    return {
        createTelegramRichMessage: vi.fn<(message: { markdown: string }) => Promise<number>>(),
        logError: vi.fn(),
    };
});

vi.mock('senaev-utils/src/utils/TelegramApi/createTelegramRichMessage', () => {
    return { createTelegramRichMessage };
});
vi.mock('../env', () => {
    return {
        TG_TOKEN_SENAEV_COM_BOT: 'bot-token',
        TRICKY_DAD_CHAT_ID: 'family-chat',
    };
});
vi.mock('../logger', () => {
    return { logger: { error: logError } };
});

const obsidianSyncApi = {
    getMilestones: () => Promise.resolve({
        today: {
            date: '2026-12-29',
            milestones: [],
        },
        tomorrow: {
            date: '2026-12-30',
            milestones: [],
        },
    }),
};
const listEvents = vi.fn<GoogleCalendarApi['listEvents']>();

beforeEach(() => {
    createTelegramRichMessage.mockReset().mockResolvedValue(7);
    logError.mockReset();
    listEvents.mockReset();
});

describe('sendDailyOverview', () => {
    it('puts each family calendar event under its own day', async () => {
        listEvents.mockResolvedValue({
            timeZone: 'Europe/Madrid',
            events: [
                {
                    id: 'today',
                    summary: 'Dentist',
                    start: { dateTime: '2026-12-29T10:50:00+01:00' },
                    end: { dateTime: '2026-12-29T11:30:00+01:00' },
                },
                {
                    id: 'tomorrow',
                    summary: 'Trip',
                    start: { date: '2026-12-30' },
                    end: { date: '2026-12-31' },
                },
            ],
        });

        const result = await sendDailyOverview({
            obsidianSyncApi,
            familyCalendarApi: { listEvents },
            date: undefined,
        });

        expect(result).toEqual({ messageId: 7 });

        const sections = [
            '### Сегодня',
            '- 10:50–11:30 ==Dentist== 📅',
            '',
            '### Завтра',
            '- ==Trip== 🔜',
        ].join('\n');

        expect(createTelegramRichMessage.mock.calls[0]?.[0].markdown).toContain(sections);
    });

    it('sends the overview without the events when Google fails, and logs only the error message', async () => {
        const error = Object.assign(new Error('Google is down'), { config: { headers: 'credentials' } });

        listEvents.mockRejectedValue(error);

        await sendDailyOverview({
            obsidianSyncApi,
            familyCalendarApi: { listEvents },
            date: undefined,
        });

        expect(createTelegramRichMessage.mock.calls[0]?.[0].markdown).toContain('Не удалось загрузить семейный календарь');

        const logged = JSON.stringify(logError.mock.calls);

        expect(logged).toContain('Google is down');
        expect(logged).not.toContain('credentials');
    });
});
