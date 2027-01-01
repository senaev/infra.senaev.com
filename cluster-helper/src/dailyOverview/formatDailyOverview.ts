import { formatMonthsAge } from 'senaev-utils/src/obsidianMilestones/monthMilestones';
import { isNumber } from 'senaev-utils/src/types/Number/Number';
import { capitalize } from 'senaev-utils/src/utils/String/capitalize';
import {
    escapeTelegramMarkdown, TELEGRAM_LINE_BREAK, telegramBold,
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
    if (isNumber(ageMonths)) {
        return `(${formatMonthsAge(ageMonths)})`;
    }

    return null;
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

/** The dot shows where an item starts. It is plain text: a Markdown list would change the layout. */
function markItem(item: string): string {
    return `• ${item}`;
}

function formatSection({
    title, day, familyEvents,
}: {
    title: string;
    day: DayMilestones;
    familyEvents: FamilyCalendarEvent[];
}): string | null {
    const milestones = day.milestones.map(formatMilestone).map(markItem).join(TELEGRAM_LINE_BREAK);
    const wholeDayEvents = familyEvents.filter((event) => isWholeDayEvent(event, day.date));
    const otherEvents = familyEvents.filter((event) => !isWholeDayEvent(event, day.date));
    const blocks = [
        ...milestones === '' ? [] : [milestones],
        ...[
            ...wholeDayEvents,
            ...otherEvents,
        ].map((event) => formatFamilyEvent(event, day.date)).map(markItem),
    ];

    if (blocks.length === 0) {
        return null;
    }

    return [
        `### ${title}`,
        ...blocks,
    ].join('\n\n');
}

/** `суббота, 29 ноября` */
const RUSSIAN_DAY_FORMAT = new Intl.DateTimeFormat('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    // The date carries no time zone of its own, so it is read and printed as UTC.
    timeZone: 'UTC',
});

function formatHeader(isoDate: string): string {
    const date = new Date(`${isoDate}T00:00:00Z`);
    const day = RUSSIAN_DAY_FORMAT.format(date);

    return `## 🔔 ${capitalize(day)}`;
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
    ].join('\n\n');
}
