import { posix } from 'node:path';

import { isBoolean } from 'senaev-utils/src/types/Boolean';
import { stripFrontmatter } from 'senaev-utils/src/obsidianNotes/stripFrontmatter';
import {
    DIARY_CHECK_SECTIONS, type DiaryCheck, type DiaryCheckValue,
} from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { parseDocument } from 'yaml';

/**
 * One-off migration of the morning, day and evening checkboxes of a daily note into its frontmatter:
 * `- [x]` becomes `true`, `- [-]` `false` and `- [ ]` an empty property. The ✅/❌ date is dropped.
 */

/** A checkbox line, with the ✅/❌ date that the Tasks plugin adds when it is marked. */
const CHECKBOX = /^- \[([ xX-])\] (.+?)(?: [✅❌] \d{4}-\d{2}-\d{2})?[ \t]*$/u;
/** Tasks plugin fields other than the done or cancelled date: such a line is a task, not a check. */
const TASK_FIELD = /[📅⏳🛫🔁➕⏫🔼🔽⏬🆔⛔✅❌]/u;
const FIRST_LINK = /\[\[([^\]|#]+)/u;
const DASH_LINE = /^---[ \t]*$/u;
const DATE = /\d{4}-\d{2}-\d{2}/gu;

export type ConvertedLine = {
    /** The line with its dates replaced by `DATE`, so the same check on other days reads the same. */
    shape: string;
    property: string;
};

export type DailyNoteMigration =
    | {
        status: 'changed';
        content: string;
        converted: ConvertedLine[];
        /** The properties written, with their values; the ones the note already had are not here. */
        written: Record<string, DiaryCheckValue>;
        /** Properties whose value the note already had, and the checkbox value that it kept instead. */
        kept: KeptValue[];
        /** Checkbox lines that are not checks, left as they are. */
        otherCheckboxes: string[];
    }
    | { status: 'unchanged'; otherCheckboxes: string[] }
    | { status: 'skipped'; reason: string };

function checkboxValue(mark: string): DiaryCheckValue {
    if (mark === ' ') {
        return null;
    }

    return mark !== '-';
}

/** The check that a checkbox line marks: the one whose note its first link points at. */
function findCheck(text: string, checksByName: ReadonlyMap<string, DiaryCheck>): DiaryCheck | undefined {
    if (TASK_FIELD.test(text)) {
        return undefined;
    }

    const target = FIRST_LINK.exec(text)?.[1];

    if (target === undefined) {
        return undefined;
    }

    const trimmed = target.trim();
    const fileName = posix.basename(trimmed);
    const name = fileName.replace(/\.md$/iu, '').toLowerCase();

    return checksByName.get(name);
}

function shapeOf(line: string): string {
    return line.replaceAll(DATE, 'DATE');
}

/** Removes the `---` that only separated the evening checkboxes, now that nothing follows it. */
function dropTrailingSeparator(lines: readonly string[], removedAfterLastSeparator: boolean): string[] {
    const trimmed = [...lines];

    while (trimmed.length > 0 && trimmed[trimmed.length - 1]?.trim() === '') {
        trimmed.pop();
    }

    if (removedAfterLastSeparator && DASH_LINE.test(trimmed[trimmed.length - 1] ?? '')) {
        trimmed.pop();

        while (trimmed.length > 0 && trimmed[trimmed.length - 1]?.trim() === '') {
            trimmed.pop();
        }
    }

    return [
        ...trimmed,
        '',
    ];
}

type Found = { check: DiaryCheck; value: DiaryCheckValue };

type KeptValue = { property: string; existing: unknown; checkbox: DiaryCheckValue };

/**
 * Writes `found` into the frontmatter `raw`: a property the note has keeps its value, unless it is
 * empty and the checkbox is marked. `block` is the new frontmatter block, or `null` when nothing is written.
 */
function mergeFrontmatter(
    raw: string,
    found: readonly Found[]
): { block: string | null; written: Record<string, DiaryCheckValue>; kept: KeptValue[] } {
    const document = parseDocument(raw, { uniqueKeys: false });

    if (document.errors.length > 0) {
        throw new Error(`The frontmatter is not valid YAML: ${document.errors[0]?.message ?? ''}`);
    }

    const existing: unknown = document.toJS() ?? {};

    if (!isObject(existing)) {
        throw new Error('The frontmatter is not a set of properties');
    }

    const written: Record<string, DiaryCheckValue> = {};
    const kept: KeptValue[] = [];

    for (const { check, value } of found) {
        const current = existing[check.property];
        const has = Object.prototype.hasOwnProperty.call(existing, check.property);

        if (has && (isBoolean(current) || value === null)) {
            if (current !== value) {
                kept.push({
                    property: check.property,
                    existing: current,
                    checkbox: value,
                });
            }

            continue;
        }

        document.set(check.property, value);
        written[check.property] = value;
    }

    // Formatted as Obsidian writes it: `name:` for an empty property, `[a, b]` lists, long values on one line.
    const block = Object.keys(written).length === 0
        ? null
        : `---\n${document.toString({
            nullStr: '',
            lineWidth: 0,
            flowCollectionPadding: false,
        })}---\n`;

    return {
        block,
        written,
        kept,
    };
}

/** Morning first, then day, then evening, each in the order of the checks. */
function sortFound(found: readonly Found[], checks: readonly DiaryCheck[]): Found[] {
    const rank = (check: DiaryCheck): number => DIARY_CHECK_SECTIONS.indexOf(check.section) * checks.length + checks.indexOf(check);

    return [...found].sort((left, right) => rank(left.check) - rank(right.check));
}

export function migrateDailyNote(content: string, checks: readonly DiaryCheck[]): DailyNoteMigration {
    if (content.includes('\r')) {
        return {
            status: 'skipped',
            reason: 'Windows line endings',
        };
    }

    const checksByName = new Map(checks.map((check) => [
        posix.basename(check.notePath, '.md').toLowerCase(),
        check,
    ]));
    const { frontmatter: raw, body } = stripFrontmatter(content);
    const lines = body.split('\n');
    const lastSeparator = lines.findLastIndex((line) => DASH_LINE.test(line));
    const found = new Map<string, Found>();
    const converted: ConvertedLine[] = [];
    const otherCheckboxes: string[] = [];
    const remaining: string[] = [];
    let removedAfterLastSeparator = false;

    for (const [
        index,
        line,
    ] of lines.entries()) {
        const match = CHECKBOX.exec(line);
        const check = match?.[2] === undefined ? undefined : findCheck(match[2], checksByName);

        if (match === null) {
            remaining.push(line);
            continue;
        }

        if (check === undefined || match[1] === undefined) {
            const shape = shapeOf(line);

            otherCheckboxes.push(shape);
            remaining.push(line);
            continue;
        }

        const value = checkboxValue(match[1]);
        const previous = found.get(check.property);

        if (previous !== undefined && previous.value !== value) {
            return {
                status: 'skipped',
                reason: `${check.property} is marked twice with different values`,
            };
        }

        found.set(check.property, {
            check,
            value,
        });
        converted.push({
            shape: shapeOf(line),
            property: check.property,
        });
        removedAfterLastSeparator ||= index > lastSeparator;
    }

    if (converted.length === 0) {
        return {
            status: 'unchanged',
            otherCheckboxes,
        };
    }

    let merged: ReturnType<typeof mergeFrontmatter>;

    try {
        const sorted = sortFound([...found.values()], checks);

        merged = mergeFrontmatter(raw, sorted);
    } catch (error) {
        return {
            status: 'skipped',
            reason: stringifyUnknownError(error),
        };
    }

    const originalBlock = content.slice(0, content.length - body.length);
    const newBody = dropTrailingSeparator(remaining, removedAfterLastSeparator).join('\n');

    return {
        status: 'changed',
        content: `${merged.block ?? originalBlock}${newBody}`,
        converted,
        written: merged.written,
        kept: merged.kept,
        otherCheckboxes,
    };
}
