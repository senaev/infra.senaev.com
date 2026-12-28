import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import {
    optionalString, readToolArguments, requiredString, type ToolArguments,
} from 'senaev-utils/src/toolServer/toolArguments';
import {
    getToolArgumentKeys, READ_ONLY_ANNOTATIONS, type ToolDefinition,
} from 'senaev-utils/src/toolServer/toolDefinition';
import { MILLISECONDS_IN_DAY } from 'senaev-utils/src/types/Time/const';
import {
    type DateString, dateStringToUtcDate, isDateString,
} from 'senaev-utils/src/types/Time/DateString/DateString';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';

import type { ToolFamily, ToolReply } from '../chatGptMcp/toolFamilies';
import { logger } from '../logger';

import type { GoogleCalendarApi } from './googleCalendarApi';
import { type FamilyCalendarDaysQuery, listFamilyCalendarEventsOfDays } from './listFamilyCalendarEventsOfDays';

const MAX_DAYS = 366;
const MAX_QUERY_LENGTH = 200;

const LIST_EVENTS_DEFINITION: ToolDefinition = {
    title: 'List the family calendar events',
    description: [
        'Lists the events of the shared family calendar from one day to another, by start.',
        'Days and times are in the time zone of the calendar, which each timed event names.',
        'An event that only partly overlaps the days is also listed.',
        'A repeating event is listed once for each occurrence, and all of them have the same seriesId and an empty recurrence.',
        'The time of an event is "timed" with start and end, or "allDay" with firstDay and lastDay, both included.',
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            from: {
                type: 'string',
                description: 'The first day, YYYY-MM-DD.',
            },
            to: {
                type: 'string',
                description: `The last day, included, YYYY-MM-DD. At most ${MAX_DAYS} days in total.`,
            },
            query: {
                type: 'string',
                maxLength: MAX_QUERY_LENGTH,
                description: 'Only the events with this text, for example in the title, the place or the description.',
            },
        },
        required: [
            'from',
            'to',
        ],
        additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
};

function requiredDay(args: ToolArguments, key: string): DateString {
    const value = requiredString(args, key);

    if (!isDateString(value)) {
        throw invalidArguments(`"${key}" must be a real day in YYYY-MM-DD format`);
    }

    return value;
}

function parseListEventsArguments(input: unknown): FamilyCalendarDaysQuery {
    const allowedKeys = getToolArgumentKeys(LIST_EVENTS_DEFINITION);
    const args = readToolArguments(input, allowedKeys);
    const from = requiredDay(args, 'from');
    const to = requiredDay(args, 'to');
    const days = (dateStringToUtcDate(to).getTime() - dateStringToUtcDate(from).getTime()) / MILLISECONDS_IN_DAY + 1;

    if (days < 1) {
        throw invalidArguments('"to" must not be before "from"');
    }

    if (days > MAX_DAYS) {
        throw invalidArguments(`The range is ${days} days long, the limit is ${MAX_DAYS}`);
    }

    return {
        from,
        to,
        query: optionalString(args, 'query', MAX_QUERY_LENGTH) || null,
    };
}

function errorReply(code: string, message: string): ToolReply {
    return {
        isError: true,
        body: {
            status: 'error',
            code,
            message,
        },
    };
}

/** The family-calendar-* MCP tools: the events of the shared family calendar. */
export function createFamilyCalendarToolFamily({ api }: { api: Pick<GoogleCalendarApi, 'listEvents'> }): ToolFamily {
    return {
        prefix: 'family-calendar-',
        definitions: { list_events: LIST_EVENTS_DEFINITION },
        backendName: 'The family calendar',
        call: async (_toolName, input) => {
            try {
                const query = parseListEventsArguments(input);
                const events = await listFamilyCalendarEventsOfDays(api, query);

                return {
                    isError: false,
                    body: {
                        status: 'ok',
                        events,
                    },
                };
            } catch (error) {
                if (error instanceof CommandError) {
                    return errorReply(error.code, error.message);
                }

                // Only the message: an error of the Google client also holds the request with its credentials.
                logger.error({ error: stringifyUnknownError(error) }, '❌ Failed to list the family calendar events');

                return errorReply('google_unavailable', 'Google Calendar did not return the events. Try again later.');
            }
        },
    };
}
