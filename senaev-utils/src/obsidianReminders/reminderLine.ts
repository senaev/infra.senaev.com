import {
    DATE_STRING_PATTERN, type DateString, isDateString,
} from '../types/Time/DateString/DateString';
import { filterObject } from '../utils/Object/filterObject/filterObject';
import { getObjectValues } from '../utils/Object/getObjectValues';

import { validateRecurrence } from './reminderRecurrence';
import { applyReminderChanges, getNextReminderOccurrence } from './reminderStatusChange';

// A reminder line in the emoji format of the Obsidian Tasks plugin, e.g.
// `- [ ] Reimburse mobile phone 🌱 Agent ⏫ 🔁 every month 📅 2026-11-01`.
// The parser reads the fields used in the vault from the end of the line.

export const REMINDER_STATUSES = [
    'open',
    'done',
    'cancelled',
] as const;

export type ReminderStatus = typeof REMINDER_STATUSES[number];

/** From the highest to the lowest, as the Tasks plugin numbers them (0 to 5). */
export const REMINDER_PRIORITIES = [
    'highest',
    'high',
    'medium',
    'normal',
    'low',
    'lowest',
] as const;

export type ReminderPriority = typeof REMINDER_PRIORITIES[number];

export type ReminderFields = {
    indentation: string;
    blockId: string | null;
    status: ReminderStatus;
    description: string;
    /** Who created the reminder: `🌱 <source>` at the end of the description. */
    source: string | null;
    priority: ReminderPriority;
    /** 📅 */
    dueDate: DateString | null;
    /** ✅ when done, ❌ when cancelled, `null` when open. */
    closedDate: DateString | null;
    /** 🔁, verbatim, including ` when done`. */
    recurrence: string | null;
};

export type ReminderLineParseResult =
    | { ok: true; reminder: ReminderFields; isTopLevel: boolean }
    | { ok: false; error: string };

export const PRIORITY_EMOJI: Record<ReminderPriority, string> = {
    highest: '🔺',
    high: '⏫',
    medium: '🔼',
    normal: '',
    low: '🔽',
    lowest: '⏬',
};

const NON_EMPTY_PRIORITY_EMOJI = filterObject(PRIORITY_EMOJI, (emoji) => emoji !== '');

const PRIORITY_MARKERS = getObjectValues(NON_EMPTY_PRIORITY_EMOJI);

export const STATUS_SYMBOL: Record<ReminderStatus, string> = {
    open: ' ',
    done: 'x',
    cancelled: '-',
};

export const CLOSED_EMOJI: Record<Exclude<ReminderStatus, 'open'>, string> = {
    done: '✅',
    cancelled: '❌',
};

export const DUE_DATE_EMOJI = '📅';

export const RECURRENCE_EMOJI = '🔁';

const STATUS_BY_SYMBOL: Readonly<Record<string, ReminderStatus>> = {
    ' ': 'open',
    x: 'done',
    X: 'done',
    '-': 'cancelled',
};

const SOURCE_EMOJI = '🌱';

/** A reminder starts with optional indentation, a dash and a checkbox. */
export const REMINDER_LINE_START = /^([ \t]*)- +\[(.)\]/u;

const REMINDER_LINE = new RegExp(`${REMINDER_LINE_START.source} *(.*)(\\r?\\n?)$`, 'u');

const BLOCK_LINK = / \^([a-zA-Z0-9-]+)[ \t]*$/u;

