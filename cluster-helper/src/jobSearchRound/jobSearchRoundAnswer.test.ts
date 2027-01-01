import {
    describe, expect, it,
} from 'vitest';
import { getObjectKeys } from 'senaev-utils/src/utils/Object/getObjectKeys/getObjectKeys';

import {
    formatJobSearchRoundAnswer, JOB_SEARCH_ROUND_ANSWER_SCHEMA, toJobSearchRoundAnswer,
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

describe('toJobSearchRoundAnswer', () => {
    it('reads a full answer', () => {
        const result = toJobSearchRoundAnswer(fullAnswer);

        expect(result).toEqual(fullAnswer);
    });

    it('treats null, empty and missing optional fields as absent', () => {
        const result = toJobSearchRoundAnswer({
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
        });
    });

    it('refuses a follow-up in the old object format', () => {
        const answer = {
            ...fullAnswer,
            followUps: [
                {
                    title: '[[Career opportunities in Company B]], the coding invite',
                    text: 'Check your email.',
                },
            ],
        };

        expect(() => toJobSearchRoundAnswer(answer)).toThrow('each item of "followUps" must be a non-empty string');
    });

    it('ignores a referral and a follow-up note from an answer in the old format', () => {
        const result = toJobSearchRoundAnswer({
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

        expect(result).toEqual(fullAnswer);
    });

    it('refuses a value that is not an object', () => {
        expect(() => toJobSearchRoundAnswer([])).toThrow('the answer must be a JSON object');
    });

    it('gives the CLI a strict schema with every field of the answer', () => {
        expect(JOB_SEARCH_ROUND_ANSWER_SCHEMA).toMatchObject({
            type: 'object',
            required: getObjectKeys(fullAnswer),
            additionalProperties: false,
        });
    });

    it('names the missing field', () => {
        const answer = {
            ...fullAnswer,
            improveChances: { title: 'x' },
        };

        expect(() => toJobSearchRoundAnswer(answer)).toThrow('"text" must be a non-empty string');
    });

    it('refuses a follow-up list that is not an array', () => {
        const answer = {
            ...fullAnswer,
            followUps: 'none',
        };

        expect(() => toJobSearchRoundAnswer(answer)).toThrow('"followUps" must be an array');
    });
});

describe('formatJobSearchRoundAnswer', () => {
    it('renders every part in order, with drafts in quotes and follow-ups as a list', () => {
        const text = formatJobSearchRoundAnswer(fullAnswer, {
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
