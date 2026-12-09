import { isObject } from 'senaev-utils/src/types/Object/Object';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { isString } from 'senaev-utils/src/utils/String/isString';

/**
 * The answer of a job search round, as step 5 of the "LLM Job Search Playbook" note asks for it.
 * Texts are Markdown with Obsidian `[[links]]`; drafts are plain text, quoted by the formatter.
 */
export type JobSearchRoundAnswer = {
    apply: {
        title: string;
        text: string;
        link: string | undefined;
        coverLetter: string | undefined;
    };
    followUps: {
        title: string;
        text: string;
        message: string | undefined;
    }[];
    /** The companies that wait for an answer and need no move from me. */
    followUpNote: string | undefined;
    improveFramework: {
        title: string;
        text: string;
        proposedText: string | undefined;
    };
    improveChances: {
        title: string;
        text: string;
    };
    broken: string | undefined;
};

function stringSchema(description: string) {
    return {
        type: 'string',
        description,
    };
}

function nullableStringSchema(description: string) {
    return {
        type: [
            'string',
            'null',
        ],
        description,
    };
}

/** An object whose properties are all required, as the strict schemas of Codex need. */
function objectSchema(properties: Record<string, Record<string, unknown>>) {
    return {
        type: 'object',
        properties,
        required: Object.keys(properties),
        additionalProperties: false,
    };
}

/**
 * The JSON Schema of `JobSearchRoundAnswer`, given to the CLI, which makes the answer match it.
 * Its descriptions are how the LLM learns what goes where.
 */
export const JOB_SEARCH_ROUND_ANSWER_SCHEMA: Record<string, unknown> = objectSchema({
    apply: objectSchema({
        title: stringSchema('the company and the role, or what to say when nothing is worth applying'),
        text: stringSchema('what to do and why, at most 135 words and one link'),
        link: nullableStringSchema('the link to the posting, or null'),
        coverLetter: nullableStringSchema('the draft cover letter, or null'),
    }),
    followUps: {
        type: 'array',
        description: 'an empty list when nothing needs my move',
        items: objectSchema({
            title: stringSchema('the company file link and the subject'),
            text: stringSchema('what to do and why, in one sentence'),
            message: nullableStringSchema('the draft message, or null'),
        }),
    },
    followUpNote: nullableStringSchema('one line about the companies that wait and need no move from me, or null'),
    improveFramework: objectSchema({
        title: stringSchema('the change in short'),
        text: stringSchema('what to change and why'),
        proposedText: nullableStringSchema('the text to add to a note, or null'),
    }),
    improveChances: objectSchema({
        title: stringSchema('the change in short'),
        text: stringSchema('what to change, why, and the first concrete step'),
    }),
    broken: nullableStringSchema('the What\'s broken paragraph, or null'),
});

/** The rules of the answer for the prompt; its fields are in `JOB_SEARCH_ROUND_ANSWER_SCHEMA`. */
export const JOB_SEARCH_ROUND_ANSWER_FORMAT = 'Answer with the JSON object of the schema that this run gives. I turn it into the message: I add the headings with the kinds, the first and last lines, and the `>` quotes of the drafts. "title" and "text" are Markdown with Obsidian links such as [[Career opportunities in Company A]]. Drafts and "proposedText" are plain text with newlines, without `>`.';

class InvalidAnswerError extends Error {}

function readString(object: Record<string, unknown>, key: string): string {
    const value = object[key];

    if (!isString(value) || value.trim() === '') {
        throw new InvalidAnswerError(`"${key}" must be a non-empty string`);
    }

    return value;
}

/** An absent field may also come as `null` or an empty string. */
function readOptionalString(object: Record<string, unknown>, key: string): string | undefined {
    const value = object[key];

    if (value === undefined || value === null || value === '') {
        return undefined;
    }

    if (!isString(value)) {
        throw new InvalidAnswerError(`"${key}" must be a string`);
    }

    return value;
}

function readObject(object: Record<string, unknown>, key: string): Record<string, unknown> {
    const value = object[key];

    if (!isObject(value)) {
        throw new InvalidAnswerError(`"${key}" must be an object`);
    }

    return value;
}

/** The JSON of the answer, also when the agent wrapped it in a ```json code block. */
function extractJson(text: string): string {
    const trimmed = text.trim();

    if (!trimmed.startsWith('```')) {
        return trimmed;
    }

    const firstLineEnd = trimmed.indexOf('\n');
    const closingFence = trimmed.lastIndexOf('```');

    if (firstLineEnd === -1 || closingFence <= firstLineEnd) {
        return trimmed;
    }

    return trimmed.slice(firstLineEnd + 1, closingFence);
}

