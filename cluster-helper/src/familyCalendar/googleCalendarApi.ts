import {
    auth, calendar as createCalendarClient, type calendar_v3,
} from '@googleapis/calendar';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { MILLISECONDS_IN_SECOND } from 'senaev-utils/src/types/Time/const';
import { isString } from 'senaev-utils/src/utils/String/isString';

const REQUEST_TIMEOUT_MS = 10 * MILLISECONDS_IN_SECOND;
const MAX_EVENTS_PER_PAGE = 2500;
/** No titles, places or guests: they are private, and nothing here needs them. */
const EVENT_LIST_FIELDS = 'nextPageToken,nextSyncToken,items(id,status,created,updated)';

export type CalendarEventChange = Pick<calendar_v3.Schema$Event, 'id' | 'status' | 'created' | 'updated'>;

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
    openChannel: (options: { id: string; token: string; webhookUrl: string }) => Promise<NotificationChannel>;
    closeChannel: (channel: NotificationChannel) => Promise<void>;
};

/** Google forgets old sync tokens. Then the calendar must be listed again from the start. */
export function isExpiredSyncTokenError(error: unknown): boolean {
    return isObject(error) && error.status === 410;
}

function parseServiceAccountKey(serviceAccountKey: string): { email: string; privateKey: string } {
    let key: unknown;

    try {
        key = JSON.parse(serviceAccountKey);
    } catch {
        // The error of JSON.parse quotes its input, which is a private key.
        throw new Error('The Google service account key is not valid JSON');
    }

    if (!isObject(key) || !isString(key.client_email) || !isString(key.private_key)) {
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
            scopes: ['https://www.googleapis.com/auth/calendar.events.readonly'],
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
