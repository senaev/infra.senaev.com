import {
    describe, expect, it,
} from 'vitest';

import type { FamilyCalendarEvent } from '../familyCalendar/listFamilyCalendarEvents';

import { formatFamilyEvent } from './formatFamilyEvent';

const DAY = '2025-11-29';

function format(overrides: Partial<FamilyCalendarEvent>): string {
    return formatFamilyEvent({
        id: 'event-id',
        seriesId: null,
        title: 'Dentist',
        time: {
            type: 'timed',
            start: '2025-11-29T10:50',
            end: '2025-11-29T11:30',
            timeZone: 'Europe/Madrid',
        },
        location: null,
        description: null,
        recurrence: [],
        url: null,
        ...overrides,
    }, DAY);
}

describe('formatFamilyEvent', () => {
    it('shows the title as a link, then the place on the map and a short description', () => {
        const text = format({
            url: 'https://calendar.example/event?eid=abc',
            location: 'Street 1,\nCity',
            description: 'Take the *card*.\n\nAsk @clinic or mail@example.com',
        });

        const expected = [
            '📅 **[10:50–11:30 Dentist](https://calendar.example/event?eid=abc)**',
            '📍 [Street 1, City](https://www.google.com/maps/search/?api=1&query=Street%201%2C%20City)',
            'Take the \\*card\\*\\.',
            'Ask @⁠clinic or mail@example\\.com',
        ].join('  \n');

        expect(text).toBe(expected);
    });

    it.each([
        {
            name: 'an event without a title at one moment',
            overrides: {
                title: ' ',
                time: {
                    type: 'timed' as const,
                    start: '2025-11-29T12:00',
                    end: '2025-11-29T12:00',
                    timeZone: 'Europe/Madrid',
                },
            },
            expected: '📅 **12:00 Без названия**',
        },
        {
            name: 'an all-day event',
            overrides: {
                title: '*Trip* @home',
                time: {
                    type: 'allDay' as const,
                    firstDay: '2025-11-28',
                    lastDay: '2025-11-29',
                },
            },
            expected: '📅 **Весь день: \\*Trip\\* @⁠home**',
        },
        {
            name: 'the URL of an online meeting instead of a place',
            overrides: { location: 'https://meet.example/abc' },
            expected: '📅 **10:50–11:30 Dentist**  \n📍 [https://meet\\.example/abc](https://meet.example/abc)',
        },
        {
            name: 'the text of an HTML description',
            overrides: { description: 'Take:<ul><li>card</li><li>tests</li></ul><a href="https://example/a">map</a>&nbsp;' },
            expected: [
                '📅 **10:50–11:30 Dentist**\n\n<details><summary>Подробнее</summary>\n\nTake:',
                '• card',
                '• tests',
                '',
                'map https://example/a\n</details>',
            ].join('  \n'),
        },
        {
            name: 'nothing for a description without text',
            overrides: { description: '<br>' },
            expected: '📅 **10:50–11:30 Dentist**',
        },
    ])('shows $name', ({ overrides, expected }) => {
        const text = format(overrides);

        expect(text).toBe(expected);
    });

    it('collapses a long description and cuts a huge one at a whole word', () => {
        const description = 'word '.repeat(1000);
        const text = format({ description });

        expect(text).toMatch(/^📅 \*\*10:50–11:30 Dentist\*\*\n\n<details><summary>Подробнее<\/summary>\n\n(?:word )+…\n<\/details>$/u);
        expect(text.length).toBeLessThan(2100);
    });
});
