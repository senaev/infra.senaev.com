import { readFile } from 'node:fs/promises';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { dailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import {
    afterEach, describe, expect, it,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { migrateDiaryTrackingProperties, newDiaryTrackingPropertyName } from './migrateDiaryTrackingProperties';

let vault: TestVault | undefined;

afterEach(async () => {
    await vault?.remove();
    vault = undefined;
});

describe('newDiaryTrackingPropertyName', () => {
    it.each([
        [
            'diary_check-cold_shower',
            'diary_check-senaev-cold_shower',
        ],
        [
            'diary_score-how_i_feel',
            'diary_score-senaev-how_i_feel',
        ],
        [
            'telegram_diary_tracking_items_message',
            'telegram_diary_tracking_items_message-senaev',
        ],
    ])('renames %s to %s', (key, expected) => {
        const name = newDiaryTrackingPropertyName(key);

        expect(name).toBe(expected);
    });

    it.each([
        'diary_check-senaev-cold_shower',
        'diary_score-senaev-how_i_feel',
        'telegram_diary_tracking_items_message-senaev',
        'diary_check',
        'diary_check-',
        'tags',
    ])('leaves %s', (key) => {
        const name = newDiaryTrackingPropertyName(key);

        expect(name).toBeUndefined();
    });
});

describe('migrateDiaryTrackingProperties', () => {
    const OLD_NOTE = [
        '---',
        '# a comment of the note',
        'diary_check-cold_shower: true',
        'diary_check-call_mom:',
        'diary_score-how_i_feel: 7',
        `title: ${'a long title '.repeat(10).trim()}`,
        'telegram_diary_tracking_items_message: 77',
        '---',
        '# 2026-12-13',
        '',
        'diary_check-cold_shower: true stays in the text',
        '',
    ].join('\n');
    const NEW_NOTE = OLD_NOTE
        .replace('\ndiary_check-cold_shower:', '\ndiary_check-senaev-cold_shower:')
        .replace('diary_check-call_mom:', 'diary_check-senaev-call_mom:')
        .replace('diary_score-how_i_feel:', 'diary_score-senaev-how_i_feel:')
        .replace('telegram_diary_tracking_items_message:', 'telegram_diary_tracking_items_message-senaev:');
    const ITEM_NOTE = '---\ndiary_check: cold_shower\ndiary_tracking-section: morning\n---\n# Cold shower\n';
    const NOTE_WITHOUT_FRONTMATTER = '# 2026-12-11\n\nJust a record\n';

    it('renames the old properties of the daily notes and changes nothing else', async () => {
        vault = await createTestVault({
            [dailyNotePath('2026-12-13')]: OLD_NOTE,
            [dailyNotePath('2026-12-12')]: NEW_NOTE,
            [dailyNotePath('2026-12-11')]: NOTE_WITHOUT_FRONTMATTER,
            'habits/Cold shower.md': ITEM_NOTE,
        });

        const result = await migrateDiaryTrackingProperties({
            files: vault.config.files,
            execution: createCommandExecution(),
        });

        const paths = [
            dailyNotePath('2026-12-13'),
            dailyNotePath('2026-12-12'),
            dailyNotePath('2026-12-11'),
            'habits/Cold shower.md',
        ];
        const { path: absolutePath } = vault;
        const reads = paths.map((path) => {
            const absolute = absolutePath(path);

            return readFile(absolute, 'utf8');
        });
        const contents = await Promise.all(reads);

        expect(result).toEqual({
            migrated: 1,
            failed: 0,
        });
        expect(contents).toEqual([
            NEW_NOTE,
            NEW_NOTE,
            NOTE_WITHOUT_FRONTMATTER,
            ITEM_NOTE,
        ]);
    });

    it('keeps one property of a repeated or doubly named key: the last value, a new name over an old one unless empty', async () => {
        const merged = [
            '---',
            'diary_check-senaev-cold_shower: true',
            'diary_check-cold_shower:',
            'diary_score-senaev-how_i_feel:',
            'diary_score-how_i_feel: 7',
            'diary_check-senaev-call_mom: false',
            'diary_check-call_mom: true',
            'diary_check-full_body_exercises: false',
            'diary_check-full_body_exercises: true',
            '---',
            '',
        ].join('\n');

        vault = await createTestVault({ [dailyNotePath('2026-12-13')]: merged });
        await migrateDiaryTrackingProperties({
            files: vault.config.files,
            execution: createCommandExecution(),
        });

        const path = dailyNotePath('2026-12-13');
        const absolute = vault.path(path);
        const content = await readFile(absolute, 'utf8');
        const expected = [
            '---',
            'diary_check-senaev-cold_shower: true',
            'diary_score-senaev-how_i_feel: 7',
            'diary_check-senaev-call_mom: false',
            'diary_check-senaev-full_body_exercises: true',
            '---',
            '',
        ].join('\n');

        expect(content).toBe(expected);
    });

    it('writes nothing the second time', async () => {
        vault = await createTestVault({ [dailyNotePath('2026-12-13')]: OLD_NOTE });
        const { files } = vault.config;

        await migrateDiaryTrackingProperties({
            files,
            execution: createCommandExecution(),
        });
        const again = await migrateDiaryTrackingProperties({
            files,
            execution: createCommandExecution(),
        });

        expect(again).toEqual({
            migrated: 0,
            failed: 0,
        });
    });
});
