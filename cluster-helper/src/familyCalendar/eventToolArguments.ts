import { invalidArguments } from 'senaev-utils/src/commands/CommandError';
import {
    optionalEnum, optionalInteger, optionalObject, optionalString, optionalStringArray, readToolArguments, requiredNonEmptyString, requiredString, type ToolArguments,
} from 'senaev-utils/src/toolServer/toolArguments';
import { getToolArgumentKeys, type ToolDefinition } from 'senaev-utils/src/toolServer/toolDefinition';
import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import {
    type DateString, dateStringToUtcDate, isDateString,
} from 'senaev-utils/src/types/Time/DateString/DateString';
import { isTimeOfDayString } from 'senaev-utils/src/types/Time/TimeOfDayString/TimeOfDayString';
import { getObjectKeys } from 'senaev-utils/src/utils/Object/getObjectKeys/getObjectKeys';

import {
    type EventRepeat, REPEAT_PERIODS, WEEKDAYS,
} from './eventRepeat';

const MAX_TITLE_LENGTH = 500;
const MAX_LOCATION_LENGTH = 500;
const MAX_DESCRIPTION_LENGTH = 8000;
const MAX_INTERVAL = 100;

/** Without a time zone: the times are local in the time zone of the calendar. */
export type LocalEventTime =
    | { type: 'timed'; start: string; end: string }
    | { type: 'allDay'; firstDay: DateString; lastDay: DateString };

export type CreateEventArguments = {
    title: string;
    time: LocalEventTime;
    location: string | null;
    description: string | null;
    repeat: EventRepeat | null;
};

const TIME_SCHEMA = {
    type: 'object',
    description: 'Either { type: "timed", start, end } or { type: "allDay", firstDay, lastDay }. Times are local in the time zone of the calendar.',
    properties: {
        type: {
            type: 'string',
            enum: [
                'timed',
                'allDay',
            ],
        },
        start: {
            type: 'string',
            description: 'For "timed": YYYY-MM-DDTHH:mm, without a time zone.',
        },
        end: {
            type: 'string',
            description: 'For "timed": YYYY-MM-DDTHH:mm, after the start.',
        },
        firstDay: {
            type: 'string',
            description: 'For "allDay": YYYY-MM-DD.',
        },
        lastDay: {
            type: 'string',
            description: 'For "allDay": YYYY-MM-DD, included. The same as firstDay for one day.',
        },
    },
    required: ['type'],
    additionalProperties: false,
};

const REPEAT_SCHEMA = {
    type: 'object',
    description: 'Only for a repeating event. The time is then the time of the first occurrence.',
    properties: {
        every: {
            type: 'string',
            enum: REPEAT_PERIODS,
            description: 'A month or a year without the day of the first occurrence, such as the 31st, is skipped.',
        },
        interval: {
            type: 'integer',
            minimum: 1,
            maximum: MAX_INTERVAL,
            description: '2 with "week" is every second week. Default: 1.',
        },
        weekdays: {
            type: 'array',
            items: {
                type: 'string',
                enum: WEEKDAYS,
            },
            description: 'Only with "week". Must include the weekday of the first occurrence, which is the default.',
        },
        until: {
            type: 'string',
            description: 'The last day, included, YYYY-MM-DD. Without it the event repeats forever.',
        },
    },
    required: ['every'],
    additionalProperties: false,
};

export const CREATE_EVENT_DEFINITION: ToolDefinition = {
    title: 'Create a family calendar event',
    description: [
        'Creates an event in the shared family calendar, where the whole family sees it.',
        'With "repeat" it creates a repeating event.',
        'Returns the new event. Do not repeat a call that may have worked: it would create a second event.',
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            title: {
                type: 'string',
                maxLength: MAX_TITLE_LENGTH,
            },
            time: TIME_SCHEMA,
            location: {
                type: 'string',
                maxLength: MAX_LOCATION_LENGTH,
            },
            description: {
                type: 'string',
                maxLength: MAX_DESCRIPTION_LENGTH,
            },
            repeat: REPEAT_SCHEMA,
        },
        required: [
            'title',
            'time',
        ],
        additionalProperties: false,
    },
    annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
    },
};

export function requiredDay(args: ToolArguments, key: string): DateString {
    const value = requiredString(args, key);

    if (!isDateString(value)) {
        throw invalidArguments(`"${key}" must be a real day in YYYY-MM-DD format`);
    }

    return value;
}

