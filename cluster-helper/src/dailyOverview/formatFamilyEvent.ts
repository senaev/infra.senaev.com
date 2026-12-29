import { convert } from 'html-to-text';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import {
    escapeTelegramMarkdown, TELEGRAM_LINE_BREAK, telegramExpandableBlockquote, telegramLink,
} from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';

import type { FamilyCalendarEvent, FamilyCalendarEventTime } from '../familyCalendar/listFamilyCalendarEvents';

import { preventMentionLinks } from './preventMentionLinks';

/** A longer description is collapsed. */
const MAX_VISIBLE_DESCRIPTION_LENGTH = 200;
const MAX_VISIBLE_DESCRIPTION_LINES = 3;

/** Telegram refuses a message over 32768 characters. The title links to the whole description. */
const MAX_DESCRIPTION_LENGTH = 2000;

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

export function isWholeDayEvent({ time }: FamilyCalendarEvent, day: DateString): boolean {
    return formatEventTime(time, day) === null;
}

/** Text of one line, without links to `@usernames`. */
function toPlainLine(text: string): string {
    const line = text.replaceAll(/\s+/gu, ' ').trim();

    return preventMentionLinks(line);
}

function formatLocation(location: string): string {
    // An online meeting has its URL as the location.
    const url = /^https?:\/\/\S+$/u.test(location)
        ? location
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`;

    return `📍 ${telegramLink({
        text: location,
        url,
    })}`;
}

/** The website of Google Calendar saves a description as HTML, other clients as plain text. */
function descriptionToText(description: string): string {
    const text = convert(description, {
        wordwrap: false,
        preserveNewlines: true,
        selectors: [
            {
                selector: 'a',
                options: {
                    linkBrackets: false,
                    hideLinkHrefIfSameAsText: true,
                },
            },
            {
                selector: 'ul',
                options: { itemPrefix: '• ' },
            },
            {
                selector: 'img',
                format: 'skip',
            },
        ],
    });
    const lines = text.split('\n').map((line) => line.trim());

    return lines.join('\n').replaceAll(/\n{3,}/gu, '\n\n').trim();
}

function cutText(text: string): string {
    if (text.length <= MAX_DESCRIPTION_LENGTH) {
        return text;
    }

    const wholeWords = text.slice(0, MAX_DESCRIPTION_LENGTH).replace(/\s+\S*$/u, '');

    return `${wholeWords} …`;
}

type FormattedDescription = {
    visibleLines: string[];
    collapsedBlock: string | null;
};

function formatDescription(description: string): FormattedDescription {
    const plainText = descriptionToText(description);
    const text = preventMentionLinks(plainText);
    const lines = text.split('\n').filter((line) => line !== '');

    if (text.length <= MAX_VISIBLE_DESCRIPTION_LENGTH && lines.length <= MAX_VISIBLE_DESCRIPTION_LINES) {
        return {
            visibleLines: lines.map(escapeTelegramMarkdown),
            collapsedBlock: null,
        };
    }

    const collapsedLines = cutText(text).split('\n');

    return {
        visibleLines: [],
        collapsedBlock: telegramExpandableBlockquote('Подробнее', collapsedLines),
    };
}

/** The part of the event on `day`: the time and the title, then the place and the description, if any. */
export function formatFamilyEvent(event: FamilyCalendarEvent, day: DateString): string {
    const title = toPlainLine(event.title) || 'Без названия';
    const location = toPlainLine(event.location ?? '');
    const { visibleLines, collapsedBlock } = formatDescription(event.description ?? '');
    const time = formatEventTime(event.time, day) ?? 'Весь день:';
    const titleLink = telegramLink({
        text: `${time} ${title}`,
        url: event.url ?? '',
    });
    const lines = [
        `📅 **${titleLink}**`,
        ...location === '' ? [] : [formatLocation(location)],
        ...visibleLines,
    ];

    return [
        lines.join(TELEGRAM_LINE_BREAK),
        ...collapsedBlock === null ? [] : [collapsedBlock],
    ].join('\n\n');
}
