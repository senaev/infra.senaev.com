import {
    describe, expect, it,
} from 'vitest';
import type { DiaryTrackingItemState, DiaryTrackingItemsState } from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage';

import {
    formatDiaryTrackingItemsMessage, formatDiaryTrackingValue, isDiaryTrackingItemButton, parseDiaryTrackingItemButton,
} from './diaryTrackingItemsMessage';

const PERSON = 'senaev';

const STATE: DiaryTrackingItemsState = {
    date: '2026-12-13',
    messageId: null,
    items: [
        {
            id: 'diary_tracking-senaev-mood',
            name: '🙂 Mood',
            kind: 'score',
            value: null,
        },
        {
            id: 'diary_tracking-senaev-energy',
            name: 'Energy',
            kind: 'score',
            value: 6,
        },
        {
            id: 'diary_tracking-senaev-sleep_quality',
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

        expect(name && 'callback_data' in name && parseDiaryTrackingItemButton(name.callback_data, PERSON)).toEqual({
            kind: 'name',
            date: '2026-12-13',
            id: 'diary_tracking-senaev-mood',
        });
        expect(zero && 'callback_data' in zero && parseDiaryTrackingItemButton(zero.callback_data, PERSON)).toEqual({
            kind: 'value',
            date: '2026-12-13',
            id: 'diary_tracking-senaev-mood',
            value: 0,
        });
        expect(ten && 'callback_data' in ten && parseDiaryTrackingItemButton(ten.callback_data, PERSON)).toEqual({
            kind: 'value',
            date: '2026-12-13',
            id: 'diary_tracking-senaev-mood',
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
                    id: 'diary_tracking-senaev-mood',
                    name,
                    kind: 'score',
                    value: 0,
                },
            ],
        }, undefined);
        const button = replyMarkup.inline_keyboard[0]?.[0];

        expect(replyMarkup.inline_keyboard).toHaveLength(1);
        expect(button?.text).toBe('✅ Mood: 0/10');
        expect(button && 'callback_data' in button && parseDiaryTrackingItemButton(button.callback_data, PERSON)).toEqual({
            kind: 'value',
            date: '2026-12-13',
            id: 'diary_tracking-senaev-mood',
            value: null,
        });
    });

    it('fails for a score whose button data would be longer than Telegram allows', () => {
        const longScore: DiaryTrackingItemsState = {
            ...STATE,
            items: [
                {
                    id: `diary_tracking-score-${'x'.repeat(50)}`,
                    name: 'Long',
                    kind: 'score',
                    value: null,
                },
            ],
        };

        expect(() => formatDiaryTrackingItemsMessage(longScore, undefined)).toThrow('longer than 64 bytes');
    });

    it('asks an empty check with Yes and No, and shows a set check with its answer on a button that clears it', () => {
        const checks: DiaryTrackingItemState[] = [
            {
                id: 'diary_tracking-senaev-wake_up_consistently',
                name: '⏰ Wake up consistently',
                kind: 'check',
                value: null,
            },
            {
                id: 'diary_tracking-senaev-cold_shower',
                name: '🚿 Cold shower',
                kind: 'check',
                value: true,
            },
            {
                id: 'diary_tracking-senaev-do_not_smoke',
                name: 'Do not smoke',
                kind: 'check',
                value: false,
            },
        ];
        const { replyMarkup } = formatDiaryTrackingItemsMessage({
            ...STATE,
            items: checks,
        }, undefined);
        const buttons = replyMarkup.inline_keyboard.flat().map((button) => {
            const press = 'callback_data' in button ? parseDiaryTrackingItemButton(button.callback_data, PERSON) : undefined;
            const pressed = press?.kind === 'value' ? press.value : press?.kind;

            return `${button.text} → ${press?.id} ${pressed}`;
        });

        expect(buttons).toEqual([
            '⏰ Wake up consistently → diary_tracking-senaev-wake_up_consistently name',
            'Yes → diary_tracking-senaev-wake_up_consistently true',
            'No → diary_tracking-senaev-wake_up_consistently false',
            '✅ Cold shower → diary_tracking-senaev-cold_shower null',
            '❌ Do not smoke → diary_tracking-senaev-do_not_smoke null',
        ]);
        expect(replyMarkup.inline_keyboard[1]).toHaveLength(2);
    });

    it('shows the key question and the criteria of a check', () => {
        const { text } = formatDiaryTrackingItemsMessage(STATE, {
            kind: 'check',
            name: '🚿 Cold shower',
            keyQuestion: 'Did I take a cold shower?',
            criteria: '- Done: a shower that is not hot.',
        });
        const expected = [
            '**Diary tracking, 2026\\-12\\-13:**',
            '# 🚿 Cold shower',
            '**Key question:** Did I take a cold shower?',
            '## Criteria\n\n- Done: a shower that is not hot.',
        ].join('\n\n');

        expect(text).toBe(expected);
    });
});

describe('formatDiaryTrackingValue', () => {
    it.each([
        [
            null,
            'Cleared',
        ],
        [
            true,
            'Yes',
        ],
        [
            false,
            'No',
        ],
        [
            7,
            '✅ 7',
        ],
    ] as const)('tells %s as "%s"', (value, expected) => {
        const notice = formatDiaryTrackingValue(value);

        expect(notice).toBe(expected);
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
        'diary-tracking-item:2026-12-13:s:mood:true',
        'diary-tracking-item:2026-12-13:c:cold_shower:1',
        'diary-tracking-item:2026-12-13:c:cold_shower:yes',
    ])('ignores %s', (data) => {
        const press = parseDiaryTrackingItemButton(data, PERSON);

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
