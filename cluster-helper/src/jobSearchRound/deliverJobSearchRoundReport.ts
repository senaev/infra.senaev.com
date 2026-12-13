import { replaceWikiLinksWithHighlights } from 'senaev-utils/src/obsidianMarkdown/replaceWikiLinksWithHighlights';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';

import { logger } from '../logger';

import {
    formatJobSearchRoundAnswer, type JobSearchRoundRun, parseJobSearchRoundAnswer,
} from './jobSearchRoundAnswer';

export type JobSearchRoundReport = {
    /** The start time of the round in UTC, `YYYY-MM-DD` and `HH:MM`: the heading of its log record. */
    date: string;
    time: string;
    /** The answer of the round as Telegram Rich Markdown with Obsidian `[[links]]`. */
    text: string;
};

export type JobSearchRoundReportTargets = {
    /** Posts the message to the Job Search Framework chat. */
    sendTelegramMessage: (text: string) => Promise<unknown>;
    /** Adds the record to the LLM Recommendations Log. */
    addToRecommendationsLog: (report: JobSearchRoundReport) => Promise<void>;
};

/** The message of the answer; one that is not the JSON goes as it came, after a warning. */
export function createJobSearchRoundMessage(answer: string, run: JobSearchRoundRun): string {
    const parsed = parseJobSearchRoundAnswer(answer);

    if ('answer' in parsed) {
        return formatJobSearchRoundAnswer(parsed.answer, run);
    }

    // The round's recommendations must not be lost.
    logger.warn({
        ...run,
        reason: parsed.error,
    }, '⚠️ The job search round answer is not the structured JSON, delivering it as it is');

    return `⚠️ The round in ${run.engine} didn't answer with the structured JSON (${parsed.error}), so this is its answer as it came.\n\n${answer}`;
}

/**
 * Posts the message to Telegram, with the Obsidian links turned into highlights, and adds it,
 * links unchanged, to the LLM Recommendations Log. Both run at once and neither waits for the
 * other, so a failed log write cannot stop the message. Nothing is retried: a second message
 * would be a duplicate. Returns the failed targets with their errors, empty when both worked.
 */
export async function deliverJobSearchRoundReport(report: JobSearchRoundReport, targets: JobSearchRoundReportTargets): Promise<string[]> {
    // Each delivery starts in its own async function, so even a synchronous throw, e.g. in the
    // link conversion, fails only that delivery.
    const deliveries = [
        {
            target: 'Telegram',
            deliver: async () => {
                const replaceWikiLinksWithHighlightsResult = replaceWikiLinksWithHighlights(report.text);

                await targets.sendTelegramMessage(replaceWikiLinksWithHighlightsResult);
            },
        },
        {
            target: 'LLM Recommendations Log',
            deliver: async () => {
                await targets.addToRecommendationsLog(report);
            },
        },
    ];
    const mappedItems = deliveries.map(({ deliver }) => deliver());
    const results = await Promise.allSettled(mappedItems);
    const failures: string[] = [];

    results.forEach((result, index) => {
        if (result.status === 'fulfilled') {
            return;
        }

        const target = deliveries[index]?.target;
        const { reason }: { reason: unknown } = result;

        logger.error({
            err: reason,
            target,
        }, '❌ Failed to deliver a job search round report');
        failures.push(`${target}: ${stringifyUnknownError(reason)}`);
    });

    return failures;
}
