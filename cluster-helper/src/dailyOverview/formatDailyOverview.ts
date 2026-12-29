import { formatMonthsAge } from 'senaev-utils/src/obsidianMilestones/monthMilestones';
import { isNumber } from 'senaev-utils/src/types/Number/Number';
import {
    escapeTelegramMarkdown, TELEGRAM_LINE_BREAK, TELEGRAM_RICH_MESSAGE_MAX_LENGTH, telegramBold,
} from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';

import type { FamilyCalendarEvent } from '../familyCalendar/listFamilyCalendarEvents';
import type {
    DayMilestones, Milestone, MilestonesOverview,
} from '../obsidianSyncApi';

import { formatFamilyEvent, isWholeDayEvent } from './formatFamilyEvent';
import { preventMentionLinks } from './preventMentionLinks';

/** Same wording as the templates in the Obsidian plugin's `milestones.json`. */
const TYPE_LABELS: Record<string, string> = {
    birthday: 'birthday',
    holiday: '',
    death: 'death anniversary',
};

function formatAge({ age, ageMonths }: Pick<Milestone, 'age' | 'ageMonths'>): string | null {
    if (age !== null) {
        return `(${age})`;
    }

    // `undefined` too: an obsidian-sync deployed before `ageMonths` does not send it.
    return isNumber(ageMonths) ? `(${formatMonthsAge(ageMonths)})` : null;
}

function formatAliases(aliases: string[]): string | null {
    if (aliases.length === 0) {
        return null;
    }

    const escapedAliases = aliases.map((alias) => {
        const aliasWithoutMentions = preventMentionLinks(alias);

        return escapeTelegramMarkdown(aliasWithoutMentions);
    });

    return `(${escapedAliases.join(', ')})`;
}

function formatMilestone(milestone: Milestone): string {
    const {
        fileName, aliases, type, emoji,
    } = milestone;
    const label = TYPE_LABELS[type] ?? type;

    const preventMentionLinksResult = preventMentionLinks(fileName);

    return [
        emoji,
        telegramBold(preventMentionLinksResult),
        formatAliases(aliases),
        label === '' ? null : label,
        formatAge(milestone),
    ].filter((part) => part !== null).join(' ');
}

function formatSection({
    title, day, familyEvents,
}: {
    title: string;
    day: DayMilestones;
    familyEvents: FamilyCalendarEvent[];
}): string | null {
    const milestones = day.milestones.map(formatMilestone).join(TELEGRAM_LINE_BREAK);
    const wholeDayEvents = familyEvents.filter((event) => isWholeDayEvent(event, day.date));
    const otherEvents = familyEvents.filter((event) => !isWholeDayEvent(event, day.date));
    const blocks = [
        ...milestones === '' ? [] : [milestones],
        ...[
            ...wholeDayEvents,
            ...otherEvents,
        ].map((event) => formatFamilyEvent(event, day.date)),
    ];

    if (blocks.length === 0) {
        return null;
    }

    return [
        `### ${title}`,
        ...blocks,
    ].join('\n\n');
}

// Intl has no genitive weekday ("утро субботы"); indexed by `getUTCDay()`.
const GENITIVE_WEEKDAYS = [
    'воскресенья',
    'понедельника',
    'вторника',
    'среды',
    'четверга',
    'пятницы',
    'субботы',
] as const;

const RUSSIAN_DAY_AND_MONTH_FORMAT = new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    // The date carries no time zone of its own, so it is read and printed as UTC.
    timeZone: 'UTC',
});

/** `2025-11-29` → `субботы, 29 ноября` */
function formatGenitiveRussianDay(isoDate: string): string {
    const date = new Date(`${isoDate}T00:00:00Z`);

    return `${GENITIVE_WEEKDAYS[date.getUTCDay()]}, ${RUSSIAN_DAY_AND_MONTH_FORMAT.format(date)}`;
}

function formatHeader(isoDate: string): string {
    return `## 🔔 Доброе утро ${formatGenitiveRussianDay(isoDate)}`;
}

/** The events of the family calendar, with local times (`listFamilyCalendarEventsOfDays`). */
export type FamilyEventsOverview = {
    today: FamilyCalendarEvent[];
    tomorrow: FamilyCalendarEvent[];
};

function formatOverview({ today, tomorrow }: MilestonesOverview, familyEvents: FamilyEventsOverview | null): string {
    const sections = [
        formatSection({
            title: 'Сегодня',
            day: today,
            familyEvents: familyEvents?.today ?? [],
        }),
        formatSection({
            title: 'Завтра',
            day: tomorrow,
            familyEvents: familyEvents?.tomorrow ?? [],
        }),
        familyEvents === null ? 'Не удалось загрузить семейный календарь 😔' : null,
    ].filter((section) => section !== null);

    return [
        formatHeader(today.date),
        ...(sections.length === 0 ? ['Сегодня и завтра событий нет 🤷‍♂️'] : sections),
        'Хорошего дня, ваш Умный Папа ❤️',
    ].join('\n\n');
}

function withoutDescriptions(events: FamilyCalendarEvent[]): FamilyCalendarEvent[] {
    return events.map((event) => {
        return {
            ...event,
            description: null,
        };
    });
}

/** When the text is too long for one message, the events have no descriptions. */
export function formatDailyOverview(
    milestones: MilestonesOverview,
    /** `null` when the family calendar did not answer. */
    familyEvents: FamilyEventsOverview | null
): string {
    const text = formatOverview(milestones, familyEvents);

    if (familyEvents === null || text.length <= TELEGRAM_RICH_MESSAGE_MAX_LENGTH) {
        return text;
    }

    return formatOverview(milestones, {
        today: withoutDescriptions(familyEvents.today),
        tomorrow: withoutDescriptions(familyEvents.tomorrow),
    });
}
