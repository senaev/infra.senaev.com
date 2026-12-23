import { isString } from '../utils/String/isString';
import {
    DIFF_PRESENTATION_DESCRIPTION, MUTATION_CANCELLATION_DESCRIPTION, PAGED_RESULT_DESCRIPTION,
} from '../toolServer/toolDescriptions';
import {
    createManagedToolDescription, MANAGED_TOOL_PROPERTIES, OPERATION_TOOL_DEFINITIONS,
} from '../operations/operationToolDefinitions';
import {
    formatNumber,
    getToolArgumentKeys,
    pagingProperties,
    READ_ONLY_ANNOTATIONS as READ_ONLY,
    type ToolDefinition,
} from '../toolServer/toolDefinition';
import { REMINDER_PRIORITIES, REMINDER_STATUSES } from '../obsidianReminders/reminderLine';
import { DIARY_SCORE_MAX, DIARY_SCORE_MIN } from '../obsidianDailyNotes/diaryScores';
import { DIARY_DAY_STARTS_AT_HOUR, DIARY_EVENING_STARTS_AT_HOUR } from '../obsidianDailyNotes/diaryTracking';
import { hasOwnProperty } from '../utils/Object/hasOwnProperty/hasOwnProperty';
import { getObjectKeys } from '../utils/Object/getObjectKeys/getObjectKeys';

import { PATCH_OPERATION_FIELDS, type VaultCommandName } from './vaultCommands';
import {
    DEFAULT_REMINDERS_NOTE_PATH,
    DIARY_APPEND_LIMITS,
    DIARY_TRACKING_SET_LIMITS,
    LINKS_LIMITS,
    LIST_LIMITS,
    MAX_GLOB_LENGTH,
    PATCH_LIMITS,
    READ_LIMITS,
    SEARCH_LIMITS,
    REMINDER_WRITE_LIMITS,
    REMINDERS_LIST_LIMITS,
    REMINDERS_TIME_ZONE,
} from './vaultToolLimits';

export { PATCH_OPERATION_FIELDS, type PatchOperationType } from './vaultCommands';

// The Obsidian vault tools as ChatGPT sees them. obsidian-sync serves each one as
// `POST /vault/<name>` and accepts exactly the argument keys of its input schema;
// cluster-helper lists them over MCP as `obsidian-<name>` and forwards the calls.

/** Every MCP tool name is this prefix followed by the vault tool name. */
export const OBSIDIAN_TOOL_PREFIX = 'obsidian-';

// The rules themselves live only in the vault's AGENTS.md. MCP `instructions` were tried and
// dropped: ChatGPT read AGENTS.md through this sentence anyway (see
// projects/2026-10-10-obsidian-mcp-vault-rules-and-diary-tool/README.md in infra.senaev.com).
const VAULT_RULES = `${createManagedToolDescription(OBSIDIAN_TOOL_PREFIX)} ${MUTATION_CANCELLATION_DESCRIPTION} Move can leave the new note and only some rewritten backlinks when cancelled. If the vault rules from the root AGENTS.md are not in your context, read AGENTS.md with obsidian-read first.`;

const DIARY_RANGE_PROPERTIES = {
    diaryFrom: {
        type: 'string',
        description: 'First diary day to include, YYYY-MM-DD. Diary entries are the notes periodic/day/YYYY-MM-DD.md.',
    },
    diaryTo: {
        type: 'string',
        description: 'Last diary day to include, YYYY-MM-DD.',
    },
};

const SCOPE_PROPERTIES = {
    folder: {
        type: 'string',
        description: 'Vault-relative folder to limit the scope to, e.g. "_people". Default: the whole vault.',
    },
    glob: {
        type: 'string',
        maxLength: MAX_GLOB_LENGTH,
        description: 'File name pattern, e.g. "*.md" or "2026-*". A pattern with "/" is matched against the vault-relative path, e.g. "places/**/*.md".',
    },
    ...DIARY_RANGE_PROPERTIES,
};

const list: ToolDefinition = {
    title: 'List Obsidian notes',
    description: [
        'Lists notes and folders; includeAttachments also lists attachments with size and hash.',
        'Without filters it lists one folder level. With "recursive", "glob" or a diary range it lists matching notes at any depth.',
        'Use a diary range to find the diary entries of a period before you read them.',
        PAGED_RESULT_DESCRIPTION,
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            ...SCOPE_PROPERTIES,
            includeAttachments: {
                type: 'boolean',
                description: 'Include non-Markdown files and SHA-256 hashes for files up to 25 MiB. Default: false. Larger files have hashUnavailable.',
            },
            recursive: {
                type: 'boolean',
                description: 'List notes in all subfolders, not only one level.',
            },
            ...pagingProperties(LIST_LIMITS, { items: 'Entries' }),
        },
        additionalProperties: false,
    },
    annotations: READ_ONLY,
};

