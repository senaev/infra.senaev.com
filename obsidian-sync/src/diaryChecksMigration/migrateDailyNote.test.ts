import type { DiaryCheck } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import {
    describe, expect, it,
} from 'vitest';

import {
    createCheckResolver, migrateDailyNote, repeatedTexts, type DailyNoteMigrationInput,
} from './migrateDailyNote';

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
    check('habits/📵 Less (➖input) more (➕output).md', 'less_input', 'evening'),
];
const notePaths = [
    ...checks.map(({ notePath }) => notePath),
    'topics/Some topic.md',
];
const BLOG_LINE = '- [-] Write [[Blog]] post ❌ DATE';

const DEFAULT_INPUT: DailyNoteMigrationInput = {
    checks,
    resolveCheck: createCheckResolver(checks, notePaths),
    acceptedTexts: new Set(['Write [[Blog]] post']),
};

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
        const migration = migrateDailyNote(note, DEFAULT_INPUT);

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
            BLOG_LINE,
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

        const migration = migrateDailyNote(withFrontmatter, DEFAULT_INPUT);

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

    it('leaves tasks, checkboxes without a check note, and check links with text that does not repeat', () => {
        const content = [
            '- [ ] Buy a gift for [[@friend]] 📅 2026-11-05',
            '- [ ] Buy a gift for [[@friend]]',
            '- [x] [[Some topic]] ✅ 2026-11-05',
            '- [x] Plain task',
            '- [x] [[☀️ Shower]]',
            '',
        ].join('\n');

        const migration = migrateDailyNote(content, DEFAULT_INPUT);

        expect(migration.status).toBe('changed');
        if (migration.status !== 'changed') {
            return;
        }

        const expected = [
            '---',
            'diary_check-shower: true',
            '---',
            '- [ ] Buy a gift for [[@friend]] 📅 2026-11-05',
            '- [ ] Buy a gift for [[@friend]]',
            '- [x] [[Some topic]] ✅ 2026-11-05',
            '- [x] Plain task',
            '',
        ].join('\n');

        expect(migration.content).toBe(expected);
        expect(migration.uncertain).toEqual(['Buy a gift for [[@friend]]']);
        expect(migration.otherCheckboxes).toEqual([
            '- [ ] Buy a gift for [[@friend]] 📅 DATE',
            '- [x] [[Some topic]] ✅ DATE',
            '- [x] Plain task',
        ]);
    });

    it('leaves checkboxes inside fenced code blocks', () => {
        const content = [
            '````markdown',
            '- [x] [[☀️ Shower]]',
            '```',
            '- [-] [[☀️ Shower]]',
            '````',
            '~~~',
            '- [ ] [[@friend]]',
            '~~~',
            '- [x] [[☀️ Shower]]',
            '',
        ].join('\n');

        const migration = migrateDailyNote(content, DEFAULT_INPUT);

        expect(migration.status).toBe('changed');
        if (migration.status !== 'changed') {
            return;
        }

        const expected = [
            '---',
            'diary_check-shower: true',
            '---',
            '````markdown',
            '- [x] [[☀️ Shower]]',
            '```',
            '- [-] [[☀️ Shower]]',
            '````',
            '~~~',
            '- [ ] [[@friend]]',
            '~~~',
            '',
        ].join('\n');

        expect(migration.written).toEqual({ 'diary_check-shower': true });
        expect(migration.content).toBe(expected);
    });

    it('converts a check whose note name holds a task field emoji, and leaves a task with one outside the link', () => {
        const content = [
            '- [x] [[📵 Less (➖input) more (➕output)]] ✅ 2026-12-05',
            '- [ ] [[@friend]] 📅 2026-12-06',
            '',
        ].join('\n');

        const migration = migrateDailyNote(content, DEFAULT_INPUT);

        expect(migration.status).toBe('changed');
        if (migration.status !== 'changed') {
            return;
        }

        expect(migration.written).toEqual({ 'diary_check-less_input': true });
        expect(migration.otherCheckboxes).toEqual(['- [ ] [[@friend]] 📅 DATE']);
    });

    it('does not change a note without checks', () => {
        const migration = migrateDailyNote('Diary text\n- [x] Plain task\n', DEFAULT_INPUT);

        expect(migration).toEqual({
            status: 'unchanged',
            otherCheckboxes: ['- [x] Plain task'],
            uncertain: [],
        });
    });

    it('skips a note that marks a check twice with different values, has Windows line endings or unclosed frontmatter', () => {
        const twice = migrateDailyNote('- [x] [[☀️ Shower]]\n- [-] [[☀️ Shower]]\n', DEFAULT_INPUT);
        const windows = migrateDailyNote('- [x] [[☀️ Shower]]\r\n', DEFAULT_INPUT);
        const unclosed = migrateDailyNote('---\ntags: [daily]\n- [x] [[☀️ Shower]]\n', DEFAULT_INPUT);

        expect(twice).toEqual({
            status: 'skipped',
            reason: 'diary_check-shower is marked twice with different values',
        });
        expect(windows.status).toBe('skipped');
        expect(unclosed).toEqual({
            status: 'skipped',
            reason: 'frontmatter without a closing ---',
        });
    });
});

describe('createCheckResolver', () => {
    it('resolves a link with a folder by path, and a bare name only when no other note has it', () => {
        const resolve = createCheckResolver(checks, [
            ...notePaths,
            'archive/Blog.md',
        ]);

        const qualified = resolve('habits/🌙 Journal');
        const fromRoot = resolve('topics/Blog.md');
        const otherFolder = resolve('archive/Blog');
        const ambiguous = resolve('Blog');
        const unique = resolve('@friend');

        expect(qualified?.property).toBe('diary_check-journal');
        expect(fromRoot?.property).toBe('diary_check-blog_post');
        expect(otherFolder).toBeUndefined();
        expect(ambiguous).toBeUndefined();
        expect(unique?.property).toBe('diary_check-call_friend');
    });
});

describe('repeatedTexts', () => {
    it('keeps the texts that appear on enough notes, counting a note once', () => {
        const texts = repeatedTexts([
            [
                'a',
                'a',
                'b',
            ],
            ['a'],
            [
                'a',
                'b',
            ],
        ], 3);

        expect(texts).toEqual(new Set(['a']));
    });
});
