import {
    auth, calendar as createCalendarClient, type calendar_v3,
} from '@googleapis/calendar';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { MILLISECONDS_IN_SECOND } from 'senaev-utils/src/types/Time/const';
import { parseJsonObject } from 'senaev-utils/src/utils/Object/parseJsonObject/parseJsonObject';
import { isString } from 'senaev-utils/src/utils/String/isString';

const REQUEST_TIMEOUT_MS = 10 * MILLISECONDS_IN_SECOND;
const MAX_EVENTS_PER_PAGE = 2500;
/** No titles, places or guests: they are private, and nothing here needs them. */
const EVENT_LIST_FIELDS = 'nextPageToken,nextSyncToken,items(id,status,created,updated)';
const EVENT_FIELDS = 'id,recurringEventId,summary,start,end,location,description,htmlLink';
const EVENT_FIELDS_WITH_RECURRENCE = `${EVENT_FIELDS},status,recurrence`;
const EVENT_DETAILS_FIELDS = `nextPageToken,timeZone,items(${EVENT_FIELDS})`;

export type CalendarEventChange = Pick<calendar_v3.Schema$Event, 'id' | 'status' | 'created' | 'updated'>;

export type CalendarEventDetails = Pick<
    calendar_v3.Schema$Event,
    'id' | 'recurringEventId' | 'summary' | 'start' | 'end' | 'location' | 'description' | 'htmlLink'
>;

/** `recurrence` is set only for a series, not for its occurrences. */
export type CalendarEvent = CalendarEventDetails & Pick<calendar_v3.Schema$Event, 'status' | 'recurrence'>;

/** An absent field stays unchanged in an update. */
export type CalendarEventContent = Pick<
    calendar_v3.Schema$Event,
    'summary' | 'start' | 'end' | 'location' | 'description' | 'recurrence'
>;

export type CalendarEvents = {
    events: CalendarEventDetails[];
    /** The time zone from the settings of the calendar. The times of the events are in it. */
    timeZone: string;
};

export type CalendarChanges = {
    events: CalendarEventChange[];
    /** Pass it to the next call to get only what changed after this one. */
    syncToken: string;
};

/** Google sends a notification to the webhook of the channel after each change of the calendar. */
export type NotificationChannel = {
    id: string;
    resourceId: string;
};

export type GoogleCalendarApi = {
    /** With `null` it lists the whole calendar, to get the first sync token. */
    listChanges: (syncToken: string | null) => Promise<CalendarChanges>;
    /** The events that overlap the time range, by start. A repeating event gives each of its occurrences. */
    listEvents: (options: {
        timeMin: Date;
        timeMax: Date;
        /** Google searches the text of the events. */
        query: string | null;
    }) => Promise<CalendarEvents>;
    /** The time zone from the settings of the calendar. */
    getTimeZone: () => Promise<string>;
    /** `null` when there is no such event. A deleted one can still be returned, as `cancelled`. */
    getEvent: (eventId: string) => Promise<CalendarEvent | null>;
    createEvent: (content: CalendarEventContent) => Promise<CalendarEvent>;
    updateEvent: (eventId: string, changes: CalendarEventContent) => Promise<CalendarEvent>;
    deleteEvent: (eventId: string) => Promise<void>;
    openChannel: (options: { id: string; token: string; webhookUrl: string }) => Promise<NotificationChannel>;
    closeChannel: (channel: NotificationChannel) => Promise<void>;
};

/** Google forgets old sync tokens. Then the calendar must be listed again from the start. */
export function isExpiredSyncTokenError(error: unknown): boolean {
    return isObject(error) && error.status === 410;
}

function parseServiceAccountKey(serviceAccountKey: string): { email: string; privateKey: string } {
    const key = parseJsonObject(serviceAccountKey);

    if (key === null) {
        throw new Error('The Google service account key is not a JSON object');
    }

    if (!isString(key.client_email) || !isString(key.private_key)) {
        throw new Error('The Google service account key has no client_email or private_key');
    }

    return {
        email: key.client_email,
        privateKey: key.private_key,
    };
}

