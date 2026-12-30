import {
    describe, expect, it,
} from 'vitest';
import type { DiaryTrackingItemsState } from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage';

import {
    formatDiaryTrackingItemsMessage, isDiaryTrackingItemButton, parseDiaryTrackingItemButton,
} from './diaryTrackingItemsMessage';

const STATE: DiaryTrackingItemsState = {
    date: '2026-12-13',
    messageId: null,
    items: [
        {
            id: 'diary_score-mood',
            name: '🙂 Mood',
            kind: 'score',
            value: null,
        },
        {
            id: 'diary_score-energy',
            name: 'Energy',
            kind: 'score',
            value: 6,
        },
        {
            id: 'diary_score-sleep_quality',
            name: '😴 Sleep quality',
            kind: 'score',
            value: null,
        },
    ],
};

describe('formatDiaryTrackingItemsMessage', () => {
    it('shows a dated heading, the values 0 to 10 of each empty score and one button for each set score', () => {
        const { text, replyMarkup } = formatDiaryTrackingItemsMessage(STATE, undefined);
        const labels = replyMarkup.inline_keyboard.map((row) => row.map((button) => button.text));

        expect(text).toBe('**Diary tracking, 2026\\-12\\-13:**');
        expect(labels).toEqual([
            ['🙂 Mood'],
            [
                '0',
                '1',
                '2',
                '3',
                '4',
                '5',
            ],
            [
                '6',
                '7',
                '8',
                '9',
                '10',
            ],
            ['✅ Energy: 6/10'],
            ['😴 Sleep quality'],
            [
                '0',
                '1',
                '2',
                '3',
                '4',
                '5',
            ],
            [
                '6',
                '7',
                '8',
                '9',
                '10',
            ],
        ]);
    });

    it('gives each button data that reads back as the same day, score and value', () => {
        const { replyMarkup } = formatDiaryTrackingItemsMessage(STATE, undefined);
        const [
            nameRow,
            firstValues,
            secondValues,
        ] = replyMarkup.inline_keyboard;
        const name = nameRow?.[0];
        const zero = firstValues?.[0];
        const ten = secondValues?.[4];

        expect(name && 'callback_data' in name && parseDiaryTrackingItemButton(name.callback_data)).toEqual({
            kind: 'name',
            date: '2026-12-13',
            id: 'diary_score-mood',
        });
        expect(zero && 'callback_data' in zero && parseDiaryTrackingItemButton(zero.callback_data)).toEqual({
            kind: 'value',
            date: '2026-12-13',
            id: 'diary_score-mood',
            value: 0,
        });
        expect(ten && 'callback_data' in ten && parseDiaryTrackingItemButton(ten.callback_data)).toEqual({
            kind: 'value',
            date: '2026-12-13',
            id: 'diary_score-mood',
            value: 10,
        });
    });

    it.each([
        '🙂 Mood',
        '❤️ Mood',
        '🧘‍♀️ Mood',
        'Mood',
    ])('shows the set score "%s" with a check mark instead of its emoji, on a button that clears it', (name) => {
        const { replyMarkup } = formatDiaryTrackingItemsMessage({
            ...STATE,
            items: [
                {
                    id: 'diary_score-mood',
                    name,
                    kind: 'score',
                    value: 0,
                },
            ],
        }, undefined);
        const button = replyMarkup.inline_keyboard[0]?.[0];

        expect(replyMarkup.inline_keyboard).toHaveLength(1);
        expect(button?.text).toBe('✅ Mood: 0/10');
        expect(button && 'callback_data' in button && parseDiaryTrackingItemButton(button.callback_data)).toEqual({
            kind: 'value',
            date: '2026-12-13',
            id: 'diary_score-mood',
            value: null,
        });
    });

    it('fails for a score whose button data would be longer than Telegram allows', () => {
        const longScore: DiaryTrackingItemsState = {
            ...STATE,
            items: [
                {
                    id: `diary_score-${'x'.repeat(50)}`,
                    name: 'Long',
                    kind: 'score',
                    value: null,
                },
            ],
        };

        expect(() => formatDiaryTrackingItemsMessage(longScore, undefined)).toThrow('longer than 64 bytes');
    });
});

describe('parseDiaryTrackingItemButton', () => {
    it.each([
        undefined,
        'node-shell:approve:1',
        'diary-tracking-item:',
        'diary-tracking-item:2026-12-13:',
        'diary-tracking-item:2026-12-13:mood',
        'diary-tracking-item:2026-12-13:x:mood',
        'diary-tracking-item:2026-12-13:s:',
        'diary-tracking-item:2026-12-13:s:mood:',
        'diary-tracking-item:2026-12-13:s:mood:11',
        'diary-tracking-item:2026-12-13:s:mood:-1',
        'diary-tracking-item:2026-12-13:s:mood:5.5',
        'diary-tracking-item:2026-12-13:s:mood:05',
        'diary-tracking-item:2026-12-13:s:mood:5:extra',
    ])('ignores %s', (data) => {
        const press = parseDiaryTrackingItemButton(data);

        expect(press).toBeUndefined();
    });
});

describe('isDiaryTrackingItemButton', () => {
    it.each([
        [
            'diary-tracking-item:2026-12-13:s:mood:5',
            true,
        ],
        [
            'diary-tracking-item:',
            true,
        ],
        [
            'node-shell:approve:1',
            false,
        ],
        [
            undefined,
            false,
        ],
    ] as const)('tells %s by its prefix: %s', (data, expected) => {
        const isButton = isDiaryTrackingItemButton(data);

        expect(isButton).toBe(expected);
    });
});