const search: ToolDefinition = {
    title: 'Search Obsidian notes',
    description: [
        'Full-text search in all notes of the owner\'s Obsidian vault, including frontmatter and note titles.',
        'Each query is literal text, case-insensitive, matched as a substring; there are no regular expressions.',
        'The notes are written in English, Spanish and Russian, so send several queries in one call: each language, synonyms and word forms (e.g. "climbing", "escalada", "скалолаз").',
        `Up to ${SEARCH_LIMITS.maxQueries} queries per call. Before you write a note or a diary record, collect the people, places, restaurants and concepts it mentions and look them all up in one call`,
        '(several spellings and languages each), so that you link only to notes that exist.',
        'Results are grouped by file with line numbers and context; read a note with obsidian-read to see the full text.',
        'The whole scope is always scanned: "matchedFiles" and "totalHits" are exact even when the results are paged ("nextOffset") or "truncated".',
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            queries: {
                type: 'array',
                items: {
                    type: 'string',
                    minLength: 1,
                    maxLength: SEARCH_LIMITS.maxQueryLength,
                },
                minItems: 1,
                maxItems: SEARCH_LIMITS.maxQueries,
                description: 'Literal texts to find.',
            },
            match: {
                type: 'string',
                enum: [
                    'any',
                    'all',
                ],
                description: '"any" (default): a file matches if it contains at least one query. "all": it must contain every query, anywhere in the file.',
            },
            wholeWord: {
                type: 'boolean',
                description: 'Match whole words only. Default: false, which also finds word forms that start with the query.',
            },
            ...SCOPE_PROPERTIES,
            contextLines: {
                type: 'integer',
                minimum: 0,
                maximum: SEARCH_LIMITS.maxContextLines,
                description: `Lines of context before and after each match. Default: ${SEARCH_LIMITS.defaultContextLines}.`,
            },
            maxMatchesPerFile: {
                type: 'integer',
                minimum: 1,
                maximum: SEARCH_LIMITS.maxMatchesPerFile,
                description: `Default: ${SEARCH_LIMITS.defaultMatchesPerFile}. "omittedMatches" tells how many more a file has.`,
            },
            sort: {
                type: 'string',
                enum: [
                    'relevance',
                    'path',
                ],
                description: 'Default: "path" (which is date order for diary entries) when a diary range is given, else "relevance".',
            },
            ...pagingProperties(SEARCH_LIMITS, { items: 'Files' }),
        },
        required: ['queries'],
        additionalProperties: false,
    },
    annotations: READ_ONLY,
};

const read: ToolDefinition = {
    title: 'Read Obsidian notes',
    description: [
        'Reads notes from the owner\'s Obsidian vault: the full text, the parsed frontmatter, and a "hash" that obsidian-patch needs to edit the note.',
        `Give either "paths" or a diary range. One response holds at most ${formatNumber(READ_LIMITS.maxCharsPerResponse)} characters and whole notes only:`,
        'continue with "remainingPaths" (paths read) or with "diaryFrom" set to "nextDiaryFrom" (diary range read).',
        `A note longer than ${formatNumber(READ_LIMITS.maxCharsPerNote)} characters is cut with "truncated": true; read the rest with "startChar" set to "nextStartChar", or read one section.`,
        'Everything you read stays in the conversation, so to summarise a long diary range, read and summarise it in parts (e.g. one month at a time) and then combine the summaries.',
        'Explicit paths also read supported UTF-8 text files up to 5 MiB; binaries return metadata and hash only (up to 25 MiB). Sections and frontmatter apply only to Markdown.',
        'Cite the source notes by their path or date.',
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            paths: {
                type: 'array',
                items: { type: 'string' },
                minItems: 1,
                maxItems: READ_LIMITS.maxPaths,
                description: 'Vault-relative note paths, e.g. "_people/@luli.md".',
            },
            ...DIARY_RANGE_PROPERTIES,
            section: {
                type: 'string',
                description: 'Read only the section under this heading. Use a heading path such as "Week 3 > Notes" when the heading is not unique. Only with exactly one path.',
            },
            startChar: {
                type: 'integer',
                minimum: 0,
                description: 'Continue a truncated note from this character. Only with exactly one path.',
            },
            lineNumbers: {
                type: 'boolean',
                description: 'Start each line of "content" with its line number in the file, e.g. "12: text"; frontmatter lines count too. Use it to find "afterLine" for obsidian-reminders_create. Default: false.',
            },
        },
        additionalProperties: false,
    },
    annotations: READ_ONLY,
};

const links: ToolDefinition = {
    title: 'Obsidian note links',
    description: [
        'Returns the outgoing links of a note and its backlinks. Backlinks are found by scanning the whole vault and are grouped by the note that links,',
        'with the number of links and their line numbers; the list of linking notes is paged ("nextOffset").',
        'Wikilinks, embeds, Markdown links, heading (#) and block (^) references are included; links in code are not.',
        'A target is never guessed: "ambiguous" lists every note it can mean, "unresolved" means no such note,',
        'and "alias" means it matches only the frontmatter aliases of a note, which Obsidian itself does not resolve.',
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            path: {
                type: 'string',
                description: 'Vault-relative note path.',
            },
            direction: {
                type: 'string',
                enum: [
                    'outgoing',
                    'backlinks',
                    'both',
                ],
                description: 'Default: "both".',
            },
            ...pagingProperties(LINKS_LIMITS, {
                items: 'Linking notes',
                offsetDescription: 'First linking note to return.',
            }),
        },
        required: ['path'],
        additionalProperties: false,
    },
    annotations: READ_ONLY,
};

const create: ToolDefinition = {
    title: 'Create an Obsidian note',
    description: [
        'Creates a new Markdown note in the owner\'s Obsidian vault, with missing folders. Fails if the note already exists.',
        'Returns "diff", the unified diff of the new file.',
        DIFF_PRESENTATION_DESCRIPTION,
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            path: {
                type: 'string',
                description: 'Vault-relative path of the new note; ".md" is added when missing.',
            },
            content: {
                type: 'string',
                description: 'The Markdown text of the note, without frontmatter.',
            },
            frontmatter: {
                type: 'object',
                description: 'Optional YAML frontmatter properties, e.g. {"aliases": ["Lisboa"]}.',
            },
        },
        required: ['path'],
        additionalProperties: false,
    },
    annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
    },
};

