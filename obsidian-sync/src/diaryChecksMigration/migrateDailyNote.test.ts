import type { DiaryCheck } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import {
    describe, expect, it,
} from 'vitest';

import { migrateDailyNote } from './migrateDailyNote';

function check(notePath: string, name: string, section: DiaryCheck['section']): DiaryCheck {
    return {
        notePath,
        property: `diary_check-${name}`,
        section,
        label: name,
        schedule: null,
        heading: null,
    };
}

// In the order readDiaryChecks returns them; the migration sorts them by section.
const checks = [
    check('habits/🌙 Journal.md', 'journal', 'evening'),
    check('habits/☀️ Shower.md', 'shower', 'morning'),
    check('topics/Blog.md', 'blog_post', 'day'),
    check('people/@friend.md', 'call_friend', 'day'),
];

const note = [
    '',
    '- [x] [[☀️ Shower]] ✅ 2026-11-02',
    '```tasks',
    'not done',
    '```',
    '',
    '---',
    '',
    '- [-] Write [[Blog]] post ❌ 2026-11-03',
    '- [ ] [[@friend|Call a friend]]',
    '',
    '---',
    '',
    'Diary text with [[Blog]].',
    '',
    '---',
    '',
    '- [x] [[habits/🌙 Journal|🌙 Journal]] ✅ 2026-11-03',
    '',
].join('\n');

describe('migrateDailyNote', () => {
    it('moves the checks into frontmatter, morning first, and drops the separator of the evening ones', () => {
        const migration = migrateDailyNote(note, checks);

        expect(migration.status).toBe('changed');
        if (migration.status !== 'changed') {
            return;
        }

        const expected = [
            '---',
            'diary_check-shower: true',
            'diary_check-blog_post: false',
            'diary_check-call_friend:',
            'diary_check-journal: true',
            '---',
            '',
            '```tasks',
            'not done',
            '```',
            '',
            '---',
            '',
            '',
            '---',
            '',
            'Diary text with [[Blog]].',
            '',
        ].join('\n');
        const shapes = migration.converted.map(({ shape }) => shape);

        expect(migration.content).toBe(expected);
        expect(shapes).toEqual([
            '- [x] [[☀️ Shower]] ✅ DATE',
            '- [-] Write [[Blog]] post ❌ DATE',
            '- [ ] [[@friend|Call a friend]]',
            '- [x] [[habits/🌙 Journal|🌙 Journal]] ✅ DATE',
        ]);
        expect(migration.written).toEqual({
            'diary_check-shower': true,
            'diary_check-blog_post': false,
            'diary_check-call_friend': null,
            'diary_check-journal': true,
        });
    });

    it('keeps a value that the note has, fills an empty one and keeps the other properties', () => {
        const withFrontmatter = `---\ntags: [daily]\ndiary_check-shower: false\ndiary_check-journal:\n---\n${note}`;

        const migration = migrateDailyNote(withFrontmatter, checks);

        expect(migration.status).toBe('changed');
        if (migration.status !== 'changed') {
            return;
        }

        expect(migration.content).toMatch(/^---\ntags: \[daily\]\ndiary_check-shower: false\ndiary_check-journal: true\ndiary_check-blog_post: false\ndiary_check-call_friend:\n---\n/u);
        expect(migration.kept).toEqual([
            {
                property: 'diary_check-shower',
                existing: false,
                checkbox: true,
            },
        ]);
    });

    it('leaves tasks and checkboxes without a check note as they are', () => {
        const content = [
            '- [ ] Buy a gift for [[@friend]] 📅 2026-11-05',
            '- [x] [[Some topic]] ✅ 2026-11-05',
            '- [x] Plain task',
            '- [x] [[☀️ Shower]]',
            '',
        ].join('\n');

        const migration = migrateDailyNote(content, checks);

        expect(migration.status).toBe('changed');
        if (migration.status !== 'changed') {
            return;
        }

        const expected = [
            '---',
            'diary_check-shower: true',
            '---',
            '- [ ] Buy a gift for [[@friend]] 📅 2026-11-05',
            '- [x] [[Some topic]] ✅ 2026-11-05',
            '- [x] Plain task',
            '',
        ].join('\n');

        expect(migration.content).toBe(expected);
        expect(migration.otherCheckboxes).toEqual([
            '- [ ] Buy a gift for [[@friend]] 📅 DATE',
            '- [x] [[Some topic]] ✅ DATE',
            '- [x] Plain task',
        ]);
    });

    it('does not change a note without checks', () => {
        const migration = migrateDailyNote('Diary text\n- [x] Plain task\n', checks);

        expect(migration).toEqual({
            status: 'unchanged',
            otherCheckboxes: ['- [x] Plain task'],
        });
    });

    it('skips a note that marks a check twice with different values, or has Windows line endings', () => {
        const twice = migrateDailyNote('- [x] [[☀️ Shower]]\n- [-] [[☀️ Shower]]\n', checks);
        const windows = migrateDailyNote('- [x] [[☀️ Shower]]\r\n', checks);

        expect(twice).toEqual({
            status: 'skipped',
            reason: 'diary_check-shower is marked twice with different values',
        });
        expect(windows.status).toBe('skipped');
    });
});
