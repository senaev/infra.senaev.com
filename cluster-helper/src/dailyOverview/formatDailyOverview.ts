import { formatMonthsAge } from 'senaev-utils/src/obsidianMilestones/monthMilestones';
import { isNumber } from 'senaev-utils/src/types/Number/Number';
import { escapeTelegramMarkdown } from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';

import type { Milestone, MilestonesOverview } from '../obsidianSyncApi';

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

function formatSection(title: string, milestones: Milestone[], emoji?: string): string | null {
    if (milestones.length === 0) {
        return null;
    }

    return [
        `### ${title}`,
        ...milestones.map((milestone) => `- ${formatMilestone({
            ...milestone,
            emoji: emoji ?? milestone.emoji,
        })}`),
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

function formatCookingSection(): string {
    return [
        '### Что приготовить',
        '🍳 [mastereat.ru](https://mastereat.ru/)',
    ].join('\n');
}

export function formatDailyOverview({ today, tomorrow }: MilestonesOverview): string {
    const sections = [
        formatSection('Сегодня', today.milestones),
        formatSection('Завтра', tomorrow.milestones, TOMORROW_EMOJI),
    ].filter((section) => section !== null);

    return [
        formatHeader(today.date),
        ...(sections.length === 0 ? ['Сегодня и завтра событий нет 🤷‍♂️'] : sections),
        formatCookingSection(),
        'Хорошего дня, ваш Умный Папа ❤️',
    ].join('\n\n');
}