const patch: ToolDefinition = {
    title: 'Edit an Obsidian note',
    description: [
        'Makes targeted edits to an existing note in the owner\'s Obsidian vault. Read the note with obsidian-read first and pass its "hash" as "expectedHash";',
        'if the note changed since then, the edit is refused with a conflict and you must read it again.',
        'Supports UTF-8 text files up to 5 MiB, including CSV; binary editing is rejected. For non-Markdown, only replace and append without section are allowed; append is exact concatenation without added newlines.',
        'The operations run in order, and if one fails, nothing is written. Operation types:',
        '"append" adds "text" on a new line at the end of the note, or at the end of "section" (start "text" with an empty line to make a new paragraph);',
        '"replace" replaces the exact text "find", which must occur exactly once, with "replace";',
        '"replaceSection" replaces the body under the heading "section" with "content" and keeps the heading;',
        '"setFrontmatter" sets the given "properties", and a null value deletes a property.',
        'Returns "diff", the unified diff of the whole file including frontmatter.',
        DIFF_PRESENTATION_DESCRIPTION,
        'The result has no new hash: to edit the same note again, read it again first.',
        'To add or change a reminder (a "- [ ]" line), use obsidian-reminders_create or obsidian-reminders_update instead.',
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            path: {
                type: 'string',
                description: 'Vault-relative note path.',
            },
            expectedHash: {
                type: 'string',
                description: 'The "hash" from the latest obsidian-read of this note.',
            },
            operations: {
                type: 'array',
                minItems: 1,
                maxItems: PATCH_LIMITS.maxOperations,
                items: {
                    type: 'object',
                    properties: {
                        type: {
                            type: 'string',
                            enum: getObjectKeys(PATCH_OPERATION_FIELDS),
                        },
                        text: {
                            type: 'string',
                            description: 'append: the text to add.',
                        },
                        section: {
                            type: 'string',
                            description: 'append (optional) and replaceSection: the heading, or a heading path such as "Week 3 > Notes".',
                        },
                        find: {
                            type: 'string',
                            description: 'replace: the exact current text.',
                        },
                        replace: {
                            type: 'string',
                            description: 'replace: the new text.',
                        },
                        content: {
                            type: 'string',
                            description: 'replaceSection: the new section body.',
                        },
                        properties: {
                            type: 'object',
                            description: 'setFrontmatter: the properties to set; null deletes one.',
                        },
                    },
                    required: ['type'],
                    additionalProperties: false,
                },
            },
        },
        required: [
            'path',
            'expectedHash',
            'operations',
        ],
        additionalProperties: false,
    },
    annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
    },
};

const move: ToolDefinition = {
    title: 'Rename or move an Obsidian note',
    description: [
        'Renames a note in the owner\'s Obsidian vault or moves it to another folder, with missing folders. Fails if a file already exists at the new path.',
        'Like Obsidian, it updates the links to the note in all other notes, and the relative links inside the moved note;',
        'a rewritten wikilink keeps its heading, block reference and display text.',
        'Also moves attachments up to 25 MiB byte-for-byte and updates their Markdown backlinks/embeds. Attachment destinations require an exact filename; no .md suffix is added.',
        'Returns "diffs", the unified diff of every note whose text changed.',
        DIFF_PRESENTATION_DESCRIPTION,
        '"skippedLinks" lists links it did not change because they were ambiguous or matched only an alias before the move; tell the user about them.',
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            path: {
                type: 'string',
                description: 'Vault-relative path of the note to move, e.g. "Ideas.md".',
            },
            newPath: {
                type: 'string',
                description: 'The new vault-relative path, e.g. "archive/Old ideas.md"; ".md" is added when missing.',
            },
        },
        required: [
            'path',
            'newPath',
        ],
        additionalProperties: false,
    },
    annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
    },
};

const ISO_DAY_PATTERN = '^\\d{4}-\\d{2}-\\d{2}$';

const DIARY_TRACKING_ITEMS_DESCRIPTION = [
    'Diary tracking items are what each daily note keeps in a frontmatter property: diary checks and diary scores.',
    'A property is empty while the item is not filled, and a daily note has only the items that were expected that day.',
    'An item has "id" (the frontmatter property, e.g. "diary_check-cold_shower"), "name", "notePath" (the note that defines it and describes when it counts as done; a score note has a table of what each value means),',
    '"kind" ("check" or "score"), "section" (morning, day or evening; scores are evening).',
].join(' ');

const DIARY_TRACKING_WORKFLOW = [
    'After saving, fill the empty diary tracking items from "tracking" in the result:',
    `"now" is the owner's time in ${REMINDERS_TIME_ZONE}; "days" lists the empty items of the 7 days before today, of the days of the records and of today.`,
    `For today it lists only the items of the current "partOfDay": in the morning (before ${DIARY_DAY_STARTS_AT_HOUR}:00) the morning items,`,
    `during the day (${DIARY_DAY_STARTS_AT_HOUR}:00-${DIARY_EVENING_STARTS_AT_HOUR}:00) the morning and day items, in the evening (from ${DIARY_EVENING_STARTS_AT_HOUR}:00) all items, scores included.`,
    '1. Read the notes of all listed items ("notePath") with one obsidian-read call, to know when each item counts as done; for a day before today, also read its daily note: the records written earlier that day are evidence too.',
    '2. Infer a value only when it is absolutely clear: a check is true when the user wrote that it was done, and false when the user wrote that it was not done or was skipped, in a way that meets the criteria of its note.',
    'Never infer from silence: an item that the records do not mention stays empty.',
    'Set a score when the user gave its number or described it in words that match exactly one value of its note\'s table. When the words fit several values, leave it empty and offer only those values in step 5.',
    '3. Save every inferred value in one obsidian-diary_tracking_set call.',
    '4. Then show the user every changed value, one line each: the day, the item name, the old and the new value, and how it was inferred: quote the words of the record it came from.',
    '5. Then ask about every item that is still empty, in one message with a block for each day that has such items:',
    'the line "❓ Diary tracking:" (with the day when there are several days, e.g. "❓ Diary tracking, 2026-12-12:") and then a list with one question per item, e.g. "- Did you take a cold shower?".',
    'When the records mention an item but do not settle it, quote the part that is about it in its question and mark a cut with "…", e.g. "- Did you make full body exercises? You said: \\"I did five pull ups…\\"".',
    'For a score give the meaning of each value from its note, or only the values that fit what the user said. Save the answers with obsidian-diary_tracking_set.',
].join(' ');

