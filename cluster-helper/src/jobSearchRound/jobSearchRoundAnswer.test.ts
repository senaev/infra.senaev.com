import {
    describe, expect, it,
} from 'vitest';

import { formatJobSearchRoundAnswer, parseJobSearchRoundAnswer } from './jobSearchRoundAnswer';

const fullAnswer = {
    apply: {
        title: 'Company A, Staff Engineer',
        text: 'A Staff role. See [[Job Requirements]].',
        link: 'https://example.com/jobs/1',
        coverLetter: 'Dear Company A team,\n\nMy name is […].',
        referral: {
            text: 'nobody in my notes works there.',
            message: 'Hi […], could you refer me?',
        },
    },
    followUps: [
        {
            title: '[[Career opportunities in Company B]], the coding invite',
            text: 'Check your email.',
            message: 'Hi […], when should I expect the invite?',
        },
    ],
    followUpNote: '[[Career opportunities in Company C]] waits for the company.',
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
                referral: null,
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
                    referral: undefined,
                },
                followUps: [],
                followUpNote: undefined,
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

    it('treats an empty referral as absent', () => {
        const result = parse({
            ...fullAnswer,
            apply: {
                ...fullAnswer.apply,
                referral: '',
            },
        });

        expect(result).toEqual({
            answer: {
                ...fullAnswer,
                apply: {
                    ...fullAnswer.apply,
                    referral: undefined,
                },
            },
        });
    });

    it('refuses a referral that is not an object', () => {
        const result = parse({
            ...fullAnswer,
            apply: {
                ...fullAnswer.apply,
                referral: 'nobody',
            },
        });

        expect(result).toEqual({ error: '"referral" must be an object' });
    });

    it('refuses text that is not JSON', () => {
        const result = parseJobSearchRoundAnswer('**Job search round, 2026-12-04**');

        expect(result).toEqual({ error: 'the answer is not JSON' });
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
    it('renders every part in order, with drafts in quotes', () => {
        const parsed = parseJobSearchRoundAnswer(fullAnswerJson);

        if (!('answer' in parsed)) {
            throw new Error(parsed.error);
        }

        const text = formatJobSearchRoundAnswer(parsed.answer, '2026-12-04', '04:00');
        const paragraphs = text.split('\n\n');

        expect(paragraphs).toEqual([
            '**Job search round, 2026-12-04**',
            '### Apply: Company A, Staff Engineer',
            'A Staff role. See [[Job Requirements]].',
            'https://example.com/jobs/1',
            '> Dear Company A team,\n>\n> My name is […].',
            'Referral: nobody in my notes works there.',
            '> Hi […], could you refer me?',
            '### Follow up: [[Career opportunities in Company B]], the coding invite',
            'Check your email.',
            '> Hi […], when should I expect the invite?',
            '[[Career opportunities in Company C]] waits for the company.',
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
                referral: undefined,
            },
            followUps: [],
            followUpNote: undefined,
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
        }, '2026-12-04', '04:00');
        const paragraphs = text.split('\n\n');

        expect(paragraphs).toEqual([
            '**Job search round, 2026-12-04**',
            '### Apply: nothing this round',
            'No new position fits.',
            '### Follow up',
            'Nothing needs your move now.',
            '### Improve the framework: nothing',
            'No change.',
            '### Improve my chances: practice live coding',
            'Company B asks for it.',
            'Details: LLM Work Log, 2026-12-04 04:00 UTC',
        ]);
    });
});
