import { readFile } from 'node:fs/promises';

import { hashContent } from 'senaev-utils/src/files/contentHash';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import {
    afterEach, describe, expect, it,
} from 'vitest';

import { createTestVault, type TestVault } from '../createTestVault.test-util';

import { readTool } from './readTool';
import { remindersCreateTool } from './remindersCreateTool';
import { remindersListTool } from './remindersListTool';
import { remindersUpdateTool } from './remindersUpdateTool';

let vault: TestVault | undefined;

async function vaultWith(files: Record<string, string>): Promise<TestVault> {
    vault = await createTestVault(files);

    return vault;
}

afterEach(async () => {
    await vault?.remove();
    vault = undefined;
});

const STREAM = '@senaev/reminders/reminders_stream.md';

describe('remindersListTool', () => {
    it('lists reminders sorted by priority, path and line, and reports unreadable lines', async () => {
        const testVault = await vaultWith({
            'b.md': '- [ ] B one\n- [ ] B urgent ⏫\n',
            'a.md': [
                '---',
                'title: "- [ ] not a reminder"',
                '---',
                '- [x] A done ✅ 2026-10-10',
                '```',
                '- [ ] in code',
                '```',
                '> - [ ] in a callout',
                '- [ ] Call mom 📅 2027-03-00',
                '* [ ] with an asterisk',
                '\t- [ ] nested ^test-block',
                '',
            ].join('\n'),
            '_templates/Daily.md': '- [ ] template reminder\n',
            'plugins/x.md': '- [ ] plugin reminder\n',
        });

        const result = await remindersListTool(testVault.config, {});

        const remindersItems = result.reminders.map((reminder) => `${reminder.path}:${reminder.line} ${reminder.description}`);

        expect(remindersItems).toEqual([
            'b.md:2 B urgent',
            'a.md:4 A done',
            'a.md:11 nested',
            'b.md:1 B one',
        ]);
        expect(result.parseErrors).toEqual({
            count: 1,
            items: [
                {
                    path: 'a.md',
                    line: 9,
                    raw: '- [ ] Call mom 📅 2027-03-00',
                    error: 'invalid due date "2027-03-00"',
                },
            ],
        });
        expect(result.reminders[0]).toEqual({
            path: 'b.md',
            line: 2,
            hash: hashContent('- [ ] B one\n- [ ] B urgent ⏫\n'),
            raw: '- [ ] B urgent ⏫',
            indentation: '',
            blockId: null,
            status: 'open',
            description: 'B urgent',
            source: null,
            priority: 'high',
            dueDate: null,
            closedDate: null,
            recurrence: null,
        });
        expect(result.reminders[2]).toMatchObject({
            indentation: '\t',
            blockId: 'test-block',
        });
    });

    it('filters by status, text, dates, closed dates, priority and folder, and pages', async () => {
        const testVault = await vaultWith({
            'work/w.md': [
                '- [ ] Pay rent 📅 2026-11-01',
                '- [ ] Pay taxes 🔽 📅 2026-12-01',
                '- [x] Buy milk ✅ 2026-10-10',
                '- [-] Buy bread ❌ 2026-10-12',
            ].join('\n'),
            'home.md': '- [ ] Pay electricity\n',
        });

        const listDescriptions = async (args: JsonObject) => (await remindersListTool(testVault.config, args)).reminders.map((reminder) => reminder.description);

        const listDescriptionsResult7 = await listDescriptions({
            status: [
                'done',
                'cancelled',
            ],
        });

        expect(listDescriptionsResult7).toEqual([
            'Buy milk',
            'Buy bread',
        ]);
        const listDescriptionsResult5 = await listDescriptions({ queries: ['pay'] });

        expect(listDescriptionsResult5).toEqual([
            'Pay electricity',
            'Pay rent',
            'Pay taxes',
        ]);
        const listDescriptionsResult6 = await listDescriptions({
            queries: [
                'pay',
                'rent',
            ],
            match: 'all',
        });

        expect(listDescriptionsResult6).toEqual(['Pay rent']);
        const listDescriptionsResult3 = await listDescriptions({
            dueDateFrom: '2026-11-01',
            dueDateTo: '2026-11-15',
        });

        expect(listDescriptionsResult3).toEqual(['Pay rent']);
        const listDescriptionsResult4 = await listDescriptions({ closedFrom: '2026-10-11' });

        expect(listDescriptionsResult4).toEqual(['Buy bread']);
        const listDescriptionsResult2 = await listDescriptions({ priority: ['low'] });

        expect(listDescriptionsResult2).toEqual(['Pay taxes']);
        const listDescriptionsResult = await listDescriptions({ folder: 'work' });

        expect(listDescriptionsResult).toHaveLength(4);

        const page = await remindersListTool(testVault.config, {
            limit: 2,
            offset: 1,
        });

        expect(page).toMatchObject({
            total: 5,
            nextOffset: 3,
        });
        expect(page.reminders).toHaveLength(2);
    });

    it('gives the reminder list of a daily note', async () => {
        const testVault = await vaultWith({
            'periodic/day/2026-10-15.md': '- [ ] diary reminder\n- [x] closed in the diary ✅ 2026-10-15\n- [x] diary checkbox without a date\n',
            'notes.md': [
                '- [ ] overdue 📅 2026-10-01',
                '- [ ] future 📅 2099-01-01',
                '- [ ] undated',
                '- [ ] undated low 🔽',
                '- [x] closed that day ✅ 2026-10-15',
                '- [x] closed another day ✅ 2026-10-14',
            ].join('\n'),
        });

        const past = await remindersListTool(testVault.config, { dailyNote: '2026-10-14' });

        expect(past.dailyNote).toEqual({
            date: '2026-10-14',
            isActive: false,
        });
        const remindersItems2 = past.reminders.map((reminder) => reminder.description);

        expect(remindersItems2).toEqual(['closed another day']);

        // A past note is not active, also when it is the latest one and today's note does not exist.
        const latest = await remindersListTool(testVault.config, { dailyNote: '2026-10-15' });

        expect(latest.dailyNote?.isActive).toBe(false);
        const remindersItems = latest.reminders.map((reminder) => reminder.description);

        expect(remindersItems).toEqual([
            'closed that day',
            'closed in the diary',
        ]);

        const today = await remindersListTool(testVault.config, { dailyNote: 'today' });

        expect(today.dailyNote?.isActive).toBe(true);
        const remindersItems3 = today.reminders.map((reminder) => reminder.description);

        expect(remindersItems3).toEqual([
            'overdue',
            'undated',
            'diary reminder',
        ]);
    });
});