const diary_append: ToolDefinition = {
    title: 'Add diary records',
    description: [
        'Adds diary records to the owner\'s diary; one call can add records for several days.',
        'Send the text the user has just written as one record for the day it is about; split it into several records only when it is about several days.',
        'Send only the user\'s text: do not add a date, a time or any marks.',
        'A call for several days that fails with "conflict" or is cancelled can leave the records of some days written: read those diary entries before you send the records again.',
        'Returns "notes": for each diary entry its path, whether it was created, and "diff"; and "tracking": "now", "partOfDay" and "days", each with "date", "path" and its empty "items".',
        DIARY_TRACKING_ITEMS_DESCRIPTION,
        'Use this to record a diary entry, not obsidian-patch. Fix only typos and grammar; never reword, summarise or translate.',
        'Linking is an important part of a record: take extra time before saving to search the vault for every mention in the text and link each one that has a note.',
        'Do not combine the text with earlier messages or earlier records.',
        'First write the edited text in your reply to the user, and only then save exactly that text.',
        'After saving, do not repeat the text: confirm it briefly with the paths of the diary entries.',
        DIARY_TRACKING_WORKFLOW,
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            records: {
                type: 'array',
                minItems: 1,
                maxItems: DIARY_APPEND_LIMITS.maxRecords,
                description: 'The records, in the order they were told.',
                items: {
                    type: 'object',
                    properties: {
                        date: {
                            type: 'string',
                            pattern: ISO_DAY_PATTERN,
                            description: 'The day the record is about, YYYY-MM-DD, in the owner\'s local time (Europe/Madrid).',
                        },
                        text: {
                            type: 'string',
                            minLength: 1,
                            description: 'The text of the record.',
                        },
                    },
                    required: [
                        'date',
                        'text',
                    ],
                    additionalProperties: false,
                },
            },
        },
        required: ['records'],
        additionalProperties: false,
    },
    annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
    },
};

const diary_tracking_set: ToolDefinition = {
    title: 'Set diary checks and scores',
    description: [
        'Sets the values of diary tracking items in the owner\'s daily notes; one call can set items of several days.',
        DIARY_TRACKING_ITEMS_DESCRIPTION,
        `A value is true or false for a check, a whole number from ${DIARY_SCORE_MIN} to ${DIARY_SCORE_MAX} for a score, or null to empty the item again.`,
        'Only an item that the daily note of that day already has can be set; otherwise, and for any invalid value, the whole call fails before anything is written.',
        'Use it after obsidian-diary_append, as its description says, or when the user tells a value. Set only values the user stated or that are absolutely clear from the records.',
        'Returns "notes": for each daily note its "date", "path", "changes" (each with "id", "name", "before" and "after"; values that were already set are not listed) and "diff".',
        'Show the user every change: the day, the item name, the old and the new value, and how it was inferred.',
        DIFF_PRESENTATION_DESCRIPTION,
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            values: {
                type: 'array',
                minItems: 1,
                maxItems: DIARY_TRACKING_SET_LIMITS.maxValues,
                description: 'The values to set.',
                items: {
                    type: 'object',
                    properties: {
                        date: {
                            type: 'string',
                            pattern: ISO_DAY_PATTERN,
                            description: 'The day of the daily note, YYYY-MM-DD.',
                        },
                        id: {
                            type: 'string',
                            minLength: 1,
                            description: 'The "id" of the item: its frontmatter property, e.g. "diary_check-cold_shower".',
                        },
                        value: {
                            type: [
                                'boolean',
                                'integer',
                                'null',
                            ],
                            description: 'true or false for a check, a whole number for a score, null to empty it.',
                        },
                    },
                    required: [
                        'date',
                        'id',
                        'value',
                    ],
                    additionalProperties: false,
                },
            },
        },
        required: ['values'],
        additionalProperties: false,
    },
    annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
    },
};

const REMINDER_FORMAT_DESCRIPTION = [
    'Reminders are "- [ ]" lines in the emoji format of the Obsidian Tasks plugin.',
    'A reminder has: "status" (open, done, cancelled); "description"; "source", who created it, written as "🌱 <source>" (null when absent);',
    '"priority" (highest 🔺, high ⏫, medium 🔼, normal (no emoji), low 🔽, lowest ⏬); "dueDate" 📅, the day the reminder is for: from that day on, an open reminder shows in the daily note until it is closed;',
    '"closedDate", ✅ for done or ❌ for cancelled; "recurrence" 🔁 in the Tasks plugin wording, e.g. "every week", "every 3 months", "every 90 days when done".',
    'Reminder results include "indentation" (leading spaces or tabs) and "blockId" (the block identifier without "^", or null).',
    `Dates are YYYY-MM-DD; "today" is the owner's day in ${REMINDERS_TIME_ZONE}.`,
].join(' ');

const PRIORITY_PROPERTY = {
    type: 'string',
    enum: [...REMINDER_PRIORITIES],
};

const NULLABLE_DAY = {
    type: [
        'string',
        'null',
    ],
    pattern: ISO_DAY_PATTERN,
};

const REMINDER_WRITE_ANNOTATIONS = {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
};

const REMINDER_WRITE_RESULT_DESCRIPTION = [
    'Returns "reminder" (the written reminder with its new "line", "raw" and "hash"), "nextOccurrence" (the new reminder of a completed recurring reminder, or null),',
    'the new file "hash" for the next reminder write in the same note, and "diff".',
    DIFF_PRESENTATION_DESCRIPTION,
].join(' ');

