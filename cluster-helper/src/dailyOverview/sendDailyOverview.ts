import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { createTelegramRichMessage } from 'senaev-utils/src/utils/TelegramApi/createTelegramRichMessage';

import { TG_TOKEN_SENAEV_COM_BOT, TRICKY_DAD_CHAT_ID } from '../env';
import type { GoogleCalendarApi } from '../familyCalendar/googleCalendarApi';
import { listFamilyCalendarEventsOfDays } from '../familyCalendar/listFamilyCalendarEventsOfDays';
import { logger } from '../logger';
import type { ObsidianSyncApi } from '../obsidianSyncApi';

import { type FamilyEventsOverview, formatDailyOverview } from './formatDailyOverview';

/** `null` when Google fails: the rest of the overview is still worth sending. */
async function getFamilyEvents(
    familyCalendarApi: Pick<GoogleCalendarApi, 'listEvents'>,
    days: { today: DateString; tomorrow: DateString }
): Promise<FamilyEventsOverview | null> {
    const listDay = (day: DateString) => listFamilyCalendarEventsOfDays(familyCalendarApi, {
        from: day,
        to: day,
        query: null,
    });

    try {
        const [
            today,
            tomorrow,
        ] = await Promise.all([
            listDay(days.today),
            listDay(days.tomorrow),
        ]);

        return {
            today,
            tomorrow,
        };
    } catch (error) {
        // Only the message: an error of the Google client also holds the request with its credentials.
        logger.error({ error: stringifyUnknownError(error) }, '❌ Failed to get the family calendar events for the daily overview');

        return null;
    }
}

/**
 * Posts the milestones and the family calendar events of `date` (default: today) and of the next day
 * to the Tricky Dad chat.
 */
export async function sendDailyOverview({
    obsidianSyncApi, familyCalendarApi, date,
}: {
    obsidianSyncApi: Pick<ObsidianSyncApi, 'getMilestones'>;
    familyCalendarApi: Pick<GoogleCalendarApi, 'listEvents'>;
    date: DateString | undefined;
}): Promise<{ messageId: number }> {
    const milestones = await obsidianSyncApi.getMilestones(date);
    const familyEvents = await getFamilyEvents(familyCalendarApi, {
        today: milestones.today.date,
        tomorrow: milestones.tomorrow.date,
    });

    // A rich message, so that headings and lists render as real blocks.
    const messageId = await createTelegramRichMessage({
        token: TG_TOKEN_SENAEV_COM_BOT,
        chatId: TRICKY_DAD_CHAT_ID,
        markdown: formatDailyOverview(milestones, familyEvents),
        media: [],
        onRateLimited: (info) => {
            logger.warn(info, '⚠️ Daily overview rate-limited by Telegram');
        },
    });

    return { messageId };
}