describe('remindersCreateTool', () => {
    it('adds a reminder at the top of reminders_stream.md with a blank line after it', async () => {
        const content = '- [ ] Old reminder 🌱 Alisa\n';
        const testVault = await vaultWith({ [STREAM]: content });

        const result = await remindersCreateTool(testVault.config, {
            path: STREAM,
            expectedHash: hashContent(content),
            afterLine: 0,
            blankLinesAfter: 1,
            description: 'Buy a [[Travel scale]]',
            dueDate: '2026-11-01',
        });

        const written = '- [ ] Buy a [[Travel scale]] 🌱 Agent 📅 2026-11-01\n\n- [ ] Old reminder 🌱 Alisa\n';

        const filePath = testVault.path(STREAM);
        const fileContents = await readFile(filePath, 'utf8');

        expect(fileContents).toBe(written);
        expect(result).toMatchObject({
            path: STREAM,
            hash: hashContent(written),
            nextOccurrence: null,
            reminder: {
                line: 1,
                raw: '- [ ] Buy a [[Travel scale]] 🌱 Agent 📅 2026-11-01',
                source: 'Agent',
                dueDate: '2026-11-01',
                hash: hashContent(written),
            },
        });
        expect(result.diff).toContain('+- [ ] Buy a [[Travel scale]] 🌱 Agent 📅 2026-11-01');
    });

    it('inserts after a line with blank lines around, and allows several writes with the returned hash', async () => {
        const content = '# Title\nText\n\n## Next\n';
        const testVault = await vaultWith({ 'n.md': content });

        const first = await remindersCreateTool(testVault.config, {
            path: 'n.md',
            expectedHash: hashContent(content),
            afterLine: 2,
            blankLinesBefore: 1,
            blankLinesAfter: 1,
            description: 'First',
            source: 'Telegram bot',
            priority: 'highest',
        });

        expect(first.reminder.line).toBe(4);

        await remindersCreateTool(testVault.config, {
            path: 'n.md',
            expectedHash: first.hash,
            afterLine: 4,
            description: 'Second',
            recurrence: 'every week',
            dueDate: '2026-11-02',
        });

        const nPath = testVault.path('n.md');
        const nContents = await readFile(nPath, 'utf8');
        const joinResult = [
            '# Title',
            'Text',
            '',
            '- [ ] First 🌱 Telegram bot 🔺',
            '- [ ] Second 🌱 Agent 🔁 every week 📅 2026-11-02',
            '',
            '',
            '## Next',
            '',
        ].join('\n');

        expect(nContents).toBe(joinResult);
    });

    it('refuses a missing line, a raw block, a stale hash and a bad reminder', async () => {
        const content = '---\na: 1\n---\n```\ncode\n```\n|a|b|\n|-|-|\n|1|2|\n';
        const testVault = await vaultWith({ 'n.md': content });
        const base = {
            path: 'n.md',
            expectedHash: hashContent(content),
            description: 'Reminder',
        };

        for (const afterLine of [
            0,
            1,
            4,
            7,
        ]) {
            const remindersCreateResult2 = remindersCreateTool(testVault.config, {
                ...base,
                afterLine,
            });

            await expect(remindersCreateResult2).rejects.toMatchObject({ code: 'invalid_arguments' });
        }

        const remindersCreateResult = remindersCreateTool(testVault.config, {
            ...base,
            afterLine: 99,
        });

        await expect(remindersCreateResult).rejects.toThrow(/does not exist: the note has 9 lines/u);
        const remindersCreateResult5 = remindersCreateTool(testVault.config, {
            ...base,
            afterLine: 3,
            expectedHash: hashContent('old'),
        });

        await expect(remindersCreateResult5).rejects.toMatchObject({ code: 'conflict' });
        const remindersCreateResult3 = remindersCreateTool(testVault.config, {
            ...base,
            afterLine: 3,
            recurrence: 'every week',
        });

        await expect(remindersCreateResult3).rejects.toThrow(/needs a due date/u);
        const remindersCreateResult4 = remindersCreateTool(testVault.config, {
            ...base,
            path: 'missing.md',
            afterLine: 0,
        });

        await expect(remindersCreateResult4).rejects.toMatchObject({ code: 'not_found' });

        await remindersCreateTool(testVault.config, {
            ...base,
            afterLine: 3,
        });
        const nPath = testVault.path('n.md');
        const nContents = await readFile(nPath, 'utf8');

        expect(nContents).toContain('---\n- [ ] Reminder 🌱 Agent\n```');
    });
});

