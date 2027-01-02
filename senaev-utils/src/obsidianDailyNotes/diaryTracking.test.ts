import {
    describe, expect, it,
} from 'vitest';

import {
    type DiaryTrackingItem,
    diaryPartOfDay,
    diaryTrackingItems,
    invalidDiaryTrackingValue,
    isAskedToday,
    localTime,
    previousDays,
    readDiaryTrackingValue,
    unsetDiaryTrackingItems,
} from './diaryTracking';

const ITEMS = diaryTrackingItems([
    {
        notePath: 'habits/🚿 Cold shower.md',
        person: 'senaev',
        property: 'diary_tracking-senaev-cold_shower',
        section: 'morning',
        label: 'Cold shower',
        schedule: null,
        heading: null,
    },
    {
        notePath: 'habits/Journal.md',
        person: 'senaev',
        property: 'diary_tracking-senaev-journal',
        section: 'day',
        label: 'Journal',
        schedule: null,
        heading: null,
    },
], [
    {
        notePath: 'habits/🌿 Mood.md',
        person: 'senaev',
        property: 'diary_tracking-senaev-mood',
        higherIsBetter: true,
    },
]);

function itemOf(id: string): DiaryTrackingItem {
    const found = ITEMS.find((item) => item.id === id);

    if (found === undefined) {
        throw new Error(`No item ${id}`);
    }

    return found;
}

const SHOWER = itemOf('diary_tracking-senaev-cold_shower');
const JOURNAL = itemOf('diary_tracking-senaev-journal');
const MOOD = itemOf('diary_tracking-senaev-mood');

describe('diaryTrackingItems', () => {
    it('lists the checks, then the scores in the evening, with the note name of a score', () => {
        expect(ITEMS).toEqual([
            {
                id: 'diary_tracking-senaev-cold_shower',
                name: 'Cold shower',
                notePath: 'habits/🚿 Cold shower.md',
                person: 'senaev',
                section: 'morning',
                kind: 'check',
            },
            JOURNAL,
            {
                id: 'diary_tracking-senaev-mood',
                name: '🌿 Mood',
                notePath: 'habits/🌿 Mood.md',
                person: 'senaev',
                section: 'evening',
                kind: 'score',
                higherIsBetter: true,
            },
        ]);
    });
});

describe('diaryPartOfDay and isAskedToday', () => {
    it('asks about morning items in the morning, adds day items at noon and all items at 20:00', () => {
        const parts = [
            0,
            11,
            12,
            19,
            20,
            23,
        ].map(diaryPartOfDay);
        const askedAtDay = ITEMS.filter((item) => isAskedToday(item, 'day'));

        expect(parts).toEqual([
            'morning',
            'morning',
            'day',
            'day',
            'evening',
            'evening',
        ]);
        expect(askedAtDay).toEqual([
            SHOWER,
            JOURNAL,
        ]);
    });
});

describe('localTime', () => {
    it('gives the day, the hour and the minute of the time zone', () => {
        const time = localTime('Europe/Madrid', new Date('2026-12-13T17:05:00Z'));

        expect(time).toEqual({
            date: '2026-12-13',
            hour: 18,
            time: '2026-12-13T18:05',
        });
    });

    it('gives the local day when it differs from the UTC day', () => {
        const time = localTime('Europe/Madrid', new Date('2026-12-13T23:30:00Z'));

        expect(time).toEqual({
            date: '2026-12-14',
            hour: 0,
            time: '2026-12-14T00:30',
        });
    });
});

describe('previousDays', () => {
    it('lists the days before, oldest first, across a month', () => {
        const days = previousDays('2026-12-02', 3);

        expect(days).toEqual([
            '2026-11-29',
            '2026-11-30',
            '2026-12-01',
        ]);
    });
});

describe('readDiaryTrackingValue and unsetDiaryTrackingItems', () => {
    it('reads values, treats an invalid value as empty and skips items the note does not have', () => {
        const frontmatter = {
            'diary_tracking-senaev-cold_shower': true,
            'diary_tracking-senaev-journal': 'yes',
            'diary_tracking-senaev-mood': null,
        };
        const values = ITEMS.map((item) => readDiaryTrackingValue(item, frontmatter));
        // A quoted number counts, as in the daily note widgets.
        const unset = unsetDiaryTrackingItems(ITEMS, { 'diary_tracking-senaev-mood': '7' });

        expect(values).toEqual([
            true,
            null,
            null,
        ]);
        expect(unset).toEqual([]);
    });
});

describe('invalidDiaryTrackingValue', () => {
    it('accepts booleans for checks, whole numbers in range for scores, and null for both', () => {
        const results = [
            invalidDiaryTrackingValue(SHOWER, false),
            invalidDiaryTrackingValue(SHOWER, null),
            invalidDiaryTrackingValue(SHOWER, 1),
            invalidDiaryTrackingValue(MOOD, 10),
            invalidDiaryTrackingValue(MOOD, 11),
            invalidDiaryTrackingValue(MOOD, 2.5),
        ];

        expect(results).toEqual([
            null,
            null,
            'a check takes true, false or null',
            null,
            'a score takes a whole number from 0 to 10, or null',
            'a score takes a whole number from 0 to 10, or null',
        ]);
    });
});
