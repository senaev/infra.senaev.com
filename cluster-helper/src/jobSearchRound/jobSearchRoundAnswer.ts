import { isObject } from 'senaev-utils/src/types/Object/Object';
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
        referral: {
            text: string;
            message: string | undefined;
        } | undefined;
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

/** The format of `JobSearchRoundAnswer` for the prompt: the LLM learns it only from here. */
export const JOB_SEARCH_ROUND_ANSWER_FORMAT = `Answer with one JSON object and nothing around it. I turn it into the message: I add the headings with the kinds, the first and last lines, and the \`>\` quotes of the drafts.

{
  "apply": {
    "title": "the company and the role, or what to say when nothing is worth applying",
    "text": "what to do and why",
    "link": "the link to the posting, or null",
    "coverLetter": "the draft cover letter, or null",
    "referral": {
      "text": "who can refer me and how, or that there is nobody",
      "message": "the draft message to them, or null"
    }
  },
  "followUps": [
    {
      "title": "the company file link and the subject",
      "text": "what to do and why",
      "message": "the draft message, or null"
    }
  ],
  "followUpNote": "one line about the companies that wait and need no move from me, or null",
  "improveFramework": {
    "title": "the change in short",
    "text": "what to change and why",
    "proposedText": "the text to add to a note, or null"
  },
  "improveChances": {
    "title": "the change in short",
    "text": "what to change, why, and the first concrete step"
  },
  "broken": "the What's broken paragraph, or null"
}

Every "title" and "text" is required. "followUps" is an empty list when nothing needs my move; "referral" is null when there is no posting. "title" and "text" are Markdown with Obsidian links such as [[Career opportunities in Company A]]. Drafts and "proposedText" are plain text with newlines, without \`>\`.`;

class InvalidAnswerError extends Error {}

function readString(object: Record<string, unknown>, key: string): string {
    const value = object[key];

    if (!isString(value) || value.trim() === '') {
        throw new InvalidAnswerError(`"${key}" must be a non-empty string`);
    }

    return value;
}

/** An absent field may also come as `null` or an empty string; so may an absent `referral`. */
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
    const referral = apply.referral === undefined || apply.referral === null || apply.referral === ''
        ? undefined
        : readObject(apply, 'referral');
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
            referral: referral === undefined
                ? undefined
                : {
                    text: readString(referral, 'text'),
                    message: readOptionalString(referral, 'message'),
                },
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

/** The structured answer, or the reason why the text is not one. */
export function parseJobSearchRoundAnswer(text: string): { answer: JobSearchRoundAnswer } | { error: string } {
    let json: unknown;

    try {
        const extractJsonResult = extractJson(text);

        json = JSON.parse(extractJsonResult);
    } catch {
        return { error: 'the answer is not JSON' };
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
        apply.referral === undefined ? undefined : `Referral: ${apply.referral.text.trim()}`,
        quote(apply.referral?.message),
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
