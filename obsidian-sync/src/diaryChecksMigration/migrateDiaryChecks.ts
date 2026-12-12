import { readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { DAILY_NOTE_FOLDER, dailyDateFromPath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import type { ReminderNote } from 'senaev-utils/src/obsidianDailyNotes/dailyReminders';
import { hasDiaryCheck, readDiaryChecks } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { replaceFileAtomically } from 'senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite';
import { walkDirectory } from 'senaev-utils/src/utils/fs/walkDirectory/walkDirectory';

import { parseNoteFrontmatter } from '../markdown/parseNoteFrontmatter';
import { IGNORED_DIRECTORIES } from '../telegram-post-sync/ignoredPaths';

import { formatMigrationReport, type NoteResult } from './formatMigrationReport';
import { migrateDailyNote } from './migrateDailyNote';

/**
 * One-off: moves the checkboxes of the daily notes of one month into frontmatter (`migrateDailyNote`).
 * Writes nothing without `--apply`. Notes of today and later are left alone.
 *
 *     node_modules/.bin/tsx src/diaryChecksMigration/migrateDiaryChecks.ts 2026-11 [--apply]
 */

const MONTH = /^\d{4}-\d{2}$/u;

async function main(): Promise<void> {
    const [
        month,
        ...flags
    ] = process.argv.slice(2);
    const apply = flags.includes('--apply');
    const root = process.env.OBSIDIAN_VAULT_PATH;

    if (month === undefined || !MONTH.test(month) || flags.some((flag) => flag !== '--apply')) {
        throw new Error('Usage: migrateDiaryChecks.ts YYYY-MM [--apply]');
    }

    if (root === undefined || root === '') {
        throw new Error('OBSIDIAN_VAULT_PATH is not set');
    }

    const execution = createCommandExecution();
    const { files, errors } = await walkDirectory(root, '', {
        includeFolder: (path) => {
            const folder = posix.basename(path);

            return !IGNORED_DIRECTORIES.has(folder);
        },
        includeFile: (path) => path.endsWith('.md'),
    }, execution);

    if (errors.length > 0) {
        const folders = errors.map(({ path }) => path).join(', ');

        throw new Error(`Could not read folders: ${folders}`);
    }

    const definitions: ReminderNote[] = [];

    for (const path of files.filter((file) => !file.startsWith(DAILY_NOTE_FOLDER))) {
        const absolutePath = join(root, path);
        const content = await readFile(absolutePath, 'utf8');
        let frontmatter: Record<string, unknown> | null;

        try {
            frontmatter = parseNoteFrontmatter(content);
        } catch {
            // A note with broken YAML defines no check: the plugin cannot read it either.
            continue;
        }

        if (frontmatter !== null && hasDiaryCheck(frontmatter)) {
            definitions.push({
                path,
                frontmatter,
            });
        }
    }

    const checks = readDiaryChecks(definitions, (path, property) => {
        throw new Error(`Invalid diary check in ${path}: ${property}`);
    });
    const today = new Date().toISOString().slice(0, 10);
    const results: NoteResult[] = [];

    for (const path of files.sort()) {
        const day = dailyDateFromPath(path);

        if (day === null || !day.startsWith(`${month}-`)) {
            continue;
        }

        if (day >= today) {
            results.push({
                day,
                migration: {
                    status: 'skipped',
                    reason: 'today or later',
                },
            });
            continue;
        }

        const absolutePath = join(root, path);
        const content = await readFile(absolutePath, 'utf8');
        const migration = migrateDailyNote(content, checks);

        if (apply && migration.status === 'changed') {
            await replaceFileAtomically(absolutePath, migration.content);
        }

        results.push({
            day,
            migration,
        });
    }

    const report = formatMigrationReport(month, apply, checks.length, results);

    process.stdout.write(report);
}

main().catch((error: unknown) => {
    process.stderr.write(`${stringifyUnknownError(error)}\n`);
    process.exitCode = 1;
});
