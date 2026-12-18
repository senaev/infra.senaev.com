import {
    describe, expect, it,
} from 'vitest';
import { getObjectKeys } from 'senaev-utils/src/utils/Object/getObjectKeys/getObjectKeys';

import {
    formatJobSearchRoundAnswer, JOB_SEARCH_ROUND_ANSWER_SCHEMA, parseJobSearchRoundAnswer,
} from './jobSearchRoundAnswer';

const fullAnswer = {
    apply: {
        title: 'Company A, Staff Engineer',
        text: 'A Staff role. See [[Job Requirements]].',
        link: 'https://example.com/jobs/1',
        coverLetter: 'Dear Company A team,\n\nMy name is […].',
    },
    followUps: [
        '[[Career opportunities in Company B]]: the first call is tomorrow at 10:00 CET; read the questions in the file.',
        '[[Career opportunities in Company C]]: send the take-home task by the day after tomorrow.',
    ],
    improveFramework: {
        title: 'add a source to [[Job Search Sources]]',
        text: 'Two companies were found only there. Proposed text:',
        proposedText: '## Source\n\n- **How:** read `/jobs.rss`.',
    },
    improveChances: {
        title: 'add a Staff-level block to the CV',
        text: 'Three rejections at application review.',
    },
    broken: 'Nothing that only you can fix.',
};

const fullAnswerJson = JSON.stringify(fullAnswer);

/** Parses the JSON of `value`, as the round would send it. */
function parse(value: unknown) {
    const json = JSON.stringify(value);

    return parseJobSearchRoundAnswer(json);
}

describe('parseJobSearchRoundAnswer', () => {
    it('reads a full answer', () => {
        const result = parseJobSearchRoundAnswer(fullAnswerJson);

        expect(result).toEqual({ answer: fullAnswer });
    });

    it('reads JSON wrapped in a json code block', () => {
        const result = parseJobSearchRoundAnswer(`\`\`\`json\n${fullAnswerJson}\n\`\`\``);

        expect(result).toEqual({ answer: fullAnswer });
    });

    it('treats null, empty and missing optional fields as absent', () => {
        const result = parse({
            apply: {
                title: 'nothing this round',
                text: 'No new position fits.',
                link: null,
                coverLetter: '',
            },
            improveFramework: {
                title: 'nothing',
                text: 'No change.',
            },
            improveChances: {
                title: 'practice live coding',
                text: 'Company B asks for it.',
            },
        });

        expect(result).toEqual({
            answer: {
                apply: {
                    title: 'nothing this round',
                    text: 'No new position fits.',
                    link: undefined,
                    coverLetter: undefined,
                },
                followUps: [],
                improveFramework: {
                    title: 'nothing',
                    text: 'No change.',
                    proposedText: undefined,
                },
                improveChances: {
                    title: 'practice live coding',
                    text: 'Company B asks for it.',
                },
                broken: undefined,
            },
        });
    });

    it('refuses a follow-up in the old object format', () => {
        const result = parse({
            ...fullAnswer,
            followUps: [
                {
                    title: '[[Career opportunities in Company B]], the coding invite',
                    text: 'Check your email.',
                },
            ],
        });

        expect(result).toEqual({ error: 'each item of "followUps" must be a non-empty string' });
    });

    it('ignores a referral and a follow-up note from an answer in the old format', () => {
        const result = parse({
            ...fullAnswer,
            followUpNote: '[[Career opportunities in Company C]] waits for the company.',
            apply: {
                ...fullAnswer.apply,
                referral: {
                    text: 'nobody in my notes works there.',
                    message: null,
                },
            },
        });

        expect(result).toEqual({ answer: fullAnswer });
    });

    it('refuses text that is not JSON, with the position but without the text', () => {
        const markdown = parseJobSearchRoundAnswer('Company A: apply');
        const trailingComma = parseJobSearchRoundAnswer('{"apply": {"title": "Company A",\n  },\n}');

        expect(markdown).toEqual({ error: 'the answer is not JSON' });
        expect(trailingComma).toEqual({ error: 'the answer is not JSON at position 35 (line 2 column 3)' });
    });

    it('gives the CLI a strict schema with every field of the answer', () => {
        expect(JOB_SEARCH_ROUND_ANSWER_SCHEMA).toMatchObject({
            type: 'object',
            required: getObjectKeys(fullAnswer),
            additionalProperties: false,
        });
    });

    it('names the missing field', () => {
        const result = parse({
            ...fullAnswer,
            improveChances: { title: 'x' },
        });

        expect(result).toEqual({ error: '"text" must be a non-empty string' });
    });

    it('refuses a follow-up list that is not an array', () => {
        const result = parse({
            ...fullAnswer,
            followUps: 'none',
        });

        expect(result).toEqual({ error: '"followUps" must be an array' });
    });
});

describe('formatJobSearchRoundAnswer', () => {
    it('renders every part in order, with drafts in quotes and follow-ups as a list', () => {
        const parsed = parseJobSearchRoundAnswer(fullAnswerJson);

        if (!('answer' in parsed)) {
            throw new Error(parsed.error);
        }

        const text = formatJobSearchRoundAnswer(parsed.answer, {
            date: '2026-12-04',
            time: '04:00',
            engine: 'Claude Code',
        });
        const paragraphs = text.split('\n\n');

        expect(paragraphs).toEqual([
            '**Job search round, 2026-12-04 (Claude Code)**',
            '### Apply: Company A, Staff Engineer',
            'A Staff role. See [[Job Requirements]].',
            'https://example.com/jobs/1',
            '> Dear Company A team,\n>\n> My name is […].',
            '### Follow up',
            '- [[Career opportunities in Company B]]: the first call is tomorrow at 10:00 CET; read the questions in the file.\n- [[Career opportunities in Company C]]: send the take-home task by the day after tomorrow.',
            '### Improve the framework: add a source to [[Job Search Sources]]',
            'Two companies were found only there. Proposed text:',
            '> ## Source\n>\n> - **How:** read `/jobs.rss`.',
            '### Improve my chances: add a Staff-level block to the CV',
            'Three rejections at application review.',
            '### What\'s broken',
            'Nothing that only you can fix.',
            'Details: LLM Work Log, 2026-12-04 04:00 UTC',
        ]);
    });

    it('says when nothing needs a follow-up, and drops the period that ends a title', () => {
        const text = formatJobSearchRoundAnswer({
            apply: {
                title: 'nothing this round.',
                text: 'No new position fits.',
                link: undefined,
                coverLetter: undefined,
            },
            followUps: [],
            improveFramework: {
                title: 'nothing',
                text: 'No change.',
                proposedText: undefined,
            },
            improveChances: {
                title: 'practice live coding',
                text: 'Company B asks for it.',
            },
            broken: undefined,
        }, {
            date: '2026-12-04',
            time: '04:00',
            engine: 'Codex',
        });
        const paragraphs = text.split('\n\n');

        expect(paragraphs).toEqual([
            '**Job search round, 2026-12-04 (Codex)**',
            '### Apply: nothing this round',
            'No new position fits.',
            '### Follow up',
            'Nothing is due in the next three days.',
            '### Improve the framework: nothing',
            'No change.',
            '### Improve my chances: practice live coding',
            'Company B asks for it.',
            'Details: LLM Work Log, 2026-12-04 04:00 UTC',
        ]);
    });
});
