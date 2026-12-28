import { invalidArguments } from 'senaev-utils/src/commands/CommandError';
import {
    optionalEnum, optionalInteger, optionalObject, optionalString, optionalStringArray, readToolArguments, requiredNonEmptyString, requiredString, type ToolArguments,
} from 'senaev-utils/src/toolServer/toolArguments';
import { getToolArgumentKeys, type ToolDefinition } from 'senaev-utils/src/toolServer/toolDefinition';
import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import {
    type DateString, isDateString,
} from 'senaev-utils/src/types/Time/DateString/DateString';
import { isTimeOfDayString } from 'senaev-utils/src/types/Time/TimeOfDayString/TimeOfDayString';
import { WEEKDAYS } from 'senaev-utils/src/types/Time/Weekday/Weekday';
import { parseDateInTimeZone } from 'senaev-utils/src/utils/Date/parseDateInTimeZone/parseDateInTimeZone';
import { getObjectKeys } from 'senaev-utils/src/utils/Object/getObjectKeys/getObjectKeys';
import { getObjectValues } from 'senaev-utils/src/utils/Object/getObjectValues';

import type {
    FamilyCalendarEventChanges, FamilyCalendarEventTarget, NewFamilyCalendarEvent,
} from './changeFamilyCalendarEvents';
import {
    type EventRepeat, REPEAT_PERIODS, toRecurrenceRule,
} from './eventRepeat';
import type { FamilyCalendarEventTime } from './listFamilyCalendarEvents';

const MAX_TITLE_LENGTH = 500;
const MAX_LOCATION_LENGTH = 500;
const MAX_DESCRIPTION_LENGTH = 8000;
const MAX_INTERVAL = 100;

const EVENT_SCOPES: FamilyCalendarEventTarget['scope'][] = [
    'occurrence',
    'series',
];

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

const TARGET_PROPERTIES = {
    id: {
        type: 'string',
        description: 'The id of the event from the list of events.',
    },
    scope: {
        type: 'string',
        enum: EVENT_SCOPES,
        description: [
            '"occurrence": this event only, which is also the one for an event that does not repeat.',
            '"series": all the occurrences of a repeating event, also the past ones. The id is then of any occurrence, or the seriesId.',
            'Default: "occurrence".',
        ].join(' '),
    },
};

const DESTRUCTIVE_ANNOTATIONS = {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
};

export const UPDATE_EVENT_DEFINITION: ToolDefinition = {
    title: 'Change a family calendar event',
    description: [
        'Changes an event of the shared family calendar for the whole family. Send only the fields to change.',
        'A series cannot get a new time: delete it and create a new one, if the user agrees.',
        'A change of a series can overwrite or remove the occurrences that were changed separately.',
        'Before it, list the events of the series, and if there are such occurrences, tell the user which ones and ask.',
        'A title, location or description that is sent for the series replaces their own one.',
        'A new "repeat" removes the ones whose original day, which is in their id, is not in the new rule, also when they were moved to another day.',
        'Returns the changed event.',
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...TARGET_PROPERTIES,
            title: {
                type: 'string',
                minLength: 1,
                maxLength: MAX_TITLE_LENGTH,
            },
            time: TIME_SCHEMA,
            location: {
                type: 'string',
                maxLength: MAX_LOCATION_LENGTH,
                description: 'An empty string removes it.',
            },
            description: {
                type: 'string',
                maxLength: MAX_DESCRIPTION_LENGTH,
                description: 'Replaces the whole description. An empty string removes it.',
            },
            repeat: {
                ...REPEAT_SCHEMA,
                description: [
                    'Replaces the whole rule of a series, for example to end it on another day. Needs "scope": "series".',
                    'For an event that does not repeat, it makes the event repeat. One occurrence of a series cannot have its own rule.',
                ].join(' '),
            },
        },
        required: ['id'],
        additionalProperties: false,
    },
    annotations: DESTRUCTIVE_ANNOTATIONS,
};

export const DELETE_EVENT_DEFINITION: ToolDefinition = {
    title: 'Delete a family calendar event',
    description: [
        'Deletes an event of the shared family calendar for the whole family.',
        'Returns the event as it was, so that it can be created again.',
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: TARGET_PROPERTIES,
        required: ['id'],
        additionalProperties: false,
    },
    annotations: DESTRUCTIVE_ANNOTATIONS,
};

export function requiredDay(args: ToolArguments, key: string): DateString {
    const value = requiredString(args, key);

    if (!isDateString(value)) {
        throw invalidArguments(`"${key}" must be a real day in YYYY-MM-DD format`);
    }

    return value;
}