const reminders_list: ToolDefinition = {
    title: 'List Obsidian reminders',
    description: [
        'Lists the reminders of the owner\'s Obsidian vault with their note "path", "line", the file "hash" and the line as written ("raw").',
        REMINDER_FORMAT_DESCRIPTION,
        'When displaying reminders to the user, copy each reminder\'s "raw" field verbatim. Preserve the original language, wording, spelling, checkbox, links, URLs, emojis, tags and dates. Do not translate, paraphrase, shorten, remove links or reconstruct reminders from parsed fields. Preserve the returned order. Put any explanation outside the copied reminder text. Follow this unless the user explicitly requests a different presentation.',
        'All filters are optional and combine with AND. Without filters it lists every reminder, also closed ones.',
        '"dailyNote" gives exactly the reminder list of that daily note in Obsidian: the reminders closed on that day, and on the active note (today or a future day) also the open reminders dated on or before it and the undated open reminders of normal or higher priority.',
        'Reminders are sorted by priority, then note path, then line.',
        'Lines that look like reminders but cannot be read (e.g. an invalid date) are not listed; they are counted in "parseErrors".',
        PAGED_RESULT_DESCRIPTION,
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            dailyNote: {
                type: 'string',
                description: `"today" or a day YYYY-MM-DD: list the reminders that the daily note of that day shows. "today" is the owner's day in ${REMINDERS_TIME_ZONE}; the result tells the day in "dailyNote".`,
            },
            status: {
                type: 'array',
                items: {
                    type: 'string',
                    enum: [...REMINDER_STATUSES],
                },
                minItems: 1,
                description: 'Only reminders with one of these statuses.',
            },
            priority: {
                type: 'array',
                items: PRIORITY_PROPERTY,
                minItems: 1,
                description: 'Only reminders with one of these priorities.',
            },
            queries: {
                type: 'array',
                items: {
                    type: 'string',
                    minLength: 1,
                    maxLength: SEARCH_LIMITS.maxQueryLength,
                },
                minItems: 1,
                maxItems: SEARCH_LIMITS.maxQueries,
                description: 'Literal texts to find in the reminder description, case-insensitive, as in obsidian-search. Send several languages and word forms.',
            },
            match: {
                type: 'string',
                enum: [
                    'any',
                    'all',
                ],
                description: '"any" (default): the description contains at least one query. "all": it contains every query.',
            },
            wholeWord: {
                type: 'boolean',
                description: 'Match whole words only. Default: false.',
            },
            dueDateFrom: {
                type: 'string',
                pattern: ISO_DAY_PATTERN,
                description: 'Only reminders due on or after this day. Reminders without a due date are excluded.',
            },
            dueDateTo: {
                type: 'string',
                pattern: ISO_DAY_PATTERN,
                description: 'Only reminders due on or before this day. Reminders without a due date are excluded.',
            },
            closedFrom: {
                type: 'string',
                pattern: ISO_DAY_PATTERN,
                description: 'Only reminders done or cancelled on or after this day.',
            },
            closedTo: {
                type: 'string',
                pattern: ISO_DAY_PATTERN,
                description: 'Only reminders done or cancelled on or before this day.',
            },
            folder: SCOPE_PROPERTIES.folder,
            glob: SCOPE_PROPERTIES.glob,
            ...pagingProperties(REMINDERS_LIST_LIMITS, { items: 'Reminders' }),
        },
        additionalProperties: false,
    },
    annotations: READ_ONLY,
};

const reminders_create: ToolDefinition = {
    title: 'Add an Obsidian reminder',
    description: [
        'Adds one open reminder to an existing note of the owner\'s Obsidian vault; the server writes the reminder line.',
        REMINDER_FORMAT_DESCRIPTION,
        `When the user names no note, follow the vault rule: path "${DEFAULT_REMINDERS_NOTE_PATH}", "afterLine": 0 and "blankLinesAfter": 1, so the reminder is the first line, separated by a blank line.`,
        'For another note, read it with obsidian-read and "lineNumbers": true, and choose the line to insert after. The reminder cannot go inside frontmatter, a code block, an HTML block or a table.',
        'Pass the note "hash" (from obsidian-read, obsidian-reminders_list or the previous reminder write) as "expectedHash"; if the note changed, the call fails with a conflict and you must read it again.',
        'Set "dueDate" only when the user gives a date or deadline. A recurring reminder needs "dueDate".',
        REMINDER_WRITE_RESULT_DESCRIPTION,
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            path: {
                type: 'string',
                description: `Vault-relative path of an existing note, e.g. "${DEFAULT_REMINDERS_NOTE_PATH}".`,
            },
            expectedHash: {
                type: 'string',
                description: 'The latest "hash" of this note.',
            },
            afterLine: {
                type: 'integer',
                minimum: 0,
                description: 'Insert the reminder after this line number of the file; 0 puts it at the top.',
            },
            blankLinesBefore: {
                type: 'integer',
                minimum: 0,
                maximum: REMINDER_WRITE_LIMITS.maxBlankLines,
                description: 'Empty lines to add before the reminder; none at the top of the file. Default: 0.',
            },
            blankLinesAfter: {
                type: 'integer',
                minimum: 0,
                maximum: REMINDER_WRITE_LIMITS.maxBlankLines,
                description: 'Empty lines to add after the reminder; none at the end of the file. Default: 0.',
            },
            description: {
                type: 'string',
                minLength: 1,
                maxLength: REMINDER_WRITE_LIMITS.maxDescriptionLength,
                description: 'The reminder text, in the user\'s words. Wikilinks are fine.',
            },
            source: {
                type: 'string',
                maxLength: REMINDER_WRITE_LIMITS.maxSourceLength,
                description: 'Who created the reminder. Default: "Agent".',
            },
            priority: {
                ...PRIORITY_PROPERTY,
                description: 'Default: "normal".',
            },
            dueDate: {
                type: 'string',
                pattern: ISO_DAY_PATTERN,
                description: 'The day the reminder is for, YYYY-MM-DD.',
            },
            recurrence: {
                type: 'string',
                maxLength: REMINDER_WRITE_LIMITS.maxRecurrenceLength,
                description: 'E.g. "every month" or "every 2 weeks when done".',
            },
        },
        required: [
            'path',
            'expectedHash',
            'afterLine',
            'description',
        ],
        additionalProperties: false,
    },
    annotations: REMINDER_WRITE_ANNOTATIONS,
};

