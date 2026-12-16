import {
    describe, expect, it,
} from 'vitest';

import type { Milestone, MilestonesOverview } from '../obsidianSyncApi';

import { formatDailyOverview } from './formatDailyOverview';

function milestone(overrides: Partial<Milestone>): Milestone {
    return {
        fileName: '@x',
        path: '_people/@x.md',
        type: 'birthday',
        age: null,
        ageMonths: null,
        emoji: '🥳',
        ...overrides,
    };
}

function overview(today: Milestone[], tomorrow: Milestone[]): MilestonesOverview {
    return {
        today: {
            date: '2025-11-29',
            milestones: today,
        },
        tomorrow: {
            date: '2025-11-30',
            milestones: tomorrow,
        },
    };
}

describe('formatDailyOverview', () => {
    it('lists today and tomorrow in separate sections, with the note name as code', () => {
        const overviewResult = overview(
            [
                milestone({
                    fileName: '@yavladimirov',
                    age: 39,
                }),
                milestone({
                    fileName: '@sk-danil',
                    age: 37,
                }),
            ],
            [
                milestone({
                    fileName: 'Mother\'s Day',
                    type: 'holiday',
                    emoji: '💃',
                }),
            ]
        );
        const text = formatDailyOverview(overviewResult);

        const joined = [
            '## 🔔 Доброе утро субботы, 29 ноября',
            '',
            '### Сегодня',
            '- ==@\u2060yavladimirov== birthday (39) 🥳',
            '- ==@\u2060sk\\-danil== birthday (37) 🥳',
            '',
            '### Завтра',
            '- ==Mother\'s Day== 🔜',
            '',
            '### Что приготовить',
            '🍳 [mastereat.ru](https://mastereat.ru/)',
            '',
            'Хорошего дня, ваш Умный Папа ❤️',
        ].join('\n');

        expect(text).toBe(joined);
    });

    it('words a death anniversary and falls back to the type name for an unknown type', () => {
        const overviewResult = overview(
            [
                milestone({
                    type: 'death',
                    age: 31,
                    emoji: '⚰️',
                }),
                milestone({
                    type: 'wedding',
                    emoji: '💍',
                }),
            ],
            []
        );
        const text = formatDailyOverview(overviewResult);

        expect(text).toContain('- ==@\u2060x== death anniversary (31) ⚰️\n- ==@\u2060x== wedding 💍');
    });

    it('words the age of a month milestone in months or years', () => {
        const overviewResult = overview(
            [milestone({ ageMonths: 3 })],
            [milestone({ ageMonths: 18 })]
        );
        const text = formatDailyOverview(overviewResult);

        expect(text).toContain('- ==@⁠x== birthday (3 months) 🥳');
        expect(text).toContain('- ==@⁠x== birthday (1.5 years) 🔜');
    });

    it('leaves out an empty day', () => {
        const overviewResult = overview([], [milestone({})]);
        const text = formatDailyOverview(overviewResult);

        expect(text).not.toContain('### Сегодня');
        expect(text).toContain('29 ноября\n\n### Завтра');
    });

    it('says so when both days are empty', () => {
        const overviewResult = overview([], []);
        const formattedDailyOverview = formatDailyOverview(overviewResult);
        const joined = [
            '## 🔔 Доброе утро субботы, 29 ноября',
            '',
            'Сегодня и завтра событий нет 🤷‍♂️',
            '',
            '### Что приготовить',
            '🍳 [mastereat.ru](https://mastereat.ru/)',
            '',
            'Хорошего дня, ваш Умный Папа ❤️',
        ].join('\n');

        expect(formattedDailyOverview).toBe(joined);
    });

    it('names the day by the date it is given, whatever the local time zone', () => {
        const text = formatDailyOverview({
            today: {
                date: '2027-01-01',
                milestones: [],
            },
            tomorrow: {
                date: '2027-01-02',
                milestones: [],
            },
        });

        expect(text).toContain('## 🔔 Доброе утро пятницы, 1 января\n');
    });

    it('puts every weekday in the genitive case', () => {
        const headers = [
            '2026-01-04',
            '2026-01-05',
            '2026-01-06',
            '2026-01-07',
            '2026-01-08',
            '2026-01-09',
            '2026-01-10',
        ].map((date) => formatDailyOverview({
            today: {
                date,
                milestones: [],
            },
            tomorrow: {
                date,
                milestones: [],
            },
        }).split('\n')[0]);

        expect(headers).toEqual([
            '## 🔔 Доброе утро воскресенья, 4 января',
            '## 🔔 Доброе утро понедельника, 5 января',
            '## 🔔 Доброе утро вторника, 6 января',
            '## 🔔 Доброе утро среды, 7 января',
            '## 🔔 Доброе утро четверга, 8 января',
            '## 🔔 Доброе утро пятницы, 9 января',
            '## 🔔 Доброе утро субботы, 10 января',
        ]);
    });

    it('breaks every @username with a word joiner, so Telegram does not link it', () => {
        const overviewResult = overview([milestone({ fileName: '@anna & @bob' })], []);
        const formattedDailyOverview = formatDailyOverview(overviewResult);

        expect(formattedDailyOverview).toContain('- ==@\u2060anna & @\u2060bob== birthday 🥳');
    });

    it('lists the aliases after the note name, in one row', () => {
        const overviewResult = overview(
            [
                milestone({
                    fileName: '@mom',
                    aliases: [
                        'Мама',
                        'Mom',
                    ],
                    age: 62,
                }),
            ],
            [
                milestone({
                    fileName: 'Day',
                    aliases: ['Some Day'],
                    type: 'holiday',
                }),
            ]
        );
        const text = formatDailyOverview(overviewResult);

        expect(text).toContain('- ==@⁠mom== (Мама, Mom) birthday (62) 🥳');
        expect(text).toContain('- ==Day== (Some Day) 🔜');
    });

    it('shows no parentheses for empty or missing aliases', () => {
        const overviewResult = overview([milestone({ aliases: [] })], [milestone({})]);
        const text = formatDailyOverview(overviewResult);

        expect(text).toContain('- ==@⁠x== birthday 🥳');
        expect(text).toContain('- ==@⁠x== birthday 🔜');
    });

    it('escapes markdown and breaks @usernames in the aliases', () => {
        const overviewResult = overview([milestone({ aliases: ['*Bob* @bob'] })], []);
        const text = formatDailyOverview(overviewResult);

        expect(text).toContain('- ==@⁠x== (\\*Bob\\* @⁠bob) birthday 🥳');
    });

    it('escapes markdown characters in the note name', () => {
        const overviewResult = overview([milestone({ fileName: '*Tom* & [Jerry] a==b' })], []);
        const formattedDailyOverview = formatDailyOverview(overviewResult);

        expect(formattedDailyOverview).toContain('- ==\\*Tom\\* & \\[Jerry\\] a\\=\\=b== birthday 🥳');
    });
});
