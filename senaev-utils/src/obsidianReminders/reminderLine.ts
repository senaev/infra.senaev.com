import {
    DATE_STRING_PATTERN, type DateString, isDateString,
} from '../types/Time/DateString/DateString';
import { getObjectValues } from '../utils/Object/getObjectValues';

import { validateRecurrence } from './reminderRecurrence';

// A reminder line in the emoji format of the Obsidian Tasks plugin, e.g.
// `- [ ] Reimburse mobile phone 🌱 Agent ⏫ 🔁 every month 📅 2026-11-01`.
// The parser reads every field the plugin reads, in the same way, so that a reminder means
// the same here and in Obsidian. The model keeps only the fields we support; a line with
// any other field does not serialize back to itself and therefore cannot be edited.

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
    status: ReminderStatus;
    description: string;
    /** Who created the reminder: `🌱 <source>` at the end of the description. */
    source: string | null;
    priority: ReminderPriority;
    /** 📅 */
    date: DateString | null;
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

const PRIORITY_MARKERS = getObjectValues(PRIORITY_EMOJI).filter((emoji) => emoji !== '');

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

export const DUE_DATE_EMOJIS = [
    DUE_DATE_EMOJI,
    '📆',
    '🗓',
] as const;

export const RECURRENCE_EMOJI = '🔁';

const UNSUPPORTED_FIELD_MARKERS = {
    start: '🛫',
    scheduled: [
        '⏳',
        '⌛',
    ],
    created: '➕',
    onCompletion: '🏁',
    dependsOn: '⛔',
    id: '🆔',
} as const;

/** Fields whose values the reminder model does not keep. */
export const UNSUPPORTED_FIELD_EMOJIS = getObjectValues(UNSUPPORTED_FIELD_MARKERS).flat();

const STATUS_BY_SYMBOL: Readonly<Record<string, ReminderStatus>> = {
    ' ': 'open',
    x: 'done',
    X: 'done',
    '-': 'cancelled',
};

const SOURCE_EMOJI = '🌱';

/** The Tasks plugin reminder regex: indentation or callout `>`, a list marker, a checkbox. */
const REMINDER_LINE = /^([\s\t>]*)([-*+]|[0-9]+[.)]) +\[(.)\] *(.*)$/u;

const BLOCK_LINK = / \^[a-zA-Z0-9-]+$/u;

