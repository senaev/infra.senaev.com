import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';

import { callLlmJson, type LlmAttempt } from '../llm/callLlmJson';
import type { LlmProvider } from '../llm/llmProviders';
import { logger } from '../logger';
import { PROMPT_API_RESPONSE_TIMEOUT_MS } from '../llm/promptApiLlmProvider';

import { deliverJobSearchRoundReport, type JobSearchRoundReportTargets } from './deliverJobSearchRoundReport';
import {
    formatJobSearchRoundAnswer, JOB_SEARCH_ROUND_ANSWER_FORMAT, JOB_SEARCH_ROUND_ANSWER_SCHEMA, toJobSearchRoundAnswer,
} from './jobSearchRoundAnswer';

export type JobSearchRound = {
    /**
     * Starts a round in the background, and returns a promise that settles when it has ended and
     * been reported; it never rejects. Undefined when a round is already running.
     */
    start: () => Promise<void> | undefined;
    /** On shutdown: stops the round in progress and reports it to the cluster chat. */
    stop: () => Promise<void>;
};

export function createJobSearchRoundPrompt({ date, time }: { date: string; time: string }): string {
    return [
        `Read the note "LLM Job Search Playbook" in the Obsidian vault with the obsidian MCP tools, and do one round exactly as it says. It is now ${date} ${time} UTC.`,
        JOB_SEARCH_ROUND_ANSWER_FORMAT,
    ].join('\n\n');
}

/** The providers that failed, before the one that answered. */
function failedProviders(attempts: LlmAttempt[]): string[] {
    return attempts.flatMap(({ provider, error }) => error === null ? [] : [provider]);
}

/**
 * A bold line for each failed provider. Only its name: the error can quote the answer, which holds
 * personal data, so it goes only to the logs (`❌ LLM provider failed` of `callLlmJson`).
 */
function describeFailures(attempts: LlmAttempt[]): string[] {
    return failedProviders(attempts).map((provider) => `**⚠️ ${provider} failed.** The error is in the cluster-helper logs.`);
}

/**
 * One job search round: each provider in turn runs the playbook, with the tools of its agent, until
 * one answers with the schema. The answer becomes one message, sent to Telegram and to the LLM
 * Recommendations Log, after a line for each provider that failed. Each failure of the round goes
 * to the cluster chat as `notify` text. One round at a time.
 */
export function createJobSearchRound({
    providers, targets, notify,
}: {
    /** Agents that can read the vault with their tools: never OpenRouter. */
    providers: LlmProvider[];
    targets: JobSearchRoundReportTargets;
    /** Posts a message to the cluster chat. */
    notify: (text: string) => Promise<unknown>;
}): JobSearchRound {
    let current: { controller: AbortController; done: Promise<void> } | undefined;

    async function runRound(signal: AbortSignal): Promise<void> {
        const iso = new Date().toISOString();
        const date = iso.slice(0, 10);
        const time = iso.slice(11, 16);

        logger.info({
            date,
            time,
        }, '🆕 Starting a job search round');

        const prompt = createJobSearchRoundPrompt({
            date,
            time,
        });
        const result = await callLlmJson({
            providers,
            request: {
                messages: [
                    {
                        role: 'user',
                        content: prompt,
                    },
                ],
                jsonSchema: {
                    name: 'job_search_round_answer',
                    schema: JOB_SEARCH_ROUND_ANSWER_SCHEMA,
                },
                timeoutMs: PROMPT_API_RESPONSE_TIMEOUT_MS,
                toolsEnabled: true,
                signal,
            },
            parse: toJobSearchRoundAnswer,
        });

        if (result.value === null) {
            const failed = failedProviders(result.attempts);

            throw new Error(`${failed.join(', ')} failed; the errors are in the cluster-helper logs`);
        }

        const message = formatJobSearchRoundAnswer(result.value, {
            date,
            time,
            engine: result.provider,
        });
        const text = [
            ...describeFailures(result.attempts),
            message,
        ].join('\n\n');
        const failures = await deliverJobSearchRoundReport({
            date,
            time,
            text,
        }, targets);

        if (failures.length > 0) {
            // The other target was still delivered; no retry, the message may already be in Telegram.
            throw new Error(`delivered only in part: ${failures.join('; ')}`);
        }

        logger.info({
            date,
            time,
        }, '✅ Job search round delivered');
    }

    async function notifySafely(text: string): Promise<void> {
        try {
            await notify(text);
        } catch (error) {
            logger.error(error, '❌ Failed to report the job search round to the cluster chat');
        }
    }

    return {
        start: () => {
            if (current !== undefined) {
                return undefined;
            }

            const controller = new AbortController();
            const done = runRound(controller.signal)
                .catch(async (error: unknown) => {
                    // `stop` reports the round that it stopped.
                    if (controller.signal.aborted) {
                        return;
                    }

                    logger.error(error, '❌ The job search round failed');
                    await notifySafely(`⚠️ Failed to run the job search round: ${stringifyUnknownError(error)}`);
                })
                .finally(() => {
                    current = undefined;
                });

            current = {
                controller,
                done,
            };

            return done;
        },
        stop: async () => {
            if (current === undefined) {
                return;
            }

            const { controller, done } = current;

            controller.abort();
            await notifySafely('⚠️ The job search round was stopped by a restart of cluster-helper. The next one starts on schedule, or start it in n8n.');
            await done;
        },
    };
}