/** With the seconds, because Google requires them. */
function requiredLocalTime({
    args, key, timeZone,
}: { args: ToolArguments; key: string; timeZone: string }): string {
    const value = requiredString(args, key);
    const [
        day,
        timeOfDay = '',
        ...rest
    ] = value.split('T');

    if (!isDateString(day) || !isTimeOfDayString(timeOfDay) || rest.length > 0) {
        throw invalidArguments(`"${key}" must be a real local time in YYYY-MM-DDTHH:mm format, without a time zone`);
    }

    const localTime = `${value}:00`;

    // Google would move such a time, and the event could get no length.
    if (parseDateInTimeZone(localTime, timeZone) === null) {
        throw invalidArguments(`"${key}" does not exist in the time zone ${timeZone}: the clocks skip this time on that day`);
    }

    return localTime;
}

function readTime(input: ToolArguments, timeZone: string): FamilyCalendarEventTime {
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
        const start = requiredLocalTime({
            args,
            key: 'start',
            timeZone,
        });
        const end = requiredLocalTime({
            args,
            key: 'end',
            timeZone,
        });

        if (end <= start) {
            throw invalidArguments('"end" must be after "start"');
        }

        return {
            type,
            start,
            end,
            timeZone,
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

function readRepeat(input: ToolArguments): EventRepeat {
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

    const until = args.until === undefined || args.until === null ? null : requiredDay(args, 'until');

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

/** The times in the arguments are local in `timeZone`, the time zone of the calendar. */
export function parseCreateEventArguments(input: unknown, timeZone: string): NewFamilyCalendarEvent {
    const allowedKeys = getToolArgumentKeys(CREATE_EVENT_DEFINITION);
    const args = readToolArguments(input, allowedKeys);
    const title = requiredNonEmptyString(args, 'title', MAX_TITLE_LENGTH);
    const timeInput = optionalObject(args, 'time');

    if (timeInput === undefined) {
        throw invalidArguments('"time" is required');
    }

    const time = readTime(timeInput, timeZone);
    const repeatInput = optionalObject(args, 'repeat');
    const repeat = repeatInput === undefined ? null : readRepeat(repeatInput);

    return {
        title,
        time,
        location: optionalString(args, 'location', MAX_LOCATION_LENGTH) || null,
        description: optionalString(args, 'description', MAX_DESCRIPTION_LENGTH) || null,
        recurrence: repeat === null ? [] : [toRecurrenceRule(repeat, time)],
    };
}

function readTarget(args: ToolArguments): FamilyCalendarEventTarget {
    return {
        id: requiredNonEmptyString(args, 'id'),
        scope: optionalEnum(args, 'scope', EVENT_SCOPES) ?? 'occurrence',
    };
}

/**
 * The times in the arguments are local in `timeZone`, the time zone of the calendar. `repeat` is not in
 * `changes`, because its rule depends on the time of the event in the calendar.
 */
export function parseUpdateEventArguments(
    input: unknown,
    timeZone: string
): { target: FamilyCalendarEventTarget; changes: FamilyCalendarEventChanges; repeat: EventRepeat | null } {
    const allowedKeys = getToolArgumentKeys(UPDATE_EVENT_DEFINITION);
    const args = readToolArguments(input, allowedKeys);
    const target = readTarget(args);
    const timeInput = optionalObject(args, 'time');
    const changes = {
        title: optionalString(args, 'title', MAX_TITLE_LENGTH) ?? null,
        time: timeInput === undefined ? null : readTime(timeInput, timeZone),
        location: optionalString(args, 'location', MAX_LOCATION_LENGTH) ?? null,
        description: optionalString(args, 'description', MAX_DESCRIPTION_LENGTH) ?? null,
        recurrence: null,
    };
    const repeatInput = optionalObject(args, 'repeat');
    const repeat = repeatInput === undefined ? null : readRepeat(repeatInput);

    if (changes.title === '') {
        throw invalidArguments('"title" must not be empty');
    }

    if (repeat === null && getObjectValues(changes).every((change) => change === null)) {
        throw invalidArguments('Nothing to change: send at least one of title, time, location, description, repeat');
    }

    return {
        target,
        changes,
        repeat,
    };
}

export function parseDeleteEventArguments(input: unknown): FamilyCalendarEventTarget {
    const allowedKeys = getToolArgumentKeys(DELETE_EVENT_DEFINITION);
    const args = readToolArguments(input, allowedKeys);

    return readTarget(args);
}