const TRAILING_TAG = /(^|\s)(#[^\s!@#$%^&*(),.?":{}|<>]+)$/u;

function emojiPattern(emojis: readonly string[]): string {
    return `(?:${emojis.join('|')})\\uFE0F?`;
}

/** Matches a date field while capturing its written prefix, including whitespace. */
export function reminderDateFieldPattern(emojis: readonly string[]): string {
    return `(${emojiPattern(emojis)} *)(?<date>${DATE_STRING_PATTERN.source})`;
}

type FieldName = 'priority' | 'due' | 'done' | 'cancelled' | 'recurrence';

type TextRange = { start: number; end: number };

const FIELDS: ReadonlyArray<{ name: FieldName; pattern: RegExp; isDate?: true }> = [
    {
        name: 'priority',
        pattern: new RegExp(`(${emojiPattern(PRIORITY_MARKERS)})$`, 'u'),
    },
    {
        name: 'due',
        pattern: new RegExp(`${reminderDateFieldPattern([DUE_DATE_EMOJI])}$`, 'u'),
        isDate: true,
    },
    {
        name: 'done',
        pattern: new RegExp(`${reminderDateFieldPattern([CLOSED_EMOJI.done])}$`, 'u'),
        isDate: true,
    },
    {
        name: 'cancelled',
        pattern: new RegExp(`${reminderDateFieldPattern([CLOSED_EMOJI.cancelled])}$`, 'u'),
        isDate: true,
    },
    {
        name: 'recurrence',
        pattern: new RegExp(`${emojiPattern([RECURRENCE_EMOJI])} *([a-zA-Z0-9, !]+)$`, 'u'),
    },
];

const MAX_FIELD_RUNS = 20;

/** The plugin's loop: take fields and tags off the end until nothing matches. */
function readFields(body: string, closedDates: TextRange[] | null): { rest: string; fields: Partial<Record<FieldName, string>>; tags: string[] } {
    const trimmedStart = body.trimStart();
    const bodyStart = body.length - trimmedStart.length;
    let rest = trimmedStart.trimEnd();
    const fields: Partial<Record<FieldName, string>> = {};
    const tags: string[] = [];

    for (let run = 0; run < MAX_FIELD_RUNS; run += 1) {
        let isMatched = false;

        for (const { name, pattern } of FIELDS) {
            const match = pattern.exec(rest);

            if (match !== null) {
                fields[name] = (match.groups?.date ?? match[1] ?? '').trim();
                const remaining = rest.slice(0, match.index).trimEnd();

                if (closedDates !== null && (name === 'done' || name === 'cancelled')) {
                    closedDates.push({
                        start: bodyStart + remaining.length,
                        end: bodyStart + rest.length,
                    });
                }

                rest = remaining;
                isMatched = true;
            }
        }

        const tag = TRAILING_TAG.exec(rest);

        if (tag !== null) {
            tags.unshift(tag[2] ?? '');
            rest = rest.slice(0, tag.index).trim();
            isMatched = true;
        }

        if (!isMatched) {
            break;
        }
    }

    return {
        rest,
        fields,
        tags,
    };
}

function splitSource(text: string): { description: string; source: string | null } {
    const match = new RegExp(`^(.*) ${SOURCE_EMOJI} (\\S(?:.*\\S)?)$`, 'u').exec(text);

    if (match === null) {
        return {
            description: text,
            source: null,
        };
    }

    return {
        description: (match[1] ?? '').trim(),
        source: match[2] ?? null,
    };
}

function findInvalidDate(fields: Partial<Record<FieldName, string>>): string | null {
    for (const { name, isDate } of FIELDS) {
        const value = fields[name];

        if (isDate === true && value !== undefined && !isDateString(value)) {
            return `invalid ${name} date "${value}"`;
        }
    }

    return null;
}

function readClosedDate(status: ReminderStatus, fields: Partial<Record<FieldName, string>>): DateString | null {
    switch (status) {
    case 'done': return fields.done ?? null;
    case 'cancelled': return fields.cancelled ?? null;
    default: return null;
    }
}

type ReminderLineMatch = {
    indentation: string;
    statusSymbol: string;
    beforeStatus: string;
    afterStatus: string;
    content: string;
    blockLink: string;
    blockId: string | null;
};

function matchReminderLine(line: string): ReminderLineMatch | null {
    const match = REMINDER_LINE.exec(line);

    if (match === null) {
        return null;
    }

    const [
        ,
        indentation = '',
        statusSymbol = '',
        body = '',
        ending = '',
    ] = match;
    const blockLink = BLOCK_LINK.exec(body);
    const blockLinkOffset = blockLink?.index ?? body.length;
    const bodyOffset = line.length - body.length - ending.length;
    const statusOffset = line.indexOf('[') + 1;

    return {
        indentation,
        statusSymbol,
        beforeStatus: line.slice(0, statusOffset),
        afterStatus: line.slice(statusOffset + 1, bodyOffset),
        content: body.slice(0, blockLinkOffset),
        blockLink: body.slice(blockLinkOffset),
        blockId: blockLink?.[1] ?? null,
    };
}

function parseReminderMatch(match: ReminderLineMatch, closedDates: TextRange[] | null): ReminderLineParseResult {
    const { indentation, statusSymbol } = match;
    const status = STATUS_BY_SYMBOL[statusSymbol];

    if (status === undefined) {
        return {
            ok: false,
            error: `unknown status "[${statusSymbol}]"`,
        };
    }

    const {
        rest, fields, tags,
    } = readFields(match.content, closedDates);
    const invalidDate = findInvalidDate(fields);

    if (invalidDate !== null) {
        return {
            ok: false,
            error: invalidDate,
        };
    }

    if (fields.recurrence !== undefined) {
        const recurrenceError = validateRecurrence(fields.recurrence);

        if (recurrenceError !== null) {
            return {
                ok: false,
                error: recurrenceError,
            };
        }
    }

    const joinedPath = [
        rest,
        ...tags,
    ].filter((part) => part !== '').join(' ');
    const { description, source } = splitSource(joinedPath);
    const priorityEmoji = fields.priority;
    const priority = REMINDER_PRIORITIES.find((name) => priorityEmoji !== undefined && PRIORITY_EMOJI[name] === priorityEmoji.replace('\uFE0F', '')) ?? 'normal';

    return {
        ok: true,
        isTopLevel: indentation === '',
        reminder: {
            indentation,
            blockId: match.blockId,
            status,
            description,
            source,
            priority,
            dueDate: fields.due ?? null,
            closedDate: readClosedDate(status, fields),
            recurrence: fields.recurrence ?? null,
        },
    };
}

/** Parses one reminder line with an optional line ending, or returns `null`. */
export function parseReminderLine(line: string): ReminderLineParseResult | null {
    const match = matchReminderLine(line);

    if (match === null) {
        return null;
    }

    return parseReminderMatch(match, null);
}

/**
 * Toggles a reminder's checkbox and closed date. The result contains the edited line and
 * the new occurrence, if one is due, without line endings.
 */
export function toggleReminderLineStatus({
    line, target, today,
}: { line: string; target: Exclude<ReminderStatus, 'open'>; today: DateString }):
    { ok: true; line: string; occurrence: string | null } | { ok: false; error: string } | null {
    const match = matchReminderLine(line);

    if (match === null) {
        return null;
    }

    const closedDates: TextRange[] = [];
    const parsed = parseReminderMatch(match, closedDates);

    if (!parsed.ok) {
        return parsed;
    }

    const current = parsed.reminder;
    const status = current.status === target ? 'open' : target;
    const next = applyReminderChanges({
        current,
        changes: { status },
        today,
    });
    const occurrence = getNextReminderOccurrence(current, next);
    let { content } = match;

    // The parser reads suffix fields from right to left, so every remaining range stays valid.
    for (const { start, end } of closedDates) {
        content = content.slice(0, start) + content.slice(end);
    }

    const prefix = `${match.beforeStatus}${STATUS_SYMBOL[next.status]}${match.afterStatus}`;
    const text = prefix + content;
    const trimmed = text.trimEnd();
    const closedDate = next.status === 'open' || next.closedDate === null ? '' : ` ${CLOSED_EMOJI[next.status]} ${next.closedDate}`;

    return {
        ok: true,
        line: `${trimmed}${closedDate}${text.slice(trimmed.length)}${match.blockLink}`,
        occurrence: occurrence === null ? null : serializeReminder(occurrence),
    };
}

/** The line in the order the Tasks plugin itself writes the fields. */
export function serializeReminder(reminder: ReminderFields): string {
    const { indentation, blockId } = reminder;
    const parts = [
        `${indentation}- [${STATUS_SYMBOL[reminder.status]}] ${reminder.description}`,
        reminder.source === null ? '' : ` ${SOURCE_EMOJI} ${reminder.source}`,
        reminder.priority === 'normal' ? '' : ` ${PRIORITY_EMOJI[reminder.priority]}`,
        reminder.recurrence === null ? '' : ` ${RECURRENCE_EMOJI} ${reminder.recurrence}`,
        reminder.dueDate === null ? '' : ` ${DUE_DATE_EMOJI} ${reminder.dueDate}`,
        reminder.closedDate === null || reminder.status === 'open' ? '' : ` ${CLOSED_EMOJI[reminder.status]} ${reminder.closedDate}`,
        blockId === null ? '' : ` ^${blockId}`,
    ];

    return parts.join('');
}

export type ReminderEditBlocker = {
    reason: string;
    /** The line as this tool would write the parsed reminder. */
    expected: string;
    actual: string;
};

/**
 * A reminder can be edited only when it is a top-level `- [ ]` line in exactly our format,
 * so that rewriting it cannot change or drop anything the owner wrote.
 */
export function findReminderEditBlocker(line: string, parsed: Extract<ReminderLineParseResult, { ok: true }>): ReminderEditBlocker | null {
    const expected = serializeReminder({
        ...parsed.reminder,
        indentation: '',
        blockId: null,
    });

    if (!parsed.isTopLevel) {
        return {
            reason: 'The edit tool requires a top-level "- [ ]" reminder',
            expected,
            actual: line,
        };
    }

    if (expected !== line) {
        return {
            reason: 'The reminder line is not in the format this tool writes (e.g. another field order or extra spaces), so it cannot be edited safely',
            expected,
            actual: line,
        };
    }

    return null;
}

const REMINDER_FIELD_KEYS: ReadonlyArray<keyof ReminderFields> = [
    'indentation',
    'blockId',
    'status',
    'description',
    'source',
    'priority',
    'dueDate',
    'closedDate',
    'recurrence',
];

function isSameReminder(a: ReminderFields, b: ReminderFields): boolean {
    return REMINDER_FIELD_KEYS.every((key) => a[key] === b[key]);
}

/**
 * Checks the fields of a reminder to write. The written line must read back as the same
 * fields, so for example a description that ends with "📅 2026-01-01" is refused.
 * Returns an error message, or `null` when the reminder is valid.
 */
export function findReminderFieldsError(reminder: ReminderFields): string | null {
    if (reminder.description.trim() === '' || reminder.description !== reminder.description.trim()) {
        return '"description" must not be empty or start or end with spaces';
    }

    if (/[\r\n]/.test(reminder.description) || (reminder.source !== null && /[\r\n]/.test(reminder.source))) {
        return '"description" and "source" must be one line';
    }

    const { source } = reminder;
    const invalidSpacing = source !== null && (source.trim() !== source || source === '');

    if (invalidSpacing || (source !== null && source.includes(SOURCE_EMOJI))) {
        return `"source" must not be empty, start or end with spaces, or contain ${SOURCE_EMOJI}`;
    }

    for (const [
        key,
        value,
    ] of [
            [
                'dueDate',
                reminder.dueDate,
            ],
            [
                'closedDate',
                reminder.closedDate,
            ],
        ] as const) {
        if (value !== null && !isDateString(value)) {
            return `"${key}" must be a real day in YYYY-MM-DD format`;
        }
    }

    if (reminder.status === 'open' && reminder.closedDate !== null) {
        return '"closedDate" can be set only for a done or cancelled reminder';
    }

    if (reminder.recurrence !== null) {
        const recurrenceError = validateRecurrence(reminder.recurrence);

        if (recurrenceError !== null) {
            return `"recurrence": ${recurrenceError}`;
        }

        if (reminder.dueDate === null) {
            return 'A recurring reminder needs a due date';
        }
    }

    const reminder2 = serializeReminder(reminder);
    const reread = parseReminderLine(reminder2);

    if (reread === null || !reread.ok || !isSameReminder(reread.reminder, reminder)) {
        return `The reminder does not read back as the same fields: the description or source must not end with reminder fields (${DUE_DATE_EMOJI}, ${RECURRENCE_EMOJI}, ${PRIORITY_EMOJI.high}, ${CLOSED_EMOJI.done}, #tags, …) or contain " ${SOURCE_EMOJI} "`;
    }

    return null;
}