function toAnswer(json: unknown): JobSearchRoundAnswer {
    if (!isObject(json)) {
        throw new InvalidAnswerError('the answer must be a JSON object');
    }

    const apply = readObject(json, 'apply');
    const followUps = json.followUps ?? [];

    if (!Array.isArray(followUps)) {
        throw new InvalidAnswerError('"followUps" must be an array');
    }

    const improveFramework = readObject(json, 'improveFramework');
    const improveChances = readObject(json, 'improveChances');

    return {
        apply: {
            title: readString(apply, 'title'),
            text: readString(apply, 'text'),
            link: readOptionalString(apply, 'link'),
            coverLetter: readOptionalString(apply, 'coverLetter'),
        },
        followUps: followUps.map((item: unknown) => {
            if (!isObject(item)) {
                throw new InvalidAnswerError('each item of "followUps" must be an object');
            }

            return {
                title: readString(item, 'title'),
                text: readString(item, 'text'),
                message: readOptionalString(item, 'message'),
            };
        }),
        followUpNote: readOptionalString(json, 'followUpNote'),
        improveFramework: {
            title: readString(improveFramework, 'title'),
            text: readString(improveFramework, 'text'),
            proposedText: readOptionalString(improveFramework, 'proposedText'),
        },
        improveChances: {
            title: readString(improveChances, 'title'),
            text: readString(improveChances, 'text'),
        },
        broken: readOptionalString(json, 'broken'),
    };
}

/**
 * Where `JSON.parse` failed, e.g. "at position 27 (line 2 column 3)". Only this part of its message:
 * the rest can quote the answer, and the reason is logged.
 */
function jsonErrorPosition(error: unknown): string | undefined {
    const message = stringifyUnknownError(error);
    const start = message.indexOf('at position ');

    return start === -1 ? undefined : message.slice(start);
}

/** The structured answer, or the reason why the text is not one. */
export function parseJobSearchRoundAnswer(text: string): { answer: JobSearchRoundAnswer } | { error: string } {
    let json: unknown;

    try {
        const extractJsonResult = extractJson(text);

        json = JSON.parse(extractJsonResult);
    } catch (error) {
        const position = jsonErrorPosition(error);

        return { error: position === undefined ? 'the answer is not JSON' : `the answer is not JSON ${position}` };
    }

    try {
        return { answer: toAnswer(json) };
    } catch (error) {
        if (error instanceof InvalidAnswerError) {
            return { error: error.message };
        }

        throw error;
    }
}

/** A draft as a `>` quote, or nothing when there is no draft. */
function quote(text: string | undefined): string | undefined {
    if (text === undefined) {
        return undefined;
    }

    return text
        .trim()
        .split('\n')
        .map((line) => line.trim() === '' ? '>' : `> ${line}`)
        .join('\n');
}

/**
 * A section heading. Level 3, because the LLM Recommendations Log puts each record under its own
 * level 2 heading.
 */
function heading(title: string): string {
    return `### ${title}`;
}

/** A recommendation: a heading with its kind and title, then its text. */
function recommendation(kind: string, { title, text }: { title: string; text: string }): string[] {
    const trimmed = title.trim();
    const withoutPeriod = trimmed.endsWith('.') ? trimmed.slice(0, -1) : trimmed;

    return [
        heading(`${kind}: ${withoutPeriod}`),
        text.trim(),
    ];
}

/** The answer as one Markdown message: the same text goes to Telegram and to the LLM Recommendations Log. */
export function formatJobSearchRoundAnswer(answer: JobSearchRoundAnswer, date: string, time: string): string {
    const {
        apply, followUps, followUpNote, improveFramework, improveChances, broken,
    } = answer;
    const brokenParagraphs = broken === undefined
        ? []
        : [
            heading('What\'s broken'),
            broken.trim(),
        ];
    const followUpParagraphs = followUps.length === 0
        ? [
            heading('Follow up'),
            'Nothing needs your move now.',
        ]
        : followUps.flatMap((followUp) => [
            ...recommendation('Follow up', followUp),
            quote(followUp.message),
        ]);
    const paragraphs = [
        `**Job search round, ${date}**`,
        ...recommendation('Apply', apply),
        apply.link?.trim(),
        quote(apply.coverLetter),
        ...followUpParagraphs,
        followUpNote?.trim(),
        ...recommendation('Improve the framework', improveFramework),
        quote(improveFramework.proposedText),
        ...recommendation('Improve my chances', improveChances),
        ...brokenParagraphs,
        `Details: LLM Work Log, ${date} ${time} UTC`,
    ];

    return paragraphs.filter(isString).join('\n\n');
}
