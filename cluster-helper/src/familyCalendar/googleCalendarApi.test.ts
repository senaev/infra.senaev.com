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
