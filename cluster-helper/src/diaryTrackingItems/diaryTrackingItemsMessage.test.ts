import {
    describe, expect, it,
} from 'vitest';

import {
    formatDiaryTrackingItemsMessage, isDiaryTrackingItemButton, parseDiaryTrackingItemButton,
} from './diaryTrackingItemsMessage';

const STATE = {
    date: '2026-12-13',
    messageId: null,
    items: [
        {
            id: 'diary_score-mood',
            name: '🙂 Mood',
            value: null,
        },
        {
            id: 'diary_score-energy',
            name: 'Energy',
            value: 6,
        },
        {
            id: 'diary_score-sleep_quality',
            name: '😴 Sleep quality',
            value: null,
        },
    ],
};

describe('formatDiaryTrackingItemsMessage', () => {
    it('lists only the empty scores, each with its name button and the values 0 to 10 in two rows', () => {
        const { text, replyMarkup } = formatDiaryTrackingItemsMessage(STATE);
        const labels = replyMarkup.inline_keyboard.map((row) => row.map((button) => button.text));

        expect(text).toBe('**❓ Diary tracking, 2026\\-12\\-13:**\n\n- 🙂 Mood\n- 😴 Sleep quality');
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
        const { replyMarkup } = formatDiaryTrackingItemsMessage(STATE);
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

    it('fails for a score whose button data would be longer than Telegram allows', () => {
        const longScore = {
            ...STATE,
            items: [
                {
                    id: `diary_score-${'x'.repeat(50)}`,
                    name: 'Long',
                    value: null,
                },
            ],
        };

        expect(() => formatDiaryTrackingItemsMessage(longScore)).toThrow('longer than 64 bytes');
    });
});

describe('parseDiaryTrackingItemButton', () => {
    it.each([
        undefined,
        'node-shell:approve:1',
        'diary-tracking-item:',
        'diary-tracking-item:2026-12-13:',
        'diary-tracking-item:2026-12-13:mood:',
        'diary-tracking-item:2026-12-13:mood:11',
        'diary-tracking-item:2026-12-13:mood:-1',
        'diary-tracking-item:2026-12-13:mood:5.5',
        'diary-tracking-item:2026-12-13:mood:5:extra',
    ])('ignores %s', (data) => {
        const press = parseDiaryTrackingItemButton(data);

        expect(press).toBeUndefined();
    });
});

describe('isDiaryTrackingItemButton', () => {
    it.each([
        [
            'diary-tracking-item:2026-12-13:mood:5',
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
