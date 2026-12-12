import { isIsoDay } from '../obsidianReminders/isoDay';

import {
    type ReminderNote, type ReminderSource, hasReminder, renderReminders,
} from './dailyReminders';
import {
    type DailyHabitSection, hasDailyHabit, readDailyHabits,
} from './dailyHabits';

/**
 * The daily note template of the owner's vault. Shared by the senaev-personal-tools Obsidian
 * plugin, which fills a new daily note in the app, and obsidian-sync, which creates a missing
 * daily note before it writes a diary record into it. Both must create the same note.
 */

/** Vault-root folder that the daily notes live in, one `YYYY-MM-DD.md` file per day. */
export const DAILY_NOTE_FOLDER = 'periodic/day/';

/**
 * A line of its own in a daily note: new diary records go right above it, so the records
 * of a day stay in the order they were written. The template puts it at the end of the diary block.
 */
export const DIARY_RECORD_MARKER = '⬆️ Daily Note ⬆️';

/** A strict `YYYY-MM-DD` of a day that exists, e.g. `2026-08-01` but not `2026-02-30`. */
export function isDailyNoteDate(value: string): boolean {
    return isIsoDay(value);
}

/** The vault-relative path of the daily note of a day, e.g. `periodic/day/2026-08-01.md`. */
export function dailyNotePath(day: string): string {
    if (!isDailyNoteDate(day)) {
        throw new Error(`Invalid daily note date: ${day}`);
    }

    return `${DAILY_NOTE_FOLDER}${day}.md`;
}

const DAILY_NOTE_FILE_NAME = /^(\d{4}-\d{2}-\d{2})\.md$/;

/** Only direct children of the daily folder are daily notes. */
export function dailyDateFromPath(path: string): string | null {
    if (!path.startsWith(DAILY_NOTE_FOLDER)) {
        return null;
    }

    const slice2 = path.slice(DAILY_NOTE_FOLDER.length);
    const match = DAILY_NOTE_FILE_NAME.exec(slice2);

    return match?.[1] !== undefined && isDailyNoteDate(match[1]) ? match[1] : null;
}

/**
 * Clicking an unresolved `[[YYYY-MM-DD]]` link creates the note in the vault root.
 * Returns the daily-folder path such a note belongs to, or `null` for any other path.
 */
export function dailyNotePathForRootNote(path: string): string | null {
    const match = DAILY_NOTE_FILE_NAME.exec(path);

    return match?.[1] !== undefined && isDailyNoteDate(match[1]) ? `${DAILY_NOTE_FOLDER}${match[1]}.md` : null;
}

/** Whether a note's frontmatter adds something to a new daily note: a reminder or a daily habit. */
export function definesDailyNoteContent(frontmatter: ReminderNote['frontmatter']): boolean {
    return hasReminder(frontmatter) || hasDailyHabit(frontmatter);
}

const SECTION_ORDER: readonly DailyHabitSection[] = [
    'morning',
    'evening',
];

/**
 * The properties of the habits that a new daily note starts with, empty: the active habits, morning
 * first. The paths of all habit notes, retired ones too, so their morning and evening reminders,
 * which the habits replace, are not written as checkboxes.
 */
function readTemplateHabits(source: ReminderSource): { properties: string[]; habitPaths: ReadonlySet<string> } {
    const habits = readDailyHabits(source.notes, (path, property) => source.onInvalidReminder?.(path, property));
    const properties = habits
        .filter(({ retired }) => !retired)
        .sort((left, right) => SECTION_ORDER.indexOf(left.section) - SECTION_ORDER.indexOf(right.section))
        .map(({ property }) => property);
    const paths = habits.map(({ notePath }) => notePath);

    return {
        properties,
        habitPaths: new Set(paths),
    };
}

/** The body of a new daily note, without frontmatter. */
function renderDailyNoteBody(day: string, source: ReminderSource, habitPaths: ReadonlySet<string>): string {
    const path = dailyNotePath(day);
    const withoutHabits: ReminderSource = {
        ...source,
        notes: source.notes.filter((note) => !habitPaths.has(note.path)),
    };
    const evening = renderReminders(day, 'evening', withoutHabits, path);
    const eveningSection = evening === '' ? '' : `\n---\n\n${evening}`;

    return `
${renderReminders(day, 'morning', withoutHabits, path)}\`\`\`tasks
filter by function window.senaevPersonalTools.filterRemindersForDaily({task, query})
sort by function window.senaevPersonalTools.sortKeyForDaily({task})
\`\`\`

---

${renderReminders(day, 'day', source, path)}
---

${DIARY_RECORD_MARKER}
${eveningSection}`;
}

/**
 * Adds `property:` lines, with empty values, for each of `properties` that the frontmatter block
 * (`---` … `---`) does not have yet, right before its closing line.
 */
function addEmptyProperties(frontmatter: string, properties: readonly string[]): string {
    // A key can be quoted in YAML: `shower:`, `"shower":` and `'shower':` are the same property.
    const missing = properties.filter((property) => !new RegExp(`^(?:${property}|"${property}"|'${property}')[ \\t]*:`, 'mu').test(frontmatter));

    if (missing.length === 0) {
        return frontmatter;
    }

    const closing = frontmatter.lastIndexOf('---');
    const lines = missing.map((property) => `${property}:\n`).join('');

    return `${frontmatter.slice(0, closing)}${lines}${frontmatter.slice(closing)}`;
}

/**
 * The complete editable daily note; headers and footers remain plugin widgets. The morning and evening
 * habits are empty frontmatter properties, which the plugin shows as switches; the other reminders
 * are checkboxes.
 */
export function renderDailyNote(day: string, reminders: ReminderSource = { notes: [] }): string {
    const { properties, habitPaths } = readTemplateHabits(reminders);
    const body = renderDailyNoteBody(day, reminders, habitPaths);

    return properties.length === 0 ? body : `${addEmptyProperties('---\n---\n', properties)}${body}`;
}

const FRONTMATTER = /^(---\r?\n(?:[\s\S]*?\r?\n)?---(?:\r?\n|$))([\s\S]*)$/;

/**
 * Pure, idempotent transformation of a daily note at `path`: a blank note and a note with only
 * frontmatter get the template. Any other content, and any path that is not a daily note, is returned
 * unchanged, so existing user text is never replaced.
 */
export function initializeDailyNote(path: string, content: string, reminders?: ReminderSource): string {
    const day = dailyDateFromPath(path);

    if (day === null) {
        return content;
    }

    if (content.trim() === '') {
        return renderDailyNote(day, reminders);
    }

    const frontmatter = FRONTMATTER.exec(content);

    if (frontmatter?.[1] !== undefined && frontmatter[2]?.trim() === '') {
        const source = reminders ?? { notes: [] };
        const { properties, habitPaths } = readTemplateHabits(source);

        return `${addEmptyProperties(frontmatter[1], properties)}\n${renderDailyNoteBody(day, source, habitPaths)}`;
    }

    return content;
}