const reminders_update: ToolDefinition = {
    title: 'Change an Obsidian reminder',
    description: [
        'Changes one reminder of the owner\'s Obsidian vault, found by "path" and "line" from obsidian-reminders_list or a previous reminder write.',
        REMINDER_FORMAT_DESCRIPTION,
        '"changes" is partial: a given field replaces the value, null clears it, and an omitted field stays.',
        'Done or cancelled without "closedDate" sets it to today; back to open clears it.',
        'Completing a recurring reminder requires "dueDate" and adds its next occurrence below the reminder and its nested content. The next due date counts from the current one, or from the completion day with "when done".',
        'Pass the note "hash" as "expectedHash"; if the note changed, the call fails with a conflict: list or read again to get the new line and hash.',
        'There is no delete: mark a reminder done or cancelled instead.',
        REMINDER_WRITE_RESULT_DESCRIPTION,
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            path: {
                type: 'string',
                description: 'Vault-relative note path.',
            },
            line: {
                type: 'integer',
                minimum: 1,
                description: 'The line number of the reminder in the file.',
            },
            expectedHash: {
                type: 'string',
                description: 'The latest "hash" of this note.',
            },
            changes: {
                type: 'object',
                minProperties: 1,
                properties: {
                    status: {
                        type: 'string',
                        enum: [...REMINDER_STATUSES],
                    },
                    description: {
                        type: 'string',
                        minLength: 1,
                        maxLength: REMINDER_WRITE_LIMITS.maxDescriptionLength,
                    },
                    source: {
                        type: [
                            'string',
                            'null',
                        ],
                        maxLength: REMINDER_WRITE_LIMITS.maxSourceLength,
                    },
                    priority: PRIORITY_PROPERTY,
                    dueDate: NULLABLE_DAY,
                    closedDate: NULLABLE_DAY,
                    recurrence: {
                        type: [
                            'string',
                            'null',
                        ],
                        maxLength: REMINDER_WRITE_LIMITS.maxRecurrenceLength,
                    },
                },
                additionalProperties: false,
            },
        },
        required: [
            'path',
            'line',
            'expectedHash',
            'changes',
        ],
        additionalProperties: false,
    },
    annotations: {
        ...REMINDER_WRITE_ANNOTATIONS,
        destructiveHint: true,
    },
};

const download: ToolDefinition = {
    title: 'Download an Obsidian file',
    description: [
        'Returns metadata only for one vault file up to 25 MiB: path, name, MIME type, size, SHA-256 hash, chunkSize in original bytes and chunkCount. Retrieve bytes with download_chunk using path, expectedHash and zero-based chunkIndex. Empty files have one empty chunk. Reconstruct the bytes in an execution environment and verify the whole SHA-256 before analysis; this is not automatic ChatGPT attachment import. A legacy authenticated MCP resource link is also returned for compatible clients. No public URL is created.',
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            path: {
                type: 'string',
                description: 'Exact vault-relative file path including extension.',
            },
        },
        required: ['path'],
        additionalProperties: false,
    },
    annotations: READ_ONLY,
};

const download_chunk: ToolDefinition = {
    title: 'Download a chunk of an Obsidian file',
    description: [
        'Returns up to 12 KiB of original file bytes encoded as base64 in data, with path, size, hash, chunkSize, chunkCount, chunkIndex, offset, byteCount, encoding and isLast. First call download for metadata; pass its hash as expectedHash and request indexes 0 through chunkCount minus one. Every request revalidates and hashes the entire file up to 25 MiB; a changed hash returns conflict and requires restarting. Decode each chunk separately, concatenate by index, verify size and whole-file SHA-256 before opening. Bytes may be retained in authenticated in-memory operation results like other tool results; do not copy base64 into user-facing prose. Requires client execution tools to reconstruct files and does not promise a native ChatGPT attachment.',
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            path: {
                type: 'string',
                description: 'Exact vault-relative file path from download metadata.',
            },
            expectedHash: {
                type: 'string',
                pattern: '^[a-f0-9]{64}$',
                description: 'Whole-file SHA-256 hash from download metadata.',
            },
            chunkIndex: {
                type: 'integer',
                minimum: 0,
                description: 'Zero-based index; must be less than chunkCount.',
            },
        },
        required: [
            'path',
            'expectedHash',
            'chunkIndex',
        ],
        additionalProperties: false,
    },
    annotations: READ_ONLY,
};

const upload: ToolDefinition = {
    title: 'Upload a file to Obsidian',
    description: [
        'Saves a user-provided file to an exact vault-relative path, creating parent folders. Accepts ChatGPT file references, not local filesystem paths or base64.',
        'Downloads the original bytes from the temporary download_url. Maximum 25 MiB and 60 seconds for download; expired URLs require a fresh file reference.',
        'Refuses existing destinations. Returns path, size and SHA-256 hash. No file contents or signed URLs are returned.',
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            path: {
                type: 'string',
                description: 'Exact destination including extension, e.g. @senaev/finances/transactions/2026-10.csv.',
            },
            file: {
                type: 'object',
                properties: {
                    download_url: { type: 'string' },
                    file_id: { type: 'string' },
                    mime_type: { type: 'string' },
                    file_name: { type: 'string' },
                },
                required: [
                    'download_url',
                    'file_id',
                ],
                additionalProperties: false,
            },
        },
        required: [
            'path',
            'file',
        ],
        additionalProperties: false,
    },
    _meta: { 'openai/fileParams': ['file'] },
    annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
    },
};