function requiredLocalTime(args: ToolArguments, key: string): string {
    const value = requiredString(args, key);
    const [
        day,
        timeOfDay = '',
        ...rest
    ] = value.split('T');

    if (!isDateString(day) || !isTimeOfDayString(timeOfDay) || rest.length > 0) {
        throw invalidArguments(`"${key}" must be a real local time in YYYY-MM-DDTHH:mm format, without a time zone`);
    }

    return value;
}

function readTime(input: ToolArguments): LocalEventTime {
    const type = optionalEnum(input, 'type', [
        'timed',
        'allDay',
    ]);

    if (type === undefined) {
        throw invalidArguments('"type" is required in "time"');
    }

    if (type === 'timed') {
        const args = readToolArguments(input, [
            'type',
            'start',
            'end',
        ]);
        const start = requiredLocalTime(args, 'start');
        const end = requiredLocalTime(args, 'end');

        if (end <= start) {
            throw invalidArguments('"end" must be after "start"');
        }

        return {
            type,
            start,
            end,
        };
    }

    const args = readToolArguments(input, [
        'type',
        'firstDay',
        'lastDay',
    ]);
    const firstDay = requiredDay(args, 'firstDay');
    const lastDay = requiredDay(args, 'lastDay');

    if (lastDay < firstDay) {
        throw invalidArguments('"lastDay" must not be before "firstDay"');
    }

    return {
        type,
        firstDay,
        lastDay,
    };
}

function readRepeat(input: ToolArguments, firstDay: DateString): EventRepeat {
    const allowedKeys = getObjectKeys(REPEAT_SCHEMA.properties);
    const args = readToolArguments(input, allowedKeys);
    const every = optionalEnum(args, 'every', REPEAT_PERIODS);

    if (every === undefined) {
        throw invalidArguments('"every" is required in "repeat"');
    }

    const weekdayNames = optionalStringArray(args, 'weekdays', { maxItems: WEEKDAYS.length }) ?? [];
    const unknownWeekday = weekdayNames.find((name) => !WEEKDAYS.some((weekday) => weekday === name));

    if (unknownWeekday !== undefined) {
        throw invalidArguments(`"weekdays" must have only: ${WEEKDAYS.join(', ')}`);
    }

    const weekdays = WEEKDAYS.filter((weekday) => weekdayNames.includes(weekday));

    if (weekdays.length > 0 && every !== 'week') {
        throw invalidArguments('"weekdays" is only for "every": "week"');
    }

    const firstWeekday = WEEKDAYS[dateStringToUtcDate(firstDay).getUTCDay()];

    if (weekdays.length > 0 && !weekdays.some((weekday) => weekday === firstWeekday)) {
        throw invalidArguments(`The first occurrence is on ${firstWeekday}, which is not in "weekdays"`);
    }

    const until = args.until === undefined || args.until === null ? null : requiredDay(args, 'until');

    if (until !== null && until < firstDay) {
        throw invalidArguments('"until" must not be before the first occurrence');
    }

    return {
        every,
        interval: (optionalInteger(args, 'interval', {
            min: 1,
            max: MAX_INTERVAL,
        }) ?? 1) as PositiveInteger,
        weekdays,
        until,
    };
}

export function parseCreateEventArguments(input: unknown): CreateEventArguments {
    const allowedKeys = getToolArgumentKeys(CREATE_EVENT_DEFINITION);
    const args = readToolArguments(input, allowedKeys);
    const title = requiredNonEmptyString(args, 'title', MAX_TITLE_LENGTH);
    const timeInput = optionalObject(args, 'time');

    if (timeInput === undefined) {
        throw invalidArguments('"time" is required');
    }

    const time = readTime(timeInput);
    const firstDay = time.type === 'allDay' ? time.firstDay : time.start.slice(0, 'YYYY-MM-DD'.length);
    const repeatInput = optionalObject(args, 'repeat');

    return {
        title,
        time,
        location: optionalString(args, 'location', MAX_LOCATION_LENGTH) || null,
        description: optionalString(args, 'description', MAX_DESCRIPTION_LENGTH) || null,
        repeat: repeatInput === undefined ? null : readRepeat(repeatInput, firstDay),
    };
}
