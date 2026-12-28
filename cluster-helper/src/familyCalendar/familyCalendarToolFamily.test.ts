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
const createEvent = vi.fn<GoogleCalendarApi['createEvent']>();
const { call } = createFamilyCalendarToolFamily({
    api: {
        listEvents,
        createEvent,
        getTimeZone: () => Promise.resolve('Europe/Madrid'),
    },
});

beforeEach(() => {
    listEvents.mockReset();
    // Like Google, it answers with the event that it got.
    createEvent.mockReset().mockImplementation((content) => Promise.resolve({
        ...content,
        id: 'new',
    }));
    vi.mocked(logger.error).mockReset();
});

const TIMED = {
    type: 'timed',
    start: '2026-12-30T10:50',
    end: '2026-12-30T11:20',
};

describe('family-calendar-create_event', () => {
    it('creates a repeating event at the local time of the calendar', async () => {
        createEvent.mockResolvedValue({
            id: 'new',
            summary: 'Class',
            start: {
                dateTime: '2026-12-30T10:50:00+01:00',
                timeZone: 'Europe/Madrid',
            },
            end: {
                dateTime: '2026-12-30T11:20:00+01:00',
                timeZone: 'Europe/Madrid',
            },
            recurrence: ['RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE;UNTIL=20270630T215959Z'],
        });

        const reply = await call('create_event', {
            title: 'Class',
            time: TIMED,
            repeat: {
                every: 'week',
                weekdays: [
                    'wednesday',
                    'monday',
                ],
                until: '2027-06-30',
            },
        });

        const request = expect.objectContaining({
            summary: 'Class',
            start: {
                date: null,
                dateTime: '2026-12-30T10:50:00',
                timeZone: 'Europe/Madrid',
            },
            recurrence: ['RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE;UNTIL=20270630T215959Z'],
        });

        expect(createEvent).toHaveBeenCalledExactlyOnceWith(request);
        expect(reply).toMatchObject({
            isError: false,
            body: {
                event: {
                    id: 'new',
                    time: {
                        ...TIMED,
                        timeZone: 'Europe/Madrid',
                    },
                },
            },
        });
    });

    it('creates an all-day event', async () => {
        const time = {
            type: 'allDay',
            firstDay: '2026-12-30',
            lastDay: '2027-01-02',
        };
        const reply = await call('create_event', {
            title: 'Trip',
            time,
        });

        expect(reply).toMatchObject({
            isError: false,
            body: {
                event: {
                    time,
                    recurrence: [],
                },
            },
        });
    });

    it.each([
        {
            args: { time: TIMED },
            message: '"title" is required',
        },
        {
            args: {
                title: 'A',
                time: {
                    ...TIMED,
                    end: TIMED.start,
                },
            },
            message: '"end" must be after "start"',
        },
        {
            args: {
                title: 'A',
                time: {
                    ...TIMED,
                    start: '2026-12-30T10:50+01:00',
                },
            },
            message: '"start" must be a real local time in YYYY-MM-DDTHH:mm format, without a time zone',
        },
        {
            args: {
                title: 'A',
                time: {
                    ...TIMED,
                    firstDay: '2026-12-30',
                },
            },
            message: 'Unknown argument(s): firstDay. Allowed: type, start, end',
        },
        {
            args: {
                title: 'A',
                time: TIMED,
                repeat: {
                    every: 'week',
                    weekdays: ['monday'],
                },
            },
            message: 'The first occurrence is on wednesday, which is not in "weekdays"',
        },
        {
            args: {
                title: 'A',
                time: TIMED,
                repeat: {
                    every: 'month',
                    until: '2026-12-29',
                },
            },
            message: '"until" must not be before the first occurrence',
        },
    ])('rejects the arguments: $message', async ({ args, message }) => {
        const reply = await call('create_event', args);

        expect(reply).toMatchObject({
            isError: true,
            body: {
                code: 'invalid_arguments',
                message,
            },
        });
        expect(createEvent).not.toHaveBeenCalled();
    });

    it('warns that the event can exist when Google fails', async () => {
        createEvent.mockRejectedValue(new Error('timeout'));

        const reply = await call('create_event', {
            title: 'A',
            time: TIMED,
        });

        expect(reply).toMatchObject({
            isError: true,
            body: {
                code: 'google_unavailable',
                message: expect.stringContaining('it can already be there') as string,
            },
        });
    });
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
