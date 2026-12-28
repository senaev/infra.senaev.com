import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';

import { logger } from '../logger';

import { createFamilyCalendarToolFamily } from './familyCalendarToolFamily';
import type { GoogleCalendarApi } from './googleCalendarApi';

vi.mock('../logger', () => {
    return { logger: { error: vi.fn() } };
});

const listEvents = vi.fn<GoogleCalendarApi['listEvents']>();
const { call } = createFamilyCalendarToolFamily({ api: { listEvents } });

beforeEach(() => {
    listEvents.mockReset();
    vi.mocked(logger.error).mockReset();
});

describe('family-calendar-list_events', () => {
    it('returns the events of the days', async () => {
        listEvents.mockResolvedValue({
            events: [
                {
                    id: 'a',
                    start: { date: '2026-12-30' },
                    end: { date: '2026-12-31' },
                },
            ],
            timeZone: 'Europe/Madrid',
        });

        const reply = await call('list_events', {
            from: '2026-12-30',
            to: '2026-12-30',
        });

        expect(reply).toMatchObject({
            isError: false,
            body: {
                status: 'ok',
                events: [{ id: 'a' }],
            },
        });
    });

    it.each([
        [
            { from: '2026-12-30' },
            '"to" is required',
        ],
        [
            {
                from: '2026-02-30',
                to: '2026-12-30',
            },
            '"from" must be a real day in YYYY-MM-DD format',
        ],
        [
            {
                from: '2026-12-30',
                to: '2026-12-29',
            },
            '"to" must not be before "from"',
        ],
        [
            {
                from: '2026-01-01',
                to: '2027-01-02',
            },
            'The range is 367 days long, the limit is 366',
        ],
    ])('rejects %o without a request to Google', async (args, message) => {
        const reply = await call('list_events', args);

        expect(reply).toEqual({
            isError: true,
            body: {
                status: 'error',
                code: 'invalid_arguments',
                message,
            },
        });
        expect(listEvents).not.toHaveBeenCalled();
    });

    it('hides a Google error from the client and logs only its message', async () => {
        const error = Object.assign(new Error('Not Found'), { config: { headers: { authorization: 'secret' } } });

        listEvents.mockRejectedValue(error);

        const reply = await call('list_events', {
            from: '2026-12-30',
            to: '2026-12-30',
        });
        const logged = JSON.stringify(vi.mocked(logger.error).mock.calls);

        expect(reply).toMatchObject({
            isError: true,
            body: { code: 'google_unavailable' },
        });
        expect(logged).toContain('Not Found');
        expect(logged).not.toContain('secret');
    });
});
