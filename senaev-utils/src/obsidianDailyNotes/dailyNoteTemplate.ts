import { isIsoDay } from '../obsidianReminders/isoDay';
import { isString } from '../utils/String/isString';

import {
    type ReminderNote, type ReminderSource, hasReminder, renderReminders,
} from './dailyReminders';
import {
    DIARY_CHECK_SECTIONS, diaryCheckOccursOn, hasDiaryCheck, readDiaryChecks,
} from './diaryChecks';
import { hasDiaryScore, readDiaryScores } from './diaryScores';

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

/** A string with a strict `YYYY-MM-DD` of a day that exists, e.g. `2026-08-01` but not `2026-02-30`. */
export function isDailyNoteDate(value: unknown): value is string {
    return isString(value) && isIsoDay(value);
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

/** Whether a note's frontmatter adds something to a new daily note: a reminder, a diary check or a diary score. */
export function definesDailyNoteContent(frontmatter: ReminderNote['frontmatter']): boolean {
    return hasReminder(frontmatter) || hasDiaryCheck(frontmatter) || hasDiaryScore(frontmatter);
}

/**
 * The properties that a new daily note of `day` starts with, empty: the habits that their schedule
 * expects that day, morning first, then day, then evening, and then every diary score, in its order.
 * The paths of all habit notes, with an ended schedule too, so their reminders, which the habits
 * replace, are not written as checkboxes.
 */
function readTemplateProperties(day: string, source: ReminderSource): { properties: string[]; habitPaths: ReadonlySet<string> } {
    const onInvalid = (path: string, property: string): void => source.onInvalidReminder?.(path, property);
    const habits = readDiaryChecks(source.notes, onInvalid);
    const habitProperties = habits
        .filter((habit) => diaryCheckOccursOn(habit, day))
        .sort((left, right) => DIARY_CHECK_SECTIONS.indexOf(left.section) - DIARY_CHECK_SECTIONS.indexOf(right.section))
        .map(({ property }) => property);
    const scoreProperties = readDiaryScores(source.notes, onInvalid).map(({ property }) => property);
    const paths = habits.map(({ notePath }) => notePath);

    return {
        properties: [
            ...habitProperties,
            ...scoreProperties,
        ],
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

${renderReminders(day, 'day', withoutHabits, path)}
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
 * The complete editable daily note; headers and footers remain plugin widgets. The habits and the
 * diary scores are empty frontmatter properties, which the plugin shows as switches and selectors; the other reminders
 * are checkboxes.
 */
export function renderDailyNote(day: string, reminders: ReminderSource = { notes: [] }): string {
    const { properties, habitPaths } = readTemplateProperties(day, reminders);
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
        const { properties, habitPaths } = readTemplateProperties(day, source);

        return `${addEmptyProperties(frontmatter[1], properties)}\n${renderDailyNoteBody(day, source, habitPaths)}`;
    }

    return content;
}

const DASH_LINE = /^---[ \t]*$/u;
const CODE_FENCE = /^ {0,3}(`{3,}|~{3,})/u;

/**
 * The line (0-based) that the day habits of a daily note are shown below: the first thematic break
 * (`---` after an empty line) of the body, which the template puts after the reminders query, where
 * the day reminders were. `null` when the note has none, e.g. an old note or one edited by hand.
 */
export function dailyNoteDayChecksLine(content: string): number | null {
    const lines = content.split(/\r?\n/u);
    let start = 0;

    if (DASH_LINE.test(lines[0] ?? '')) {
        const closing = lines.findIndex((line, index) => index > 0 && DASH_LINE.test(line));

        start = closing === -1 ? lines.length : closing + 1;
    }

    // A `---` inside a fenced code block is code, not a break: track the open fence (``` or ~~~).
    let fence: string | null = null;

    for (let index = start; index < lines.length; index++) {
        const line = lines[index] ?? '';
        const marker = CODE_FENCE.exec(line)?.[1];

        if (marker !== undefined) {
            if (fence === null) {
                fence = marker;
            } else if (marker[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) {
                fence = null;
            }

            continue;
        }

        const previous = index === start ? '' : lines[index - 1] ?? '';

        if (fence === null && DASH_LINE.test(line) && previous.trim() === '') {
            return index;
        }
    }

    return null;
}
