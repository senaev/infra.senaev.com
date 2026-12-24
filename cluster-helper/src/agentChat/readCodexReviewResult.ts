import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';

// Codex marks its comments about a review with such an HTML comment, and its error messages with none.
const CODEX_MARKER = '<!-- codex-';

const REVIEW_STATE = /<!-- codex-review-state:v1 (\{.*\}) -->/;

type CompletedReview = { commit: unknown; hasFindings: boolean };

export type CodexReviewResult = {
    event: 'codex-review-clean' | 'codex-review-findings' | 'codex-review-failed';
    /** `null` for a failed review: its comment does not name the commit. */
    commit: unknown;
};

function parseJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}

/** The completed code review in the summary comment, or `undefined` while there is none. */
function readCompletedReview(comment: unknown): CompletedReview | undefined {
    const stateText = isString(comment) ? REVIEW_STATE.exec(comment)?.[1] : undefined;
    const state = stateText === undefined ? undefined : parseJson(stateText);
    const review = isObject(state) ? state.code_review : undefined;

    if (!isObject(review) || review.status !== 'completed') {
        return undefined;
    }

    return {
        commit: review.commit_sha,
        hasFindings: review.has_any_findings === true,
    };
}

/**
 * What a new or an edited comment of Codex tells about its review, or `undefined` when it tells
 * nothing new. Codex keeps one summary comment in a pull request and edits it for each review, and
 * also later, for example when a thread is resolved. `previousText` is the text before the edit.
 */
export function readCodexReviewResult({
    action, text, previousText,
}: {
    action: unknown;
    text: unknown;
    previousText: unknown;
}): CodexReviewResult | undefined {
    if (action === 'created' && isString(text) && !text.includes(CODEX_MARKER)) {
        return {
            event: 'codex-review-failed',
            commit: null,
        };
    }

    const review = readCompletedReview(text);
    const previousReview = readCompletedReview(previousText);

    if (review === undefined) {
        return undefined;
    }

    if (previousReview !== undefined && previousReview.commit === review.commit) {
        return undefined;
    }

    return {
        event: review.hasFindings ? 'codex-review-findings' : 'codex-review-clean',
        commit: review.commit,
    };
}