const TRAILING_TAG = /(^|\s)(#[^\s!@#$%^&*(),.?":{}|<>]+)$/u;

function emojiPattern(emojis: readonly string[]): string {
    return `(?:${emojis.join('|')})\\uFE0F?`;
}

/** Matches a date field while capturing its written prefix, including whitespace. */
export function reminderDateFieldPattern(emojis: readonly string[]): string {
    return `(${emojiPattern(emojis)} *)(?<date>${DATE_STRING_PATTERN.source})`;
}

type FieldName = 'priority' | 'start' | 'scheduled' | 'due' | 'done' | 'cancelled' | 'created' | 'recurrence' | 'onCompletion' | 'dependsOn' | 'id';

/** Every field of the plugin's emoji format; the plugin reads them from the end of the line. */
const FIELDS: ReadonlyArray<{ name: FieldName; pattern: RegExp; isDate?: true }> = [
    {
        name: 'priority',
        pattern: new RegExp(`(${emojiPattern(PRIORITY_MARKERS)})$`, 'u'),
    },
    {
        name: 'start',
        pattern: new RegExp(`${reminderDateFieldPattern([UNSUPPORTED_FIELD_MARKERS.start])}$`, 'u'),
        isDate: true,
    },
    {
        name: 'scheduled',
        pattern: new RegExp(`${reminderDateFieldPattern(UNSUPPORTED_FIELD_MARKERS.scheduled)}$`, 'u'),
        isDate: true,
    },
    {
        name: 'due',
        pattern: new RegExp(`${reminderDateFieldPattern(DUE_DATE_EMOJIS)}$`, 'u'),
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
        name: 'created',
        pattern: new RegExp(`${reminderDateFieldPattern([UNSUPPORTED_FIELD_MARKERS.created])}$`, 'u'),
        isDate: true,
    },
    {
        name: 'recurrence',
        pattern: new RegExp(`${emojiPattern([RECURRENCE_EMOJI])} *([a-zA-Z0-9, !]+)$`, 'u'),
    },
    {
        name: 'onCompletion',
        pattern: new RegExp(`${emojiPattern([UNSUPPORTED_FIELD_MARKERS.onCompletion])} *([a-zA-Z]+)$`, 'u'),
    },
    {
        name: 'dependsOn',
        pattern: new RegExp(`${emojiPattern([UNSUPPORTED_FIELD_MARKERS.dependsOn])} *([a-zA-Z0-9-_]+( *, *[a-zA-Z0-9-_]+ *)*)$`, 'u'),
    },
    {
        name: 'id',
        pattern: new RegExp(`${emojiPattern([UNSUPPORTED_FIELD_MARKERS.id])} *([a-zA-Z0-9-_]+)$`, 'u'),
    },
];

const MAX_FIELD_RUNS = 20;

/** The plugin's loop: take fields and tags off the end until nothing matches. */
function readFields(body: string): { rest: string; fields: Partial<Record<FieldName, string>>; tags: string[] } {
    let rest = body.replace(BLOCK_LINK, '').trim();
    const fields: Partial<Record<FieldName, string>> = {};
    const tags: string[] = [];

    for (let run = 0; run < MAX_FIELD_RUNS; run += 1) {
        let isMatched = false;

        for (const { name, pattern } of FIELDS) {
            const match = pattern.exec(rest);

            if (match !== null) {
                fields[name] = (match.groups?.date ?? match[1] ?? '').trim();
                rest = rest.slice(0, match.index).trim();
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
            // 📅 is the Tasks plugin's due date, which this code calls just "date".
            return `invalid ${name === 'due' ? '' : `${name} `}date "${value}"`;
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

/** `null` when the line is not a reminder line at all. */
export function parseReminderLine(line: string): ReminderLineParseResult | null {
    const match = REMINDER_LINE.exec(line);

    if (match === null) {
        return null;
    }

    const [
        ,
        indentation = '',
        listMarker = '',
        statusSymbol = '',
        body = '',
    ] = match;
    const status = STATUS_BY_SYMBOL[statusSymbol];

    if (status === undefined) {
        return {
            ok: false,
            error: `unknown status "[${statusSymbol}]"`,
        };
    }

    const {
        rest, fields, tags,
    } = readFields(body);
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
        isTopLevel: indentation === '' && listMarker === '-',
        reminder: {
            status,
            description,
            source,
            priority,
            date: fields.due ?? null,
            closedDate: readClosedDate(status, fields),
            recurrence: fields.recurrence ?? null,
        },
    };
}

/**
 * A reminder line cut into its parts, as written: `beforeStatus + status + afterStatus + fields +
 * blockLink` is the line. `fields` holds the fields and tags at the end of the line.
 */
export type ReminderLineParts = {
    /** Indentation, list marker and `[`. */
    beforeStatus: string;
    status: string;
    /** `]`, the spaces after it and the description. */
    afterStatus: string;
    fields: string;
    /** ` ^block-id` or empty. */
    blockLink: string;
};

/** `null` when the line is not a reminder line. */
export function splitReminderLine(line: string): ReminderLineParts | null {
    const match = REMINDER_LINE.exec(line);

    if (match === null) {
        return null;
    }

    const body = match[4] ?? '';
    const beforeBody = line.slice(0, line.length - body.length);
    const statusIndex = beforeBody.indexOf('[') + 1;
    const blockLink = BLOCK_LINK.exec(body)?.[0] ?? '';
    const bodyWithoutLink = body.slice(0, body.length - blockLink.length);
    // `readFields` trims, so the description starts after any leading tab.
    const restEnd = bodyWithoutLink.length - bodyWithoutLink.trimStart().length + readFields(body).rest.length;

    return {
        beforeStatus: beforeBody.slice(0, statusIndex),
        status: beforeBody.slice(statusIndex, statusIndex + 1),
        afterStatus: beforeBody.slice(statusIndex + 1) + bodyWithoutLink.slice(0, restEnd),
        fields: bodyWithoutLink.slice(restEnd),
        blockLink,
    };
}

/** The indentation and list marker of a reminder line up to `[`, e.g. `\t- ` or `1. `. */
export function getReminderLinePrefix(line: string): string | null {
    const beforeStatus = splitReminderLine(line)?.beforeStatus;

    return beforeStatus === undefined ? null : beforeStatus.slice(0, -1);
}

/** The line in the order the Tasks plugin itself writes the fields. */
export function serializeReminder(reminder: ReminderFields): string {
    const parts = [
        `- [${STATUS_SYMBOL[reminder.status]}] ${reminder.description}`,
        reminder.source === null ? '' : ` ${SOURCE_EMOJI} ${reminder.source}`,
        reminder.priority === 'normal' ? '' : ` ${PRIORITY_EMOJI[reminder.priority]}`,
        reminder.recurrence === null ? '' : ` ${RECURRENCE_EMOJI} ${reminder.recurrence}`,
        reminder.date === null ? '' : ` ${DUE_DATE_EMOJI} ${reminder.date}`,
        reminder.closedDate === null || reminder.status === 'open' ? '' : ` ${CLOSED_EMOJI[reminder.status]} ${reminder.closedDate}`,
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
    const expected = serializeReminder(parsed.reminder);

    if (!parsed.isTopLevel) {
        return {
            reason: 'Only a top-level "- [ ]" reminder can be edited, not a nested, callout or numbered one',
            expected,
            actual: line,
        };
    }

    if (expected !== line) {
        return {
            reason: 'The reminder line is not in the format this tool writes (e.g. an unsupported field, another field order or extra spaces), so it cannot be edited safely',
            expected,
            actual: line,
        };
    }

    return null;
}

const REMINDER_FIELD_KEYS: ReadonlyArray<keyof ReminderFields> = [
    'status',
    'description',
    'source',
    'priority',
    'date',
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
                'date',
                reminder.date,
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

        if (reminder.date === null) {
            return 'A recurring reminder needs "date"';
        }
    }

    const reminder2 = serializeReminder(reminder);
    const reread = parseReminderLine(reminder2);

    if (reread === null || !reread.ok || !isSameReminder(reread.reminder, reminder)) {
        return `The reminder does not read back as the same fields: the description or source must not end with reminder fields (${DUE_DATE_EMOJI}, ${RECURRENCE_EMOJI}, ${PRIORITY_EMOJI.high}, ${CLOSED_EMOJI.done}, #tags, …) or contain " ${SOURCE_EMOJI} "`;
    }

    return null;
}