describe('remindersUpdateTool', () => {
    it('inserts the next occurrence after an unindented Markdown continuation', async () => {
        const content = 'Intro\n- [ ] Reimburse kindergarten 🔁 every 3 months 📅 2026-05-01\nInclude the receipt.\n\nEnd\n';
        const testVault = await vaultWith({ 'w.md': content });

        const result = await remindersUpdateTool(testVault.config, {
            path: 'w.md',
            line: 2,
            expectedHash: hashContent(content),
            changes: {
                status: 'done',
                closedDate: '2026-06-25',
            },
        });

        const wPath = testVault.path('w.md');
        const wContents = await readFile(wPath, 'utf8');
        const joinResult = [
            'Intro',
            '- [x] Reimburse kindergarten 🔁 every 3 months 📅 2026-05-01 ✅ 2026-06-25',
            'Include the receipt.',
            '- [ ] Reimburse kindergarten 🔁 every 3 months 📅 2026-08-01',
            '',
            'End',
            '',
        ].join('\n');

        expect(wContents).toBe(joinResult);
        expect(result.reminder).toMatchObject({
            line: 2,
            indentation: '',
            blockId: null,
            status: 'done',
            closedDate: '2026-06-25',
        });
        expect(result.nextOccurrence).toMatchObject({
            line: 4,
            status: 'open',
            dueDate: '2026-08-01',
        });
    });

    it('sets today as the closed date, clears it on reopen, and applies partial changes', async () => {
        const content = '- [ ] Reminder 🌱 Alisa 📅 2026-11-01\n';
        const testVault = await vaultWith({ 't.md': content });

        const done = await remindersUpdateTool(testVault.config, {
            path: 't.md',
            line: 1,
            expectedHash: hashContent(content),
            changes: {
                status: 'cancelled',
                source: null,
                priority: 'high',
            },
        });

        expect(done.reminder.closedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
        expect(done.reminder.raw).toBe(`- [-] Reminder ⏫ 📅 2026-11-01 ❌ ${done.reminder.closedDate}`);

        const reopened = await remindersUpdateTool(testVault.config, {
            path: 't.md',
            line: 1,
            expectedHash: done.hash,
            changes: {
                status: 'open',
                dueDate: null,
                description: 'Renamed reminder',
            },
        });

        expect(reopened.reminder.raw).toBe('- [ ] Renamed reminder ⏫');
    });

    it('normalizes a nested reminder and keeps its block ID and children when adding the next occurrence', async () => {
        const content = [
            '- Parent',
            '\t- [ ] Plan [[Trip]]  🌱 Agent   📅2026-11-01 ⏫ 🔁 every week ^plan  ',
            '\t  - Child',
            '- Sibling',
            '',
        ].join('\n');
        const testVault = await vaultWith({ 't.md': content });

        const result = await remindersUpdateTool(testVault.config, {
            path: 't.md',
            line: 2,
            expectedHash: hashContent(content),
            changes: {
                status: 'done',
                closedDate: '2026-11-02',
            },
        });

        const path = testVault.path('t.md');
        const actual = await readFile(path, 'utf8');
        const expected = [
            '- Parent',
            '\t- [x] Plan [[Trip]] 🌱 Agent ⏫ 🔁 every week 📅 2026-11-01 ✅ 2026-11-02 ^plan',
            '\t  - Child',
            '\t- [ ] Plan [[Trip]] 🌱 Agent ⏫ 🔁 every week 📅 2026-11-08',
            '- Sibling',
            '',
        ].join('\n');

        expect(actual).toBe(expected);
        expect(result.reminder).toMatchObject({
            line: 2,
            indentation: '\t',
            blockId: 'plan',
        });
        expect(result.nextOccurrence).toMatchObject({
            line: 4,
            indentation: '\t',
            blockId: null,
        });
    });

    it('rejects invalid reminder edits without changing the note', async () => {
        const content = '- [ ] Plan\n\t- [ ] Nested\ntext\n- [ ] Recurring 🔁 every week\n- [ ] Plain\n';
        const testVault = await vaultWith({ 't.md': content });
        const base = {
            path: 't.md',
            expectedHash: hashContent(content),
            changes: { status: 'done' },
        };

        const remindersUpdateResult3 = remindersUpdateTool(testVault.config, {
            ...base,
            line: 3,
        });

        await expect(remindersUpdateResult3).rejects.toThrow('Line 3 is not a reminder');
        const remindersUpdateResult = remindersUpdateTool(testVault.config, {
            ...base,
            line: 4,
        });

        await expect(remindersUpdateResult).rejects.toThrow(/needs a due date/u);
        const remindersUpdateResult2 = remindersUpdateTool(testVault.config, {
            ...base,
            line: 9,
        });

        await expect(remindersUpdateResult2).rejects.toThrow(/does not exist/u);
        const remindersUpdateResult5 = remindersUpdateTool(testVault.config, {
            ...base,
            line: 1,
            changes: { status: null },
        });

        await expect(remindersUpdateResult5).rejects.toThrow(/cannot be null/u);
        const remindersUpdateResult6 = remindersUpdateTool(testVault.config, {
            ...base,
            line: 5,
            changes: { description: 'Plain 📅 2026-01-01' },
        });

        await expect(remindersUpdateResult6).rejects.toThrow(/read back/u);
        const tPath = testVault.path('t.md');
        const tContents = await readFile(tPath, 'utf8');

        expect(tContents).toBe(content);
    });
});

describe('readTool lineNumbers', () => {
    it('numbers the lines of the file, frontmatter included', async () => {
        const testVault = await vaultWith({ 'n.md': '---\na: 1\n---\n# H\ntext\n' });

        const [note] = (await readTool(testVault.config, {
            paths: ['n.md'],
            lineNumbers: true,
        })).notes;

        expect(note?.content).toBe('4: # H\n5: text\n');

        const [section] = (await readTool(testVault.config, {
            paths: ['n.md'],
            section: 'H',
            lineNumbers: true,
        })).notes;

        expect(section?.content).toBe('4: # H\n5: text\n');
    });
});
