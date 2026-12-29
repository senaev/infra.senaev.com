import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import { optionalString, readToolArguments } from 'senaev-utils/src/toolServer/toolArguments';
import {
    getToolArgumentKeys, READ_ONLY_ANNOTATIONS, type ToolDefinition,
} from 'senaev-utils/src/toolServer/toolDefinition';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import { MILLISECONDS_IN_DAY } from 'senaev-utils/src/types/Time/const';
import { dateStringToUtcDate } from 'senaev-utils/src/types/Time/DateString/DateString';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { mapObjectValues } from 'senaev-utils/src/utils/Object/mapObjectValues/mapObjectValues';

import type { ToolFamily, ToolReply } from '../chatGptMcp/toolFamilies';
import { logger } from '../logger';

import {
    createFamilyCalendarEvent, deleteFamilyCalendarEvent, type FamilyCalendarEventChanges, type FamilyCalendarEventTarget, getFamilyCalendarEvent, updateFamilyCalendarEvent,
} from './changeFamilyCalendarEvents';
import { type EventRepeat, toRecurrenceRule } from './eventRepeat';
import {
    CREATE_EVENT_DEFINITION, DELETE_EVENT_DEFINITION, parseCreateEventArguments, parseDeleteEventArguments, parseUpdateEventArguments, requiredDay, UPDATE_EVENT_DEFINITION,
} from './eventToolArguments';
import type { GoogleCalendarApi } from './googleCalendarApi';
import {
    type FamilyCalendarDaysQuery, listFamilyCalendarEventsOfDays, withLocalTime,
} from './listFamilyCalendarEventsOfDays';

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

export type FamilyCalendarToolApi = Pick<GoogleCalendarApi, 'createEvent' | 'deleteEvent' | 'getEvent' | 'getTimeZone' | 'listEvents' | 'updateEvent'>;

async function addRepeat(
    api: FamilyCalendarToolApi,
    {
        target, changes, repeat,
    }: { target: FamilyCalendarEventTarget; changes: FamilyCalendarEventChanges; repeat: EventRepeat }
): Promise<FamilyCalendarEventChanges> {
    const event = await getFamilyCalendarEvent(api, target);
    const time = changes.time ?? event.time;
    // An imported event can also have other lines, such as the days that are left out (`EXDATE`).
    const otherLines = event.recurrence.filter((line) => !line.startsWith('RRULE'));

    return {
        ...changes,
        // A single event can be in another time zone. It must repeat in the zone that its rule is made for.
        time: target.scope === 'series' ? changes.time : time,
        recurrence: [
            ...otherLines,
            toRecurrenceRule(repeat, time),
        ],
    };
}

type Tool = {
    definition: ToolDefinition;
    /** What the client is told when Google fails. */
    googleErrorMessage: string;
    run: (api: FamilyCalendarToolApi, input: unknown) => Promise<JsonObject>;
};

const TOOLS: Record<string, Tool> = {
    list_events: {
        definition: LIST_EVENTS_DEFINITION,
        googleErrorMessage: 'Google Calendar did not return the events. Try again later.',
        run: async (api, input) => {
            const query = parseListEventsArguments(input);

            return { events: await listFamilyCalendarEventsOfDays(api, query) };
        },
    },
    create_event: {
        definition: CREATE_EVENT_DEFINITION,
        googleErrorMessage: 'Google Calendar did not confirm the new event. List the events of that day before you try again: it can already be there.',
        run: async (api, input) => {
            const timeZone = await api.getTimeZone();
            const newEvent = parseCreateEventArguments(input, timeZone);
            const event = await createFamilyCalendarEvent(api, newEvent);

            return { event: withLocalTime(event) };
        },
    },
    update_event: {
        definition: UPDATE_EVENT_DEFINITION,
        googleErrorMessage: 'Google Calendar did not confirm the change. List the events of that day to see if it is there before you try again.',
        run: async (api, input) => {
            const timeZone = await api.getTimeZone();
            const {
                target, changes, repeat,
            } = parseUpdateEventArguments(input, timeZone);
            const event = await updateFamilyCalendarEvent(api, {
                target,
                changes: repeat === null
                    ? changes
                    : await addRepeat(api, {
                        target,
                        changes,
                        repeat,
                    }),
            });

            return { event: withLocalTime(event) };
        },
    },
    delete_event: {
        definition: DELETE_EVENT_DEFINITION,
        googleErrorMessage: 'Google Calendar did not confirm the deletion. List the events of that day to see if the event is still there before you try again.',
        run: async (api, input) => {
            const target = parseDeleteEventArguments(input);
            const event = await deleteFamilyCalendarEvent(api, target);

            return { deletedEvent: withLocalTime(event) };
        },
    },
};

/** The family-calendar-* MCP tools: the events of the shared family calendar. */
export function createFamilyCalendarToolFamily({ api }: { api: FamilyCalendarToolApi }): ToolFamily {
    return {
        prefix: 'family-calendar-',
        definitions: mapObjectValues(TOOLS, ({ definition }) => definition),
        backendName: 'The family calendar',
        call: async (toolName, input) => {
            const tool = TOOLS[toolName];

            if (tool === undefined) {
                return errorReply('not_found', `Unknown tool: ${toolName}`);
            }

            try {
                const result = await tool.run(api, input);

                return {
                    isError: false,
                    body: {
                        status: 'ok',
                        ...result,
                    },
                };
            } catch (error) {
                if (error instanceof CommandError) {
                    return errorReply(error.code, error.message);
                }

                // Only the message: an error of the Google client also holds the request with its credentials.
                logger.error({
                    tool: toolName,
                    error: stringifyUnknownError(error),
                }, '❌ A family calendar tool failed');

                return errorReply('google_unavailable', tool.googleErrorMessage);
            }
        },
    };
}