const deleteFile: ToolDefinition = {
    title: 'Move an Obsidian file to trash',
    description: [
        'Moves one note or attachment to recoverable .trash/mcp storage. Never permanently deletes it.',
        'Read or list the file first and pass its hash as expectedHash. Directories are not accepted.',
        'Returns trashPath and affected backlinks; note contents are not rewritten. Restore through the vault filesystem.',
        'Cancellation can leave a trash copy alongside the original; inspect changedPaths before retrying.',
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            path: {
                type: 'string',
                description: 'Exact vault-relative file path.',
            },
            expectedHash: {
                type: 'string',
                description: 'Latest SHA-256 hash from obsidian-read or obsidian-list with includeAttachments.',
            },
        },
        required: [
            'path',
            'expectedHash',
        ],
        additionalProperties: false,
    },
    annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
    },
};

const csv_query: ToolDefinition = {
    title: 'Read and edit vault CSV files with SQL',
    description: [
        'Runs one SQLite statement against temporary tables built from selected CSV files. SELECT returns rows; INSERT/UPDATE/DELETE atomically save the affected CSV; CREATE TABLE initializes a new or zero-byte CSV with header names; ALTER TABLE ADD COLUMN and DROP COLUMN persist column changes. SQL determines the operation; there is no editing flag or separate edit command.',
        'tables is an array of {name, paths?, folder?, expectedHash?}; choose exactly one of paths or folder. Folder discovers only direct .csv children, maps them as one read-only logical SQL table, and ignores subfolders/non-CSV files. Folder selections never accept expectedHash or edits. Files in a table must have identical ordered headers. All source cells are TEXT, including empty strings; no type inference or money/date conversion. Use explicit SQL CAST; SQLite casts are permissive and integer division truncates.',
        'CSV is strict UTF-8, comma-delimited with a header, optional BOM and standard double-quote escaping. Duplicate/empty headers are rejected. Read-only tables add TEXT columns _source_path and _source_record (1-based data record); the mutated table exposes CSV columns only. Those names and rowid aliases are reserved.',
        'Results contain columns and positional rows; integers outside the JavaScript safe range are decimal strings, BLOBs are rejected. Every result includes hashes [{path,hash}] and sources with byte hashes/record counts; single-file responses also include hash. Edits return the saved hash, affectedRows and changed; CSV queries do not compute or return diffs; edits matching no rows preserve the previous bytes/hash. Errors include hashes when readable; unknown/unavailable hashes are null. Files are individual snapshots, not a simultaneous multi-file transaction.',
        'Limits: 16 files across up to 8 tables, 10 MiB total CSV, 50000 data records, 100 columns per file, 64 KiB decoded cell contents per record, 16000 SQL characters, 100 bound positional parameters (64 KiB serialized total), 1000 output rows and 256 KiB serialized query result. maxRows defaults to 200. Truncation is explicit; input is never silently truncated.',
        'Query subprocess: 5 second deadline, one active query, SQLite 64 MiB allocation cap and V8 64 MiB old-space cap. Only approved tables and built-in analytical functions are allowed; PRAGMA, ATTACH, schema changes, triggers, extensions and arbitrary file/network access are unavailable except plain CREATE TABLE for a mapped uninitialized file and ADD/DROP COLUMN on a mapped single-file table. Renaming columns/tables and dropping tables remain unsupported. params accepts strings or null; cast parameters explicitly when needed.',
        'To edit, map the writable table to exactly one explicit path and provide its latest expectedHash. A folder selection is always read-only. Use expectedHash:null only to create a missing file through CREATE TABLE. Reads may combine files; a statement may mutate only one physical CSV. SQL values are TEXT; ADD COLUMN accepts a name with optional TEXT and fills existing rows with empty strings. DROP COLUMN removes its header and cells; at least one column must remain. Schema changes return affectedRows:0 with the saved hash. Constraints, defaults, other types, RETURNING and multi-statement SQL are unsupported. Deleting all rows keeps the header. SQL errors/timeouts/cancellation before publication leave the CSV unchanged. Publication serializes in-process edits and rechecks the source hash; external writers are not transactionally locked.',
        'Optional csv.params.json in the same folder applies one sorting policy to every CSV directly in that folder (no per-file overrides or parent-folder inheritance): {"sort":[{"expression":"occurred_datetime","direction":"DESC"}]}. Expressions use SQLite syntax and approved functions on the edited table only; direction is ASC/DESC. Keys apply in array order with stable ties, computed keys are not CSV columns. No sidecar or an empty sort array preserves row order. Sorting runs on matched edits and schema changes, not SELECT, unmatched edits or merely changing the sidecar. Invalid settings or changed sidecar hashes reject publication. Limits: 16 KiB JSON, 16 sort keys, 1000 characters per expression; SQL comments, parameters and statement separators are unsupported.',
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            tables: {
                type: 'array',
                minItems: 1,
                maxItems: 8,
                items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['name'],
                    properties: {
                        expectedHash: {
                            type: [
                                'string',
                                'null',
                            ],
                            description: 'Latest SHA-256 for a single-path writable table; null creates a missing CSV. Omit for reads. Also acts as a version precondition for reads when supplied.',
                        },
                        name: {
                            type: 'string',
                            pattern: '^[A-Za-z][A-Za-z0-9_]{0,47}$',
                        },
                        paths: {
                            type: 'array',
                            minItems: 1,
                            maxItems: 16,
                            items: { type: 'string' },
                            description: 'Explicit CSV files. Choose paths or folder, not both.',
                        },
                        folder: {
                            type: 'string',
                            minLength: 1,
                            description: 'Vault-relative folder: query its direct CSV children as one read-only table. Does not include nested folders.',
                        },
                    },
                },
            },
            sql: {
                type: 'string',
                minLength: 1,
                maxLength: 16000,
            },
            params: {
                type: 'array',
                maxItems: 100,
                items: {
                    type: [
                        'string',
                        'null',
                    ],
                },
            },
            maxRows: {
                type: 'integer',
                minimum: 1,
                maximum: 1000,
            },
        },
        required: [
            'tables',
            'sql',
        ],
        additionalProperties: false,
    },
    annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
    },
};

