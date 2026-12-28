import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createGoogleCalendarApi } from './googleCalendarApi';

const { list } = vi.hoisted(() => {
    return { list: vi.fn() };
});

vi.mock('@googleapis/calendar', () => {
    return {
        auth: { JWT: vi.fn() },
        calendar: () => {
            return { events: { list } };
        },
    };
});

beforeEach(() => {
    list.mockReset();
});

describe('createGoogleCalendarApi', () => {
    it('reads all pages and returns the sync token of the last one', async () => {
        list
            .mockResolvedValueOnce({
                data: {
                    items: [{ id: 'a' }],
                    nextPageToken: 'page-2',
                },
            })
            .mockResolvedValueOnce({
                data: {
                    items: [{ id: 'b' }],
                    nextSyncToken: 'new-token',
                },
            });

        const api = createGoogleCalendarApi({
            serviceAccountKey: '{"client_email":"robot@test","private_key":"key"}',
            calendarId: 'calendar-id',
        });
        const changes = await api.listChanges('old-token');

        expect(changes).toEqual({
            events: [
                { id: 'a' },
                { id: 'b' },
            ],
            syncToken: 'new-token',
        });

        const secondRequest = expect.objectContaining({
            syncToken: 'old-token',
            pageToken: 'page-2',
        });

        expect(list).toHaveBeenLastCalledWith(secondRequest);
    });

    it('lists the occurrences of the events from all pages, with the time zone of the calendar', async () => {
        list
            .mockResolvedValueOnce({
                data: {
                    items: [{ id: 'a' }],
                    nextPageToken: 'page-2',
                    timeZone: 'Europe/Madrid',
                },
            })
            .mockResolvedValueOnce({
                data: {
                    items: [{ id: 'b' }],
                    timeZone: 'Europe/Madrid',
                },
            });

        const api = createGoogleCalendarApi({
            serviceAccountKey: '{"client_email":"robot@test","private_key":"key"}',
            calendarId: 'calendar-id',
        });
        const events = await api.listEvents({
            timeMin: new Date('2026-12-29T00:00:00Z'),
            timeMax: new Date('2026-12-31T23:59:59.500Z'),
            query: 'visit',
        });

        expect(events).toEqual({
            events: [
                { id: 'a' },
                { id: 'b' },
            ],
            timeZone: 'Europe/Madrid',
        });

        const secondRequest = expect.objectContaining({
            singleEvents: true,
            orderBy: 'startTime',
            timeMin: '2026-12-29T00:00:00.000Z',
            timeMax: '2027-01-01T00:00:00.000Z',
            q: 'visit',
            pageToken: 'page-2',
        });

        expect(list).toHaveBeenLastCalledWith(secondRequest);
    });

    it.each([
        [
            'private-key-text',
            /^The Google service account key is not a JSON object$/,
        ],
        [
            '{"private_key":"private-key-text"}',
            /^The Google service account key has no client_email or private_key$/,
        ],
    ])('rejects a broken key without quoting it: %s', (serviceAccountKey, message) => {
        expect(() => createGoogleCalendarApi({
            serviceAccountKey,
            calendarId: 'calendar-id',
        })).toThrow(message);
    });
});
