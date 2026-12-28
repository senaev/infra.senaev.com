import { formatMonthsAge } from 'senaev-utils/src/obsidianMilestones/monthMilestones';
import { isNumber } from 'senaev-utils/src/types/Number/Number';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { escapeTelegramMarkdown } from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';

import type { FamilyCalendarEvent, FamilyCalendarEventTime } from '../familyCalendar/listFamilyCalendarEvents';
import type {
    DayMilestones, Milestone, MilestonesOverview,
} from '../obsidianSyncApi';

/** Same wording as the templates in the Obsidian plugin's `milestones.json`. */
const TYPE_LABELS: Record<string, string> = {
    birthday: 'birthday',
    holiday: '',
    death: 'death anniversary',
};

function markdownHighlight(text: string): string {
    return `==${escapeTelegramMarkdown(text)}==`;
}

/** Telegram links every `@username`; a word joiner after the `@` keeps it plain text. */
const WORD_JOINER = '\u2060';

function preventMentionLinks(text: string): string {
    return text.replaceAll('@', `@${WORD_JOINER}`);
}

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
        markdownHighlight(preventMentionLinksResult),
        formatAliases(aliases),
        label === '' ? null : label,
        formatAge(milestone),
        emoji,
    ].filter((part) => part !== null).join(' ');
}

const TOMORROW_EMOJI = '🔜';

const FAMILY_EVENT_EMOJI = '📅';

/** The part of the event on `day`, or `null` when it takes the whole day. */
function formatEventTime(time: FamilyCalendarEventTime, day: DateString): string | null {
    if (time.type === 'allDay') {
        return null;
    }

    // Both are local, `YYYY-MM-DDTHH:mm`.
    const startTime = time.start.slice('YYYY-MM-DDT'.length);
    const endTime = time.end.slice('YYYY-MM-DDT'.length);
    const startsBefore = time.start.slice(0, day.length) < day;
    const endsAfter = time.end.slice(0, day.length) > day;

    if (startsBefore && endsAfter) {
        return null;
    }

    if (startsBefore) {
        return `до ${endTime}`;
    }

    if (endsAfter) {
        return `с ${startTime}`;
    }

    return startTime === endTime ? startTime : `${startTime}–${endTime}`;
}

function formatFamilyEvent({ title, time }: FamilyCalendarEvent, day: DateString): string {
    const titleWithoutMentions = preventMentionLinks(title.trim() || 'Без названия');

    return [
        formatEventTime(time, day),
        markdownHighlight(titleWithoutMentions),
    ].filter((part) => part !== null).join(' ');
}

function formatSection({
    title, day, familyEvents, emoji,
}: {
    title: string;
    day: DayMilestones;
    familyEvents: FamilyCalendarEvent[];
    /** Replaces the emoji of every row. */
    emoji: string | null;
}): string | null {
    const rows = [
        ...day.milestones.map((milestone) => formatMilestone({
            ...milestone,
            emoji: emoji ?? milestone.emoji,
        })),
        ...familyEvents.map((event) => `${formatFamilyEvent(event, day.date)} ${emoji ?? FAMILY_EVENT_EMOJI}`),
    ];

    if (rows.length === 0) {
        return null;
    }

    return [
        `### ${title}`,
        ...rows.map((row) => `- ${row}`),
    ].join('\n');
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

export function formatDailyOverview(
    { today, tomorrow }: MilestonesOverview,
    /** `null` when the family calendar did not answer. */
    familyEvents: FamilyEventsOverview | null
): string {
    const sections = [
        formatSection({
            title: 'Сегодня',
            day: today,
            familyEvents: familyEvents?.today ?? [],
            emoji: null,
        }),
        formatSection({
            title: 'Завтра',
            day: tomorrow,
            familyEvents: familyEvents?.tomorrow ?? [],
            emoji: TOMORROW_EMOJI,
        }),
        familyEvents === null ? 'Не удалось загрузить семейный календарь 😔' : null,
    ].filter((section) => section !== null);

    return [
        formatHeader(today.date),
        ...(sections.length === 0 ? ['Сегодня и завтра событий нет 🤷‍♂️'] : sections),
        'Хорошего дня, ваш Умный Папа ❤️',
    ].join('\n\n');
}