const sqlite_query: ToolDefinition = {
    title: 'Read, edit and create vault SQLite databases with SQL',
    description: [
        'Runs SQL against a SQLite database file of the vault (.sqlite, .sqlite3, .db, or .sqlite.gz, which is compressed with gzip; it is unpacked and packed for you). One file is one database with any number of tables, indexes, views and triggers. Name its tables directly, e.g. SELECT * FROM transactions; read its schema with SELECT name, sql FROM sqlite_schema.',
        'expectedHash selects what the SQL may do. Omit it to read: every write is refused. Pass the latest hash of the file to change it. Pass null to create the file, which must not exist yet. A read returns the hash that a change needs.',
        'Any SQL of SQLite works inside the file: INSERT, UPDATE, DELETE, RETURNING, CREATE, ALTER, DROP, PRAGMA, VACUUM, transactions and all built-in functions. sql can be one statement, or a script of several statements separated by semicolons. A script returns no rows and takes no params. The file is saved once, atomically, after the whole SQL succeeds and passes an integrity check; on any error nothing is saved.',
        'attach adds other database files to the query, read-only, each under a name: SELECT * FROM archive.transactions. SQL cannot open files itself: ATTACH, VACUUM INTO a file and extensions are denied. WAL files are rejected: use journal_mode=DELETE.',
        'Results contain columns and positional rows; integers outside the JavaScript safe range are decimal strings, and BLOBs are rejected (use hex()). changes counts the changed rows, including those changed by triggers. changed tells whether the file was saved, and hash is its current hash.',
        'Limits: 25 MiB for all databases of a query, unpacked, 16000 SQL characters, 100 positional parameters (strings or null, 64 KiB in total; CAST them when needed), 1000 output rows (maxRows defaults to 200) and 256 KiB of results; truncated tells when rows were left out. A query runs for at most 5 seconds, one at a time. Obsidian Sync does not sync files above the limit of its plan, 5 MB on Standard: VACUUM after a large delete keeps a file small.',
        VAULT_RULES,
    ].join(' '),
    inputSchema: {
        type: 'object',
        properties: {
            ...MANAGED_TOOL_PROPERTIES,
            path: {
                type: 'string',
                minLength: 1,
                maxLength: 1024,
                description: 'Vault-relative .sqlite, .sqlite3, .db or .sqlite.gz file that the SQL works on.',
            },
            expectedHash: {
                type: [
                    'string',
                    'null',
                ],
                description: 'Omit to read. Latest SHA-256 of the file to change it. null to create it.',
            },
            sql: {
                type: 'string',
                minLength: 1,
                maxLength: 16000,
                description: 'One SQL statement, or a script of several statements.',
            },
            params: {
                type: 'array',
                maxItems: 100,
                items: {
                    type: [
                        'string',
                        'null',
                    ],
                },
                description: 'Values for the ? placeholders of a single statement.',
            },
            maxRows: {
                type: 'integer',
                minimum: 1,
                maximum: 1000,
            },
            attach: {
                type: 'array',
                maxItems: 9,
                items: {
                    type: 'object',
                    additionalProperties: false,
                    required: [
                        'name',
                        'path',
                    ],
                    properties: {
                        name: {
                            type: 'string',
                            pattern: '^[A-Za-z][A-Za-z0-9_]{0,47}$',
                            description: 'Name of this database in SQL; not main or temp.',
                        },
                        path: {
                            type: 'string',
                            description: 'Vault-relative .sqlite, .sqlite3, .db or .sqlite.gz file.',
                        },
                    },
                },
                description: 'Other databases that the SQL can read but not change.',
            },
        },
        required: [
            'path',
            'sql',
        ],
        additionalProperties: false,
    },
    annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
    },
};

/** In the order that `tools/list` shows them. */
export const VAULT_TOOL_DEFINITIONS = {
    csv_query,
    sqlite_query,
    download,
    download_chunk,
    upload,
    delete: deleteFile,
    list,
    search,
    read,
    links,
    create,
    patch,
    move,
    diary_append,
    diary_tracking_set,
    reminders_list,
    reminders_create,
    reminders_update,
} as const satisfies Record<VaultCommandName, ToolDefinition>;

export type VaultToolName = VaultCommandName;

export const VAULT_TOOL_NAMES = getObjectKeys(VAULT_TOOL_DEFINITIONS) as VaultToolName[];

export function isVaultToolName(name: unknown): name is VaultToolName {
    return isString(name) && hasOwnProperty(VAULT_TOOL_DEFINITIONS, name);
}

/** The argument keys a tool accepts: exactly the properties of its input schema. */
export function getVaultToolArgumentKeys(name: VaultToolName): string[] {
    return getToolArgumentKeys(VAULT_TOOL_DEFINITIONS[name]);
}

export const VAULT_MCP_TOOL_DEFINITIONS = {
    ...VAULT_TOOL_DEFINITIONS,
    ...OPERATION_TOOL_DEFINITIONS,
};
