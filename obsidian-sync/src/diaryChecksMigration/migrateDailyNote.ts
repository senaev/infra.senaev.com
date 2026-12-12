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
/** The first wikilink: its target, then the optional `#heading` and `|label`. */
const FIRST_LINK = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/u;
const ANY_LINK = /\[\[[^\]]*\]\]/gu;
const DASH_LINE = /^---[ \t]*$/u;
const FENCE = /^ {0,3}(`{3,}|~{3,})/u;
const DATE = /\d{4}-\d{2}-\d{2}/gu;

/** The check whose note a link target points at, or `undefined` when it is none or not certain. */
export type CheckResolver = (target: string) => DiaryCheck | undefined;

function withoutExtension(path: string): string {
    return path.trim().replace(/\.md$/iu, '')
        .toLowerCase();
}

/** The note name of a path, as a bare link writes it: `habits/Shower.md` gives `shower`. */
function nameOf(path: string): string {
    const bare = withoutExtension(path);

    return posix.basename(bare);
}

/**
 * Resolves a link target to a check: a target with a folder by the path of the check note, a bare
 * name only when no other note of the vault (`notePaths`) has that name, as Obsidian would link it.
 */
export function createCheckResolver(checks: readonly DiaryCheck[], notePaths: readonly string[]): CheckResolver {
    const nameCounts = new Map<string, number>();

    for (const path of notePaths) {
        const name = nameOf(path);

        nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
    }

    return (target) => {
        const wanted = withoutExtension(target);

        if (wanted.includes('/')) {
            const matches = checks.filter((check) => {
                const path = withoutExtension(check.notePath);

                return path === wanted || path.endsWith(`/${wanted}`);
            });

            return matches.length === 1 ? matches[0] : undefined;
        }

        if (nameCounts.get(wanted) !== 1) {
            return undefined;
        }

        return checks.find((check) => nameOf(check.notePath) === wanted);
    };
}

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
        /** Texts of lines with a check link and other text that are not in `acceptedTexts`, left as they are. */
        uncertain: string[];
    }
    | { status: 'unchanged'; otherCheckboxes: string[]; uncertain: string[] }
    | { status: 'skipped'; reason: string };

export type DailyNoteMigrationInput = {
    /** In the order of readDiaryChecks: the properties are written in it, morning first. */
    checks: readonly DiaryCheck[];
    resolveCheck: CheckResolver;
    /**
     * Texts (after the checkbox, without the ✅/❌ date, other dates as `DATE`) of the lines with other
     * text around the check link, such as `Call [[Someone]]`, that are checks: a reminder repeats its
     * text, while a task with the same link, `Buy a gift for [[Someone]]`, does not. A line that is only
     * the link is always a check.
     */
    acceptedTexts: ReadonlySet<string>;
};

/** The texts that `uncertainByNote`, the uncertain texts of each note, has on at least `minNotes` notes. */
export function repeatedTexts(uncertainByNote: readonly (readonly string[])[], minNotes: number): Set<string> {
    const counts = new Map<string, number>();

    for (const texts of uncertainByNote) {
        for (const text of new Set(texts)) {
            counts.set(text, (counts.get(text) ?? 0) + 1);
        }
    }

    return new Set([...counts].filter(([
        , count,
    ]) => count >= minNotes).map(([text]) => text));
}

function checkboxValue(mark: string): DiaryCheckValue {
    if (mark === ' ') {
        return null;
    }

    return mark !== '-';
}

/** The check that a checkbox line marks: the one whose note its first link points at. */
function findCheck(text: string, resolveCheck: CheckResolver): { check: DiaryCheck; onlyLink: boolean } | undefined {
    // Only outside the links: a note name can hold the same emoji, as `[[📵 More (➕output)]]` does.
    const outsideLinks = text.replaceAll(ANY_LINK, '');

    if (TASK_FIELD.test(outsideLinks)) {
        return undefined;
    }

    const link = FIRST_LINK.exec(text);
    const target = link?.[1];
    const check = target === undefined ? undefined : resolveCheck(target);

    if (link === null || check === undefined) {
        return undefined;
    }

    return {
        check,
        onlyLink: text.trim() === link[0],
    };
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

/** For each line, whether it is inside a fenced code block, fences included: its checkboxes are examples or queries. */
function fencedLines(lines: readonly string[]): boolean[] {
    let opening: string | null = null;

    return lines.map((line) => {
        const fence = FENCE.exec(line)?.[1];

        if (opening === null) {
            if (fence !== undefined) {
                opening = fence;
            }

            return opening !== null;
        }

        // A closing fence is only the fence, of the same character and at least as long as the opening one.
        const closes = fence !== undefined && line.trim() === fence;

        if (closes && fence.startsWith(opening[0] ?? '') && fence.length >= opening.length) {
            opening = null;
        }

        return true;
    });
}

export function migrateDailyNote(content: string, {
    checks, resolveCheck, acceptedTexts,
}: DailyNoteMigrationInput): DailyNoteMigration {
    if (content.includes('\r')) {
        return {
            status: 'skipped',
            reason: 'Windows line endings',
        };
    }

    const { frontmatter: raw, body } = stripFrontmatter(content);

    if (content.startsWith('---\n') && body === content) {
        return {
            status: 'skipped',
            reason: 'frontmatter without a closing ---',
        };
    }

    const lines = body.split('\n');
    const fenced = fencedLines(lines);
    const lastSeparator = lines.findLastIndex((line, index) => !fenced[index] && DASH_LINE.test(line));
    const found = new Map<string, Found>();
    const converted: ConvertedLine[] = [];
    const otherCheckboxes: string[] = [];
    const uncertain: string[] = [];
    const remaining: string[] = [];
    let removedAfterLastSeparator = false;

    for (const [
        index,
        line,
    ] of lines.entries()) {
        const match = fenced[index] ? null : CHECKBOX.exec(line);

        if (match === null) {
            remaining.push(line);
            continue;
        }

        const shape = shapeOf(line);
        const [
            , mark,
            lineText = '',
        ] = match;
        const result = findCheck(lineText, resolveCheck);

        if (result === undefined || mark === undefined) {
            otherCheckboxes.push(shape);
            remaining.push(line);
            continue;
        }

        // The text alone, so that `[x] Call [[Someone]] ✅ …` and `[-] Call [[Someone]] ❌ …` count together.
        const text = lineText.replaceAll(DATE, 'DATE');

        if (!result.onlyLink && !acceptedTexts.has(text)) {
            uncertain.push(text);
            remaining.push(line);
            continue;
        }

        const { check } = result;
        const value = checkboxValue(mark);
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
            shape,
            property: check.property,
        });
        removedAfterLastSeparator ||= index > lastSeparator;
    }

    if (converted.length === 0) {
        return {
            status: 'unchanged',
            otherCheckboxes,
            uncertain,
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
        uncertain,
    };
}
