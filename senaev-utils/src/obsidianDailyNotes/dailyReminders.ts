import type { JsonObject } from '../types/Object/JsonObject';

export type ReminderNote = {
    path: string;
    frontmatter: Readonly<JsonObject>;
};

export type ReminderSource = {
    notes: readonly ReminderNote[];
    /** Called when a habit or a diary score is skipped because one of its properties is invalid. */
    onInvalidReminder?: (path: string, property: string) => void;
};

const MACRO = /\{\{([^{}]*)\}\}/gu;

/**
 * Expands the macros of a heading template, e.g. `{{day}}` to `2026-11-25`.
 * Returns undefined when the template has an unknown macro or the result is not a valid heading link.
 */
export function expandReminderHeading(template: string, day: string): string | undefined {
    const macros: Readonly<Record<string, string>> = { day };
    let valid = true;
    const heading = template.replace(MACRO, (_, name: string) => {
        const value = macros[name.trim()];

        if (value === undefined) {
            valid = false;
        }

        return value ?? '';
    }).trim();

    if (valid && heading && !/[[\]|#^{}\r\n]/u.test(heading)) {
        return heading;
    }

    return undefined;
}

/** The name of a note without its folder and `.md`: `wiki/Gym.md` gives `Gym`. */
export function noteName(path: string): string {
    return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
}
