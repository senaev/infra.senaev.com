import {
    describe, expect, it,
} from 'vitest';

import { readCodexReviewResult } from './readCodexReviewResult';

function createSummary(review: object) {
    const state = JSON.stringify({
        code_review: {
            commit_sha: 'abc',
            has_any_findings: null,
            status: 'running',
            ...review,
        },
        security_review: { status: null },
    });

    return `<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 ${state} -->\n\nCodex Review Summary`;
}

const RUNNING = createSummary({});
const CLEAN = createSummary({
    status: 'completed',
    has_any_findings: false,
});
const WITH_FINDINGS = createSummary({
    status: 'completed',
    has_any_findings: true,
});
const CLEAN_NEXT_COMMIT = createSummary({
    commit_sha: 'def',
    status: 'completed',
    has_any_findings: false,
});

describe('readCodexReviewResult', () => {
    it.each([
        [
            'the review ends without findings',
            RUNNING,
            CLEAN,
            'codex-review-clean',
        ],
        [
            'the review ends with findings',
            RUNNING,
            WITH_FINDINGS,
            'codex-review-findings',
        ],
        [
            'the review of the next commit ends',
            WITH_FINDINGS,
            CLEAN_NEXT_COMMIT,
            'codex-review-clean',
        ],
        [
            'the review of the next commit starts',
            WITH_FINDINGS,
            RUNNING,
            undefined,
        ],
        [
            'a completed review changes in another way',
            WITH_FINDINGS,
            `${WITH_FINDINGS}\nResolved`,
            undefined,
        ],
        [
            'the state is not JSON',
            RUNNING,
            '<!-- codex-review-state:v1 {status} -->',
            undefined,
        ],
    ])('reads an edit: %s', (_name, previousText, text, expected) => {
        const result = readCodexReviewResult({
            action: 'edited',
            text,
            previousText,
        });

        expect(result?.event).toBe(expected);
    });

    it.each([
        [
            'a summary of a completed review',
            CLEAN,
            'codex-review-clean',
        ],
        [
            'a summary of a review that has just started',
            RUNNING,
            undefined,
        ],
        [
            'the result as a separate comment, which comes in addition to the summary',
            '<!-- codex-review-receipt:v1 -->\n\nCodex Review: Didn\'t find any major issues.',
            undefined,
        ],
        [
            'an error',
            'Codex Review: Something went wrong. Try again later by commenting “@codex review”.',
            'codex-review-failed',
        ],
    ])('reads a new comment: %s', (_name, text, expected) => {
        const result = readCodexReviewResult({
            action: 'created',
            text,
            previousText: undefined,
        });

        expect(result?.event).toBe(expected);
    });
});
