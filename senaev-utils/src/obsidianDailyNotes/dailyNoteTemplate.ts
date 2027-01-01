import {
    DATE_STRING_PATTERN, type DateString, isDateString,
} from '../types/Time/DateString/DateString';

import type { ReminderNote, ReminderSource } from './dailyReminders';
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

/** The vault-relative path of the daily note of a day, e.g. `periodic/day/2026-08-01.md`. */
export function dailyNotePath(day: DateString): string {
    if (!isDateString(day)) {
        throw new Error(`Invalid daily note date: ${day}`);
    }

    return `${DAILY_NOTE_FOLDER}${day}.md`;
}

const DAILY_NOTE_FILE_NAME = new RegExp(`^(${DATE_STRING_PATTERN.source})\\.md$`, 'u');

/** Only direct children of the daily folder are daily notes. */
export function dailyDateFromPath(path: string): string | null {
    if (!path.startsWith(DAILY_NOTE_FOLDER)) {
        return null;
    }

    const slice2 = path.slice(DAILY_NOTE_FOLDER.length);
    const match = DAILY_NOTE_FILE_NAME.exec(slice2);

    if (match?.[1] !== undefined && isDateString(match[1])) {
        return match[1];
    }

    return null;
}

export function isDailyNotePath(path: string): boolean {
    return dailyDateFromPath(path) !== null;
}

/**
 * Clicking an unresolved `[[YYYY-MM-DD]]` link creates the note in the vault root.
 * Returns the daily-folder path such a note belongs to, or `null` for any other path.
 */
export function dailyNotePathForRootNote(path: string): string | null {
    const match = DAILY_NOTE_FILE_NAME.exec(path);

    if (match?.[1] !== undefined && isDateString(match[1])) {
        return `${DAILY_NOTE_FOLDER}${match[1]}.md`;
    }

    return null;
}

/** Whether a note's frontmatter adds something to a new daily note: a diary check or a diary score. */
export function definesDailyNoteContent(frontmatter: ReminderNote['frontmatter']): boolean {
    return hasDiaryCheck(frontmatter) || hasDiaryScore(frontmatter);
}

/**
 * The properties that a new daily note of `day` starts with, empty: the habits that their schedule
 * expects that day, morning first, then day, then evening, and then every diary score, in its order.
 */
function readTemplateProperties(day: DateString, source: ReminderSource): string[] {
    const onInvalid = (path: string, property: string): void => source.onInvalidReminder?.(path, property);
    const habitProperties = readDiaryChecks(source.notes, onInvalid)
        .filter((habit) => diaryCheckOccursOn(habit, day))
        .sort((left, right) => DIARY_CHECK_SECTIONS.indexOf(left.section) - DIARY_CHECK_SECTIONS.indexOf(right.section))
        .map(({ property }) => property);
    const scoreProperties = readDiaryScores(source.notes, onInvalid).map(({ property }) => property);

    return [
        ...habitProperties,
        ...scoreProperties,
    ];
}

/**
 * A new daily note: only the empty frontmatter properties of its habits and diary scores, which the
 * plugin shows as switches and selectors. The text below them is the diary, so the template adds none.
 * Without habits and scores the note is empty.
 */
export function renderDailyNote(day: DateString, source: ReminderSource): string {
    if (!isDateString(day)) {
        throw new Error(`Invalid daily note date: ${day}`);
    }

    const properties = readTemplateProperties(day, source);

    if (properties.length === 0) {
        return '';
    }

    const lines = properties.map((property) => `${property}:\n`).join('');

    return `---\n${lines}---\n`;
}

/** Whether the note at `path` is a daily note that nothing was written to yet, so the template can fill it. */
export function isBlankDailyNote(path: string, content: string): boolean {
    return isDailyNotePath(path) && content.trim() === '';
}

/**
 * Pure transformation of a daily note at `path`: a blank note gets the template. Any other content,
 * also only frontmatter, and any path that is not a daily note, is returned unchanged: a property that
 * the owner removed does not come back, and existing text is never replaced.
 */
export function initializeDailyNote(path: string, content: string, source: ReminderSource): string {
    const day = dailyDateFromPath(path);

    if (day === null || !isBlankDailyNote(path, content)) {
        return content;
    }

    return renderDailyNote(day, source);
}