export function createGoogleCalendarApi({ serviceAccountKey, calendarId }: {
    /** The JSON key file of the service account. */
    serviceAccountKey: string;
    calendarId: string;
}): GoogleCalendarApi {
    const { email, privateKey } = parseServiceAccountKey(serviceAccountKey);
    const client = createCalendarClient({
        version: 'v3',
        auth: new auth.JWT({
            email,
            key: privateKey,
            scopes: ['https://www.googleapis.com/auth/calendar.events'],
        }),
        timeout: REQUEST_TIMEOUT_MS,
    });

    return {
        listChanges: async (syncToken) => {
            const events: CalendarEventChange[] = [];
            let pageToken: string | undefined;

            for (;;) {
                const { data } = await client.events.list({
                    calendarId,
                    maxResults: MAX_EVENTS_PER_PAGE,
                    fields: EVENT_LIST_FIELDS,
                    ...syncToken !== null && { syncToken },
                    ...pageToken !== undefined && { pageToken },
                });

                events.push(...data.items ?? []);

                if (data.nextSyncToken) {
                    return {
                        events,
                        syncToken: data.nextSyncToken,
                    };
                }

                if (!data.nextPageToken) {
                    throw new Error('Google Calendar returned neither a page token nor a sync token');
                }

                pageToken = data.nextPageToken;
            }
        },
        listEvents: async ({
            timeMin, timeMax, query,
        }) => {
            // Google ignores the milliseconds. Without rounding up, an event that starts in the last
            // second of the range would be left out.
            const timeMaxSeconds = Math.ceil(timeMax.getTime() / MILLISECONDS_IN_SECOND);
            const timeMaxWholeSecond = new Date(timeMaxSeconds * MILLISECONDS_IN_SECOND);
            const events: CalendarEventDetails[] = [];
            let pageToken: string | undefined;

            for (;;) {
                const { data } = await client.events.list({
                    calendarId,
                    maxResults: MAX_EVENTS_PER_PAGE,
                    fields: EVENT_DETAILS_FIELDS,
                    singleEvents: true,
                    orderBy: 'startTime',
                    timeMin: timeMin.toISOString(),
                    timeMax: timeMaxWholeSecond.toISOString(),
                    ...query !== null && { q: query },
                    ...pageToken !== undefined && { pageToken },
                });

                events.push(...data.items ?? []);

                if (data.nextPageToken) {
                    pageToken = data.nextPageToken;
                    continue;
                }

                if (!data.timeZone) {
                    throw new Error('Google Calendar returned no time zone of the calendar');
                }

                return {
                    events,
                    timeZone: data.timeZone,
                };
            }
        },
        getTimeZone: async () => {
            const { data } = await client.events.list({
                calendarId,
                maxResults: 1,
                fields: 'timeZone',
            });

            if (!data.timeZone) {
                throw new Error('Google Calendar returned no time zone of the calendar');
            }

            return data.timeZone;
        },
        getEvent: async (eventId) => {
            try {
                const { data } = await client.events.get({
                    calendarId,
                    eventId,
                    fields: EVENT_FIELDS_WITH_RECURRENCE,
                });

                return data;
            } catch (error) {
                if (isObject(error) && error.status === 404) {
                    return null;
                }

                throw error;
            }
        },
        createEvent: async (content) => {
            const { data } = await client.events.insert({
                calendarId,
                fields: EVENT_FIELDS_WITH_RECURRENCE,
                requestBody: content,
            });

            return data;
        },
        updateEvent: async (eventId, changes) => {
            const { data } = await client.events.patch({
                calendarId,
                eventId,
                fields: EVENT_FIELDS_WITH_RECURRENCE,
                requestBody: changes,
            });

            return data;
        },
        deleteEvent: async (eventId) => {
            await client.events.delete({
                calendarId,
                eventId,
            });
        },
        openChannel: async ({
            id, token, webhookUrl,
        }) => {
            const { data } = await client.events.watch({
                calendarId,
                requestBody: {
                    id,
                    token,
                    type: 'web_hook',
                    address: webhookUrl,
                },
            });

            if (!data.resourceId) {
                throw new Error('Google Calendar opened a channel without a resource id');
            }

            return {
                id,
                resourceId: data.resourceId,
            };
        },
        closeChannel: async ({ id, resourceId }) => {
            await client.channels.stop({
                requestBody: {
                    id,
                    resourceId,
                },
            });
        },
    };
}
